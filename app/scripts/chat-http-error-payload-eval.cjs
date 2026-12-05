const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript');
const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
}).outputText;
const file = path.join(__dirname, '../src/ai/openAiCompatibleProvider.ts');
const source = fs.readFileSync(file, 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
function declaration(name) {
  const found = ast.statements.filter(node => node.name?.text === name
    && (ts.isClassDeclaration(node) || ts.isFunctionDeclaration(node)));
  assert.equal(found.length, 1, name);
  return found[0].getText(ast).replace(/^export /u, '');
}
const end = source.lastIndexOf('  const message = payload.choices?.[0]?.message;');
const begin = source.lastIndexOf('  if (payload === null', end);
assert(begin >= 0 && end > begin);
const context = { exports: {}, reads: 0 };
vm.createContext(context);
vm.runInContext(compile(declaration('AiRequestError') + '\n' + declaration('observeChatDiagnostic')
  + '\n' + declaration('readJsonPayload') + `
async function attempt(status, raw) {
  const response = { ok: status >= 200 && status < 300, status,
    json: async () => { reads++; return raw; } };
  const transportObservation = {};
  const payload = await readJsonPayload(response, reason => { transportObservation.bodyParseFailure = reason; });
  const providerErrorCode = payload?.error?.code;
  ${source.slice(begin, end)}
  return 'payload accepted';
}`), context);
const classification = { exports: {} };
vm.runInNewContext(compile(fs.readFileSync(path.join(__dirname, '../src/chat/chatReplyFailure.ts'), 'utf8')), classification);
async function main() {
  let passed = 0;
  for (const [status, payload, expected] of [
    [503, null, 'model_http_failed'], [400, null, 'model_http_failed'],
    [401, null, 'model_authentication_failed'], [403, null, 'model_authentication_failed'],
    [200, null, 'provider_payload_invalid'],
    [503, [{ error: { code: 503, message: 'synthetic unavailable' } }], 'model_http_failed'],
    [503, { error: { code: 503, message: 'synthetic unavailable' } }, 'model_http_failed'],
  ]) {
    const before = context.reads;
    let caught;
    try { await context.attempt(status, payload); } catch (error) { caught = error; }
    assert(caught); assert.equal(context.reads - before, 1);
    assert.equal(classification.exports.classifyChatReplyFailure({ error: caught, stage: 'provider_request', dataEpochCurrent: true }).code, expected);
    if (status !== 200) assert.equal(caught.httpStatus, status);
    if (payload === null) assert.equal(caught.bodyParseFailure, 'invalid_payload');
    if (payload?.error?.message) assert.equal(caught.message, payload.error.message);
    passed++;
  }
  console.log(`${passed} production response-reader/error-branch/classifier cases passed; RAM ports only, no request construction or network.`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
