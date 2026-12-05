const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
}).outputText;
const modules = new Map();
function load(name) {
  if (modules.has(name)) return modules.get(name);
  assert(['modelParameters', 'chatCompletionTransport', 'networkEndpointPolicy', 'connectionTestError'].includes(name));
  const exports = {};
  modules.set(name, exports);
  vm.runInNewContext(compile(fs.readFileSync(path.join(__dirname, '../src/ai', name + '.ts'), 'utf8')), {
    exports, URL, require: dependency => load(dependency.replace('./', '')),
  });
  return exports;
}
const file = path.join(__dirname, '../src/ai/openAiCompatibleProvider.ts');
const source = fs.readFileSync(file, 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
function declaration(name) {
  const nodes = ast.statements.filter(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.equal(nodes.length, 1);
  return nodes[0].getText(ast).replace(/^export /u, '');
}
const requests = [];
let response, reads = 0;
const context = {
  URL, AbortController, setTimeout, clearTimeout, CONNECTION_TEST_TIMEOUT_MS: 60000,
  buildChatModelParameterPayload: load('modelParameters').buildChatModelParameterPayload,
  formatConnectionTestHttpError: load('connectionTestError').formatConnectionTestHttpError,
  beginPromptCacheMetric: () => ({ recordUsage() {}, async finish() {} }),
  fetch: async (url, options) => {
    requests.push({ url, body: JSON.parse(options.body), headers: options.headers });
    return { status: response.status, ok: response.status >= 200 && response.status < 300,
      async text() { reads++; if (response.readFailure) throw Error('fixture body read'); return response.raw; },
      async json() { throw Error('must read body exactly once as text'); } };
  },
  // The provider now routes all model HTTP through modelFetch; the extracted
  // function body only needs the transport port, not the policy module.
  modelFetch: async (url, options) => context.fetch(url, options),
};
vm.createContext(context);
vm.runInContext(compile(declaration('shouldDisableThinkingForSiliconFlowQwen35') + '\n'
  + declaration('testOpenAiCompatibleConnection')), context);
const key = 'AIzaFixtureSecret123456789';
const connection = { id: 'fixture', provider: 'openai-compatible', preset: 'custom',
  model: ' gemini-3.6-flash ', baseUrl: ' https://generativelanguage.googleapis.com/v1beta/openai/// ' };
async function run(status, raw, extra = {}, change = {}) {
  response = { status, raw, ...extra };
  const beforeRequests = requests.length;
  const before = reads;
  const result = await context.testOpenAiCompatibleConnection({ apiKey: ' ' + key + ' ', connection: { ...connection, ...change } });
  assert.equal(reads - before, 1);
  assert.equal(requests.length - beforeRequests, 1);
  assert.equal(requests.at(-1).body.max_tokens, 16);
  assert(!result.detail.includes(key));
  assert.equal(result.ok, status >= 200 && status < 300);
  if (!result.ok) assert(result.detail.includes('HTTP ' + status));
  return result.detail;
}
async function main() {
  let passed = 0;
  for (const [payload, expected] of [
    [{ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'fixture invalid', details: [{ reason: 'API_KEY_INVALID' }] } }, ['INVALID_ARGUMENT', 'fixture invalid', 'API_KEY_INVALID']],
    [[{ error: { message: 'fixture array' } }], ['fixture array']],
    [{ message: 'fixture top level' }, ['fixture top level']],
    [{ error: 'fixture string error' }, ['fixture string error']],
    [{ error: { code: 400, details: [{ reason: 'fixture details only' }] } }, ['fixture details only']],
    [null, ['null']],
    [{ unknown: 'fixture unexpected object' }, ['fixture unexpected object']],
  ]) {
    const text = await run(400, JSON.stringify(payload));
    expected.forEach(value => assert(text.includes(value))); passed++;
  }
  for (const status of [401, 403, 429, 503]) {
    assert((await run(status, JSON.stringify({ error: { message: 'fixture service reason' } }))).includes('fixture service reason')); passed++;
  }
  assert((await run(400, 'fixture plain text')).includes('fixture plain text')); passed++;
  assert((await run(400, '<html>fixture proxy error</html>')).includes('fixture proxy error')); passed++;
  assert((await run(400, '')).includes('服务未提供')); passed++;
  assert((await run(400, '', { readFailure: true })).includes('正文读取失败')); passed++;
  for (const raw of [JSON.stringify({ error: { message: key + ' Bearer fixture-other-token sk-fixture-secret' } }),
    'fixture ' + 'x'.repeat(980) + key + ' tail']) {
    const text = await run(400, raw);
    assert(!text.includes('fixture-other-token') && !text.includes('sk-fixture-secret'));
    assert(text.length < 1100); passed++;
  }
  for (const raw of ['{}', 'null', 'fixture non-json success']) { await run(200, raw); passed++; }
  const first = requests[0];
  assert.equal(first.url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  assert.equal(first.headers.Authorization, 'Bearer ' + key);
  assert.equal(JSON.stringify(first.body), JSON.stringify({ model: 'gemini-3.6-flash', messages: [{ role: 'user', content: '请只回复：连接成功' }], max_tokens: 16 })); passed++;
  const definitions = load('modelParameters').chatModelParameterDefaults;
  const parameters = Object.fromEntries(Object.entries(definitions).map(([name, value]) => [name, { ...value, enabled: true }]));
  await run(400, '{}', {}, { modelParameters: parameters });
  assert.equal(Object.keys(requests.at(-1).body).sort().join(','),
    ['model', 'messages', 'max_tokens', 'temperature', 'top_p', 'presence_penalty', 'frequency_penalty'].sort().join(',')); passed++;
  await run(400, '{}', {}, { baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen3.5-fixture' });
  assert.equal(requests.at(-1).body.enable_thinking, false); passed++;
  console.log(`Connection test errors: ${passed} cases passed; actual production test function, network/device writes 0.`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
