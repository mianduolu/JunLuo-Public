const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '../src');
const stubs = {
  'chat/contextCompression': { estimateApiMessagesTokens: () => 1 },
  'ai/modelParameters': { buildChatModelParameterPayload: () => ({}), buildOpenAiCompatibilityPayload: () => ({}) },
  'ai/promptCacheMetrics': { beginPromptCacheMetric: () => ({ recordUsage() {}, finish() {} }) },
  'ai/toolProviderCapabilities': { isOfficialDeepSeekFlashConnection: () => false, isOfficialDeepSeekV4Connection: () => false },
  'ai/persona/defaultBaiyunPersona': { defaultBaiyunPersona: { soul: { identity: { origin: 'fixture', relationship: 'fixture' },
    character: { personality: [], background: [] } } } },
  'expo-crypto': {},
};
const cache = new Map();
const requests = [];
let completion = {};
function load(key) {
  if (Object.hasOwn(stubs, key)) return stubs[key];
  if (cache.has(key)) return cache.get(key).exports;
  const module = { exports: {} };
  cache.set(key, module);
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, key + '.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023, esModuleInterop: true },
  });
  new Function('require', 'module', 'exports', 'fetch', outputText)(name => name.startsWith('.')
    ? load(path.posix.normalize(path.posix.join(path.posix.dirname(key), name)))
    : Object.hasOwn(stubs, name) ? stubs[name] : require(name), module, module.exports, async (_url, request) => {
    requests.push(JSON.parse(request.body));
    return { ok: true, json: async () => ({ choices: [completion] }) };
  });
  return module.exports;
}

async function main() {
  stubs.canonicalize = (await import('canonicalize')).default;
  const { projectShiyingModelChunkResult, requestShiyingExtraction } = load('shiying/shiyingExtraction');
  const materials = [
    { role: 'I', text: '合成的旧提问。' },
    { role: 'you', text: '今天终于把窗子擦干净了。' },
    { role: 'you', text: '下午坐在窗边，觉得很舒服。' },
  ].map((row, i) => ({ ...row, sessionId: 'fixture-session', messageId: `internal-id-${i}`, messageCreatedAt: i + 1 }));
  const mix = '荧迹：擦干净了窗子。\n类别：做到了\n出处：2、1\n\n荧迹：坐在窗边觉得舒服。\n类别：放松\n出处：第3条消息';
  const project = rawText => projectShiyingModelChunkResult({ rawText, materials });
  const sourceIds = result => result.candidates.map(item => item.sourceMaterials.map(row => row.messageId));
  assert.deepEqual(sourceIds(project(mix)), [['internal-id-0', 'internal-id-1'], ['internal-id-2']]);
  const parallel = { 荧迹: ['1. 擦干净了窗子。', '2. 坐在窗边。'], 类别: ['1. 做到了', '2. 舒服'],
    出处: ['1. 2', '2. 3'] };
  assert.deepEqual(sourceIds(project(JSON.stringify(parallel))), [['internal-id-1'], ['internal-id-2']]);
  assert.equal(project(JSON.stringify({ ...parallel, 出处: ['1. 2'] })).kind, 'invalid');
  assert.equal(project('**这次没有荧迹。**').kind, 'zero');
  assert.equal(project('{"entries":[]}').kind, 'zero');
  assert.equal(project('荧迹：只有 I 的猜测。\n类别：期待\n出处：1').kind, 'invalid');
  assert.equal(project('荧迹：没有对应消息。\n类别：期待\n出处：999').kind, 'invalid');
  assert.equal(project('荧迹：类别冲突。\n类别：喜欢、舒服\n出处：2').kind, 'invalid');
  assert.deepEqual(sourceIds(project(JSON.stringify({ entries: [{ body: '旧答卷。', category: 'liking',
    sourceRefs: [{ sessionId: materials[1].sessionId, messageId: materials[1].messageId }] }] }))), [['internal-id-1']]);
  const input = { apiKey: 'fixture', connection: { model: 'fixture', baseUrl: 'https://fixture.invalid', chatJsonOutputEnabled: true },
    profile: { corePersona: 'PUBLIC CORE', systemPrompt: 'PUBLIC CUSTOM' }, messages: materials };
  completion = { finish_reason: 'stop', message: { content: mix } };
  assert.equal((await requestShiyingExtraction(input)).rawText, mix);
  const sent = requests.at(-1);
  assert.equal(sent.response_format, undefined);
  assert.match(sent.messages[0].content, /PUBLIC CORE[\s\S]*PUBLIC CUSTOM[\s\S]*荧迹：[\s\S]*类别：[\s\S]*出处：/u);
  assert.doesNotMatch(sent.messages[1].content, /internal-id-|fixture-session|messageId|sessionId/u);
  assert.match(sent.messages[1].content, /"编号":2/u);
  completion.finish_reason = 'length';
  await assert.rejects(() => requestShiyingExtraction(input), error => error.code === 'output_truncated');
  console.log('PASS Shiying extraction text, source indices, parallel columns, legacy JSON and actual request settings');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
