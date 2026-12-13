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

  const { buildShiyingReviewPrompt, selectShiyingWeeklyPrompt } = load('shiying/shiyingReviewPrompt');
  const { parseShiyingReviewModelResult } = load('shiying/shiyingReviewValidation');
  const { hashShiyingWeeklyReviewBasis, buildShiyingReviewFinalMaterial } = load('shiying/shiyingReviewPlan');
  const { requestShiyingWeeklyReview } = load('shiying/shiyingReviewRequest');
  const nextReview = selectShiyingWeeklyPrompt(input.profile, null, hashShiyingJson);
  const oldFinal = buildShiyingReviewPrompt(input.profile, false, true);
  const oldReading = buildShiyingReviewPrompt(input.profile, true, true);
  const oldHash = hashShiyingJson({ finalPrompt: oldFinal, readPrompt: oldReading });
  assert.notEqual(nextReview.promptHash, oldHash);
  assert.equal(selectShiyingWeeklyPrompt(input.profile, oldHash, hashShiyingJson).finalPrompt, oldFinal);
  assert.equal(selectShiyingWeeklyPrompt({ ...input.profile, systemPrompt: 'changed' }, oldHash, hashShiyingJson), null);
  const plan = { periodStart: '2026-12-01', periodEnd: '2026-12-07', materials: [{ parent: 'R1', id: 'm', materialHash: 'first' }] };
  assert.equal(hashShiyingWeeklyReviewBasis(plan, [], oldHash),
    hashShiyingJson({ materials: [{ id: 'm', materialHash: 'first' }], corrections: [], promptHash: oldHash }));
  assert.notEqual(hashShiyingWeeklyReviewBasis({ ...plan, materials: [{ ...plan.materials[0], materialHash: 'changed' }] }, [], oldHash),
    hashShiyingWeeklyReviewBasis(plan, [], oldHash));
  const readingPaper = '笔记：窗边多了一盆植物。\n出处：ｒ１\n笔记：不在本段。\n出处：R2';
  const reviewConfig = { refs: [{ ref: 'R1-1', parent: 'R1' }, { ref: 'R1-2', parent: 'R1' }, { ref: 'R2', parent: 'R2' }],
    visible: ['R1-1'], events: [{ ref: 'E1', title: '窗边种花', nodes: [] }], summaryTextLimit: 32000 };
  const notes = parseShiyingReviewModelResult(readingPaper, { ...reviewConfig, reading: true });
  assert.deepEqual(notes.notes, [{ text: '窗边多了一盆植物。', sources: ['R1-1'] }]);
  const finalMaterial = buildShiyingReviewFinalMaterial(plan, [], [JSON.stringify(notes)], true);
  assert.match(finalMaterial, /笔记：窗边多了一盆植物。\n出处：R1-1/u);
  assert.doesNotMatch(finalMaterial, /"notes"/u);
  assert.match(buildShiyingReviewFinalMaterial(plan, [], [JSON.stringify(notes)]), /"notes"/u);
  const article = '【拾荧周回顾】\n标题：窗边\n正文：这一周多了一盆植物。\n\n窗边也亮了一点。\n出处：R1\n'
    + '【事件脉络】\n事情编号：E1\n这次的经过：把新盆放到了窗边。\n现在怎么样了：等它开花。\n出处：R1\n'
    + '事情编号：E99\n事情：没根据的事\n这次的经过：无效\n出处：R1\n【话题】\n话题：植物\n出处：R1\n话题：不可见\n出处：R2';
  completion = { finish_reason: 'stop', message: { content: article } };
  const returned = await requestShiyingWeeklyReview({ ...input, prompt: nextReview.finalPrompt, material: finalMaterial, stage: { kind: 'week' } });
  const projected = parseShiyingReviewModelResult(returned, { ...reviewConfig, reading: false });
  assert.deepEqual(projected.review, { title: '窗边', factSummary: '这一周多了一盆植物。\n\n窗边也亮了一点。', baiyunNote: '', sources: ['R1-1'] });
  const { createShiyingSummaryId } = load('shiying/shiyingContract');
  const { parseShiyingSummaryV3 } = load('shiying/shiyingSummaryContract');
  const summaryPeriod = { kind: 'week', periodStartLifeDate: plan.periodStart, periodEndLifeDate: plan.periodEnd };
  const summary = { ...summaryPeriod, id: createShiyingSummaryId(summaryPeriod), payloadVersion: 3,
    title: projected.review.title, factSummary: projected.review.factSummary, baiyunNote: projected.review.baiyunNote,
    inputHash: oldHash, contractVersion: 2, status: 'active', dirty: false, rejectedAt: null, presentedAt: null,
    createdAt: 1, updatedAt: 1, editedAt: null, sourceInvalidated: false, inputSources: [],
    sources: [{ kind: 'entry', id: '36ed4862-e420-4c06-beb7-1424d82bcaa1', contentHash: oldHash,
      imageIds: [], textRanges: [{ start: 0, end: 9 }], imageNoteRanges: [], imageNoteHash: null }],
    imageCoverage: { records: [], legacyUnknownSummaryIds: [] } };
  assert.equal(parseShiyingSummaryV3(summary).baiyunNote, '');
  assert.deepEqual(projected.events.map(event => event.ref), ['E1']);
  assert.deepEqual(projected.topics.map(topic => topic.title), ['植物']);
  assert.match(requests.at(-1).messages[0].content, /PUBLIC CORE[\s\S]*标题：[\s\S]*正文：/u);
  assert.equal(requests.at(-1).response_format, undefined);
  assert.throws(() => parseShiyingReviewModelResult('正文：没有可用出处。\n出处：R2', { ...reviewConfig, reading: false }), /output_sources/u);
  assert.throws(() => parseShiyingReviewModelResult('正文：甲。\n正文：乙。\n出处：R1', { ...reviewConfig, reading: false }), /conflicting_fields/u);
  const legacyArticle = { review: { title: '旧题面', factSummary: '正文。', baiyunNote: '心里话。', sources: ['R1'] }, events: [], topics: [] };
  assert.equal(parseShiyingReviewModelResult(JSON.stringify(legacyArticle), { ...reviewConfig, reading: false }).review.title, '旧题面');
  console.log('PASS Shiying weekly Chinese reading and article, provenance, old paper selection and receipt fingerprint');

  const { buildShiyingPeriodReviewPrompt } = load('shiying/shiyingPeriodReviewPrompt');
  const { selectShiyingReviewPrompts } = load('shiying/shiyingReviewPrompt');
  const { parseShiyingPeriodReviewModelResult, collectShiyingPeriodReviewFinalVisible,
    buildShiyingPeriodReviewFinalMaterial, hashShiyingPeriodReviewBasis, projectShiyingPeriodReviewSources } = load('shiying/shiyingPeriodReview');
  for (const kind of ['month', 'year']) {
    const make = (reading, old) => buildShiyingPeriodReviewPrompt(input.profile, kind, reading, old);
    const prompt = selectShiyingReviewPrompts(make, null, hashShiyingJson);
    assert.match(prompt.readPrompt, /笔记：[\s\S]*出处：/u);
    assert.match(prompt.finalPrompt, /标题：[\s\S]*正文：[\s\S]*心里话：[\s\S]*出处：/u);
    assert.doesNotMatch(prompt.finalPrompt, /JSON/u);
    assert.equal(selectShiyingReviewPrompts(make, prompt.legacyPromptHash, hashShiyingJson).legacy, true);
    assert.match(selectShiyingReviewPrompts(make, prompt.legacyPromptHash, hashShiyingJson).finalPrompt, /JSON/u);
    const label = kind === 'month' ? 'W1' : 'M1';
    const lower = { kind: 'summary', parent: label, id: 'existing-lower-review', periodStart: plan.periodStart, periodEnd: plan.periodEnd, materialHash: oldHash };
    const knownRef = { kind: 'summary', id: lower.id, key: 'within', parent: label, ref: label, component: 'body', range: { start: 0, end: 5 } };
    const period = { ...plan, kind, materials: [lower], refs: [knownRef, { ...knownRef, key: 'outside', parent: 'R99', ref: 'R99' }],
      rootSources: [{ kind: 'summary', id: lower.id, sources: summary.sources }], imageCoverage: summary.imageCoverage,
      direct: false, chunks: [['within']] };
    assert.equal(hashShiyingPeriodReviewBasis(period, prompt.legacyPromptHash), hashShiyingJson({
      kind, periodStart: plan.periodStart, periodEnd: plan.periodEnd,
      materials: [{ kind: 'summary', id: lower.id, periodStart: plan.periodStart, periodEnd: plan.periodEnd, materialHash: oldHash }],
      sources: period.rootSources, promptHash: prompt.legacyPromptHash,
    }));
    const parsedRead = parseShiyingPeriodReviewModelResult(`笔记：下一级回顾写到了这件事。\n出处：${label}、R99`,
      { plan: period, visible: ['within'], reading: true });
    const readingResult = { visible: ['within'], resultJson: JSON.stringify(parsedRead) };
    const visible = collectShiyingPeriodReviewFinalVisible(period, [readingResult]);
    assert.deepEqual(visible, ['within']);
    const material = buildShiyingPeriodReviewFinalMaterial(period, [readingResult.resultJson], true);
    assert.match(material, /笔记：下一级回顾写到了这件事。/u);
    assert.doesNotMatch(material, /"notes"|R99/u);
    assert.match(buildShiyingPeriodReviewFinalMaterial(period, [readingResult.resultJson]), /"notes"/u);
    const body = `正文：记录里的植物长高了。\n出处：${label}`;
    completion = { finish_reason: 'stop', message: { content: body } };
    const raw = await requestShiyingWeeklyReview({ ...input, prompt: prompt.finalPrompt, material, stage: { kind } });
    assert.equal(requests.at(-1).response_format, undefined);
    const result = parseShiyingPeriodReviewModelResult(raw, { plan: period, visible, reading: false });
    assert.equal(result.review.baiyunNote, '');
    assert.equal(projectShiyingPeriodReviewSources(period, result.review.sources, visible).inputSources[0].id, lower.id);
    const dates = { ...summaryPeriod, kind };
    assert.equal(parseShiyingSummaryV3({ ...summary, ...dates, id: createShiyingSummaryId(dates),
      title: result.review.title, factSummary: result.review.factSummary }).baiyunNote, '');
    assert.throws(() => parseShiyingPeriodReviewModelResult('正文：引用范围以外的资料。\n出处：R99',
      { plan: period, visible, reading: false }), /output_sources/u);
    const old = { review: { title: '旧题面', factSummary: '原正文。', baiyunNote: '原心里话。', sources: [label] } };
    assert.deepEqual(parseShiyingPeriodReviewModelResult(JSON.stringify(old), { plan: period, visible, reading: false }), old);
  }
  console.log('PASS Shiying month and year Chinese papers, lower-review source links and original receipt fingerprints');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
