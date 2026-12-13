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
  'reading/readingContent': {},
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

  const { projectShiyingImageOutput } = load('shiying/shiyingImagePlan');
  const pictureNotes = '记录编号：「rec-a」\n图片记录：窗边有一盆植物。\n\n配文说是昨天买的。\n记录编号：rec-b\n图片记录：图上有「开放」两个字。';
  const pictureIds = ['rec-a', 'rec-b'];
  assert.deepEqual(projectShiyingImageOutput(pictureNotes, pictureIds), {
    validItems: [{ recordId: 'rec-a', text: '窗边有一盆植物。\n\n配文说是昨天买的。' },
      { recordId: 'rec-b', text: '图上有「开放」两个字。' }], invalidRecordIds: [], hadInvalid: false,
  });
  assert.deepEqual(projectShiyingImageOutput('一张模糊的街景。', ['rec-a']).validItems,
    [{ recordId: 'rec-a', text: '一张模糊的街景。' }]);
  assert.equal(projectShiyingImageOutput('一张模糊的街景。', pictureIds).validItems.length, 0);
  assert.deepEqual(projectShiyingImageOutput(pictureNotes.replace('rec-b', 'unknown'), pictureIds).invalidRecordIds, ['rec-b']);
  assert.deepEqual(projectShiyingImageOutput(pictureNotes.replace('rec-b', 'rec-a'), pictureIds).invalidRecordIds, pictureIds);
  assert.equal(projectShiyingImageOutput('记录编号：rec-a\n图片记录：<tool_call>no</tool_call>', ['rec-a']).hadInvalid, true);
  assert.equal(projectShiyingImageOutput('{"imageNotes":[{"recordId":"rec-a","text":"旧格式也能保存。"}]}', ['rec-a']).hadInvalid, false);

  const imagePrompt = load('shiying/shiyingImagePrompt');
  const { hashShiyingJson } = load('shiying/shiyingImageNoteContract');
  const coordinator = ts.createSourceFile('image-coordinator.ts', fs.readFileSync(path.join(root, 'shiying/shiyingImageCoordinator.ts'), 'utf8'),
    ts.ScriptTarget.Latest, true);
  const configCode = coordinator.statements.filter(node => ts.isFunctionDeclaration(node)
    && ['resolveShiyingImageConfig', 'pickShiyingImageBatch'].includes(node.name?.text))
    .map(node => node.getText(coordinator).replace(/^export /u, '')).join('\n');
  assert.match(configCode, /function pickShiyingImageBatch/);
  const compiled = ts.transpileModule(configCode, { compilerOptions: { target: ts.ScriptTarget.ES2023 } }).outputText;
  const { resolveShiyingImageConfig, pickShiyingImageBatch } = new Function(
    'buildShiyingImageStablePrompt', 'hashShiyingJson', compiled + '\nreturn { resolveShiyingImageConfig, pickShiyingImageBatch };',
  )(imagePrompt.buildShiyingImageStablePrompt, hashShiyingJson);
  const saved = { profile: input.profile, visionConnection: input.connection, visionKey: 'fixture' };
  const current = resolveShiyingImageConfig(saved);
  const legacy = resolveShiyingImageConfig(saved, true);
  const expectedOldPrompt = [load('shiying/shiyingPrompt').buildThinPersonaPrompt(input.profile),
    imagePrompt.SHIYING_IMAGE_TASK_PROMPT_V1, imagePrompt.SHIYING_IMAGE_JSON_INSTRUCTION_V1, imagePrompt.SHIYING_IMAGE_JSON_EXAMPLE_V1].join('\n\n');
  assert.equal(legacy.promptHash, hashShiyingJson(expectedOldPrompt));
  assert.notEqual(current.promptHash, legacy.promptHash);
  assert.match(current.stablePrompt, /记录编号：[\s\S]*图片记录：/u);
  assert.doesNotMatch(current.stablePrompt, /imageNotes|JSON/u);
  const before = { recordId: 'old', frozenConfigHash: legacy.frozenConfigHash };
  const after = { recordId: 'new', frozenConfigHash: current.frozenConfigHash };
  assert.deepEqual(pickShiyingImageBatch(saved, current, [before, after]), { config: legacy, batchJobs: [before] });
  assert.deepEqual(pickShiyingImageBatch(saved, current, [after, before]), { config: current, batchJobs: [after] });
  const mismatch = { recordId: 'changed', frozenConfigHash: 'unrelated-configuration' };
  assert.deepEqual(pickShiyingImageBatch(saved, current, [before, mismatch]), { config: current, batchJobs: [before, mismatch] });
  assert.notEqual(resolveShiyingImageConfig({ ...saved, visionConnection: { ...input.connection, model: 'new model' } }, true).frozenConfigHash,
    legacy.frozenConfigHash);
  console.log('PASS Shiying image text, exact record IDs and separate frozen prompt batches');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
