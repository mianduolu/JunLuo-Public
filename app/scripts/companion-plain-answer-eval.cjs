const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const sourceRoot = path.resolve(__dirname, '../src');
const requests = [];
const failures = [];
let raw;
let reading = { books: [] };
const fetchMock = async (_url, request) => {
  requests.push(JSON.parse(request.body));
  return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: raw } }] }) };
};
const stubs = {
  'ai/builtInSystemPrompt': { buildCompiledSystemPrompt: () => 'synthetic system' },
  'ai/promptContextProfile': { getPromptContextProfileForSource: () => '', getPromptOutputAudienceForSource: () => '' },
  'ai/globalCognition': {},
  'ai/openAiCompatibleProvider': {},
  'ai/modelParameters': { buildChatModelParameterPayload: () => ({}) },
  'ai/promptCacheMetrics': { beginPromptCacheMetric: () => ({ recordUsage() {}, finish() {} }) },
  'ai/assistantLifeTimeline': {},
  'life/sleepPlanPolicy': {},
  'life/junluoDesireRuntime': {},
  'focus/focusChatProtocol': {},
  'focus/focusReadingRuntime': { loadFocusReadingContext: async () => reading },
  'reading/readingProgrammePolicy': {},
  'chat/chatReplyFailure': {},
  'memory/memoryRecallScoring': {},
};
const cache = new Map();
function load(key) {
  if (Object.hasOwn(stubs, key)) return stubs[key];
  if (cache.has(key)) return cache.get(key).exports;
  const module = { exports: {} };
  cache.set(key, module);
  const source = fs.readFileSync(path.join(sourceRoot, key + '.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023,
  } });
  new Function('require', 'module', 'exports', 'fetch', outputText)(name => {
    assert.ok(name.startsWith('.'), 'unexpected network or device dependency');
    return load(path.posix.normalize(path.posix.join(path.posix.dirname(key), name)));
  }, module, module.exports, fetchMock);
  return module.exports;
}

async function main() {
  const focus = load('focus/focusCompanion');
  const options = { apiKey: 'fixture', connection: { model: 'fixture', baseUrl: 'https://fixture.invalid' },
    profile: {}, mode: 'cowork', logs: [], userActivity: '画画', baiyunActivity: '阅读', elapsedSeconds: 0,
    onFailure: failure => failures.push(failure.code) };
  for (const answer of ['窗边亮起来了。', '{"message":"窗边亮起来了。"}']) {
    raw = answer;
    for (const run of [focus.generateFocusOpening, focus.generateFocusLog]) {
      assert.equal(await run(options), '窗边亮起来了。');
      assert.doesNotMatch(requests.at(-1).messages.at(-1).content, /JSON|"message"/);
    }
    for (const kind of ['opening', 'preparing', 'motion', 'waking']) {
      assert.equal(await focus.generateFocusSleepLog({ ...options, kind }), '窗边亮起来了。');
      assert.doesNotMatch(requests.at(-1).messages.at(-1).content, /JSON|"message"/);
    }
  }
  assert.deepEqual(failures, []);
  raw = '{"message":"没有写完';
  assert.equal(await focus.generateFocusLog(options), '');
  assert.equal(failures.at(-1), 'visible_envelope_invalid');
  raw = '<think>不能显示的内容</think>';
  assert.equal(await focus.generateFocusLog(options), '');

  reading = { current: { title: '合成书籍', bookId: 'book-1', activityId: 'reading-1' }, currentPaper: 'CURRENT READING', books: [] };
  for (const answer of ['要一起读吗？', '{"message":"要一起读吗？"}']) {
    raw = answer;
    assert.deepEqual(await focus.generateFocusInvitation(options), {
      message: '要一起读吗？', baiyunActivity: '读《合成书籍》', readingId: 'book-1', readingActivityId: 'reading-1',
    });
    const sent = requests.at(-1).messages;
    assert.equal(sent.at(-2).content, 'CURRENT READING');
    assert.doesNotMatch(sent.at(-1).content, /JSON|"message"/);
  }
  reading = { books: [] };
  raw = '{"message":"一起画画吗？","activity":"临摹","readingId":null}';
  assert.equal((await focus.generateFocusInvitation(options)).baiyunActivity, '临摹');
  assert.match(requests.at(-1).messages.at(-1).content, /我想做的事：/);
  assert.doesNotMatch(requests.at(-1).messages.at(-1).content, /readingId|JSON/);
  console.log('PASS focus opening, companion, sleep logs and current-book invitation');

  reading = { books: [{ id: 'book-1', title: '合成书籍' }] };
  for (const [activity, expected] of [['编号：book-1', '读《合成书籍》'], ['临摹', '临摹'], ['book-missing', null],
    ['143', null], ['继续', null], ['book-1\n我想做的事：临摹', null]]) {
    raw = '消息正文：一起做点什么吧。\n我想做的事：' + activity;
    const invitation = await focus.generateFocusInvitation(options);
    assert.equal(invitation?.baiyunActivity ?? null, expected);
    if (expected) assert.equal(invitation.message, '一起做点什么吧。');
  }
  const choices = [];
  const opening = { ...options, openingActivity: { remainingActivityMinutes: 10, focusMinutes: 25 },
    onNextActivity: async choice => { choices.push(choice); } };
  for (const response of ['消息正文：这边快整理好了。\n接下来：继续。',
    '消息正文：这边快整理好了。\n接下来：book-1', '这边快整理好了。\n接下来：book-missing',
    '这边快整理好了。', '{"message":"这边快整理好了。","next":"switch","nextActivity":"临摹","readingId":null}']) {
    raw = response;
    assert.equal(await focus.generateFocusOpening(opening), '这边快整理好了。');
  }
  assert.deepEqual(choices, [
    { next: 'continue', nextActivity: null, readingId: null },
    { next: 'switch', nextActivity: '读《合成书籍》', readingId: 'book-1' },
    { next: 'switch', nextActivity: '临摹', readingId: null },
  ]);
  assert.match(requests.at(-1).messages.at(-1).content, /接下来：/);
  assert.doesNotMatch(requests.at(-1).messages.at(-1).content, /nextActivity|JSON/);
  console.log('PASS labelled focus choices, legacy choices and unknown reading IDs');

  const posts = load('posts/baiyunPostContract');
  const postMaterials = load('posts/baiyunPostReplyMaterials');
  const speech = '看到啦。\n\n这张图的颜色真好看。';
  for (const reply of [speech, JSON.stringify({ content: speech })]) assert.equal(posts.readPostCommentBody(reply), speech);
  for (const reply of ['', 'null', '{"content":"没写完', '{"content":""}', '<think>hidden</think>', '{"action":"x"}']) {
    assert.equal(posts.readPostCommentBody(reply), null, reply);
  }
  assert.equal(posts.parseBaiyunPostContent(speech), null);
  for (const initial of [true, false]) {
    const task = postMaterials.postReplyTask(initial);
    assert.match(task, /I 直接写评论正文。$/);
    assert.doesNotMatch(task, /JSON|"content"/);
  }
  console.log('PASS post comment body and legacy record; publish reader unchanged');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
