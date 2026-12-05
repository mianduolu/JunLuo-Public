const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/ai/networkEndpointPolicy.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
}).outputText;
const moduleObject = { exports: {} };
const calls = [];
const context = {
  URL,
  fetch: async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200 }; },
};
vm.createContext(context);
vm.runInContext(`(function(require,module,exports){${compiled}\n})`, context)(
  () => { throw Error('unexpected dependency'); }, moduleObject, moduleObject.exports);
const { isPrivateOrLocalHostname, isModelEndpointUrlAllowed, assertModelEndpointAllowed, modelFetch, installModelEndpointFetchGuard } = moduleObject.exports;

const cases = [
  ['public HTTPS is allowed', () => assert.equal(isModelEndpointUrlAllowed('https://api.example.com/v1'), true)],
  ['public cleartext HTTP is rejected', () => assert.equal(isModelEndpointUrlAllowed('http://api.example.com/v1'), false)],
  ['loopback IPv4 is allowed', () => assert.equal(isModelEndpointUrlAllowed('http://127.0.0.1:11434/v1'), true)],
  ['localhost is allowed', () => assert.equal(isModelEndpointUrlAllowed('http://localhost:8080/v1'), true)],
  ['RFC1918 10/8 is allowed', () => assert.equal(isModelEndpointUrlAllowed('http://10.1.2.3:11434'), true)],
  ['RFC1918 172.16/12 is allowed', () => assert.equal(isModelEndpointUrlAllowed('http://172.16.0.1:11434'), true)],
  ['172.32/12 is rejected', () => assert.equal(isModelEndpointUrlAllowed('http://172.32.0.1:11434'), false)],
  ['RFC1918 192.168/16 is allowed', () => assert.equal(isModelEndpointUrlAllowed('http://192.168.1.5:11434'), true)],
  ['link-local is allowed', () => assert.equal(isModelEndpointUrlAllowed('http://169.254.10.20:11434'), true)],
  ['CGNAT is allowed', () => assert.equal(isModelEndpointUrlAllowed('http://100.64.0.1:11434'), true)],
  ['mDNS .local is allowed', () => assert.equal(isModelEndpointUrlAllowed('http://mybox.local:11434'), true)],
  ['IPv6 loopback is allowed', () => assert.equal(isModelEndpointUrlAllowed('http://[::1]:11434'), true)],
  ['IPv6 unique-local is allowed', () => assert.equal(isModelEndpointUrlAllowed('http://[fd00::1]:11434'), true)],
  ['non-HTTP scheme is rejected', () => assert.equal(isModelEndpointUrlAllowed('ftp://example.com/v1'), false)],
  ['invalid URL is rejected', () => assert.equal(isModelEndpointUrlAllowed('not a url'), false)],
  ['hostname classification is case-insensitive', () => assert.equal(isPrivateOrLocalHostname('LOCALHOST'), true)],
  ['assert throws a stable technical code', () => {
    assert.throws(() => assertModelEndpointAllowed('http://example.com/v1'), /model-endpoint-requires-https-or-private-network/);
  }],
  ['modelFetch forwards allowed requests', async () => {
    const result = await modelFetch('http://127.0.0.1:11434/chat/completions', { method: 'POST' });
    assert.equal(result.status, 200);
    assert.equal(calls.length, 1);
  }],
  ['modelFetch blocks public cleartext before calling fetch', () => {
    assert.throws(() => modelFetch('http://example.com/chat/completions', { method: 'POST' }), /model-endpoint-requires-https-or-private-network/);
    assert.equal(calls.length, 1);
  }],
  ['global guard covers model calls that bypass modelFetch', async () => {
    const original = context.fetch;
    let underlying = 0;
    context.fetch = async () => { underlying++; return { ok: true, status: 200 }; };
    installModelEndpointFetchGuard();
    assert.throws(() => context.fetch('http://example.com/v1/chat/completions'), /model-endpoint-requires-https-or-private-network/);
    assert.equal(underlying, 0);
    await context.fetch('https://example.com/v1/chat/completions');
    await context.fetch('http://example.com/api/voice-call/token');
    assert.equal(underlying, 2);
    context.fetch = original;
  }],
];

(async () => {
  for (const [name, run] of cases) {
    await run();
    console.log('PASS ' + name);
  }
  console.log(`\n${cases.length} network endpoint policy cases passed; no external requests.`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
