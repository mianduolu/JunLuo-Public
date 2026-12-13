const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '../src');
const read = file => fs.readFileSync(path.join(root, file + '.ts'), 'utf8');
const compile = source => ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023,
} }).outputText;
const loaded = new Map();
function load(key) {
  if (loaded.has(key)) return loaded.get(key).exports;
  const module = { exports: {} };
  loaded.set(key, module);
  new Function('require', 'module', 'exports', compile(read(key)))(name => {
    assert.ok(name.startsWith('.'));
    return load(path.posix.normalize(path.posix.join(path.posix.dirname(key), name)));
  }, module, module.exports);
  return module.exports;
}

async function main() {
  const contract = load('letters/letterGenerationContract');
  const current = '写给现在的信：\n标题：窗边\n正文：\n见字好。\n\n今天的阳光不错。\n\n窗边的云';
  const future = time => '【写给未来的信】\n**标题：** 给未来\n什么时候打开：' + time + '\n正文：回头再看看。';
  const expectedCurrent = { title: '窗边', content: '见字好。\n\n今天的阳光不错。\n\n窗边的云' };
  for (const [time, dateIds, expected] of [
    ['过３０天', [], { kind: 'after_days', days: 30 }],
    ['过二十天', [], { kind: 'after_days', days: 20 }],
    ['日期票', ['fixture-date'], { kind: 'date_ticket', dateId: 'fixture-date' }],
    ['日期票', [], null], ['日期票', ['one', 'two'], null],
    ['过零天', [], null], ['过91天', [], null], ['过2.5天', [], null], ['明天有空就开', [], null],
  ]) {
    const result = contract.parseGeneratedLetters(current + '\n\n' + future(time), dateIds);
    assert.deepEqual(result.currentLetter, expectedCurrent);
    assert.deepEqual(result.futureLetter?.openWhen ?? null, expected);
    assert.equal(result.rootValid, true);
  }
  const secondCurrent = '写给现在的信：\n标题：另一封\n正文：不可替换同一位置的信。';
  const duplicate = contract.parseGeneratedLetters(current + '\n\n' + secondCurrent + '\n\n' + future('过7天'), []);
  assert.equal(duplicate.currentLetter, null);
  assert.equal(duplicate.futureLetter.openWhen.days, 7);
  assert.equal(contract.parseGeneratedLetters('{"currentLetter":{', []).rootValid, false);
  assert.equal(contract.parseGeneratedLetters('写给现在的信：\n正文：<tool_call>no</tool_call>', []).currentLetter, null);
  assert.equal(contract.parseGeneratedLetters(current, [], false).rootValid, false);
  assert.deepEqual(contract.parseGeneratedLetters(JSON.stringify({ currentLetter: expectedCurrent, futureLetter: null }), [], false).currentLetter, expectedCurrent);
  assert.equal(contract.buildProactiveLetterPrompt(false).includes('只写「日期票」'), false);
  assert.match(contract.buildProactiveLetterPrompt(true), /只写「日期票」/u);
  assert.doesNotMatch(contract.buildProactiveLetterPrompt(true), /currentLetter|futureLetter|JSON/u);

  const source = ts.createSourceFile('letterDelivery.ts', read('letters/letterDelivery'), ts.ScriptTarget.Latest, true);
  const functionNode = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name.text === 'generateContextualLetter');
  assert.ok(functionNode);
  const input = {
    apiKey: 'fixture', connection: {}, materials: { ticket: undefined, refresh: async () => {
      input.materials.ticket = { dateId: 'renewed-date' };
    } },
    canUseMaterials: () => true, onRequestStart: async () => true, profile: {},
  };
  const mocks = {
    ...contract,
    buildGlobalCognitionContext: async () => ({runtimeContext: 'known facts'}),
    loadLetterWritingMaterials: async () => 'writing materials',
    isAutomaticLetterRequestAllowed: async () => true,
    formatContextualLetterMaterials: materials => materials.ticket ? 'renewed ticket facts' : 'no ticket yet',
    fetches: 0,
    async sendChatCompletionResult(request) {
      mocks.fetches++;
      assert.match(request.responseInstruction, /no ticket yet/);
      assert.doesNotMatch(request.responseInstruction, /只写「日期票」/u);
      await request.beforeTransportRequest();
      const { responseInstruction } = await request.refreshMemoryMaterials();
      assert.match(responseInstruction, /renewed ticket facts[\s\S]*【I 主动写给 you 的信】[\s\S]*只写「日期票」/u);
      return { assistantText: future('日期票'), finishReason: 'stop' };
    },
  };
  const module = { exports: {} };
  new Function('module', ...Object.keys(mocks), compile(functionNode.getText(source))
    + '\nmodule.exports.generate = generateContextualLetter;')(module, ...Object.values(mocks));
  const result = await module.exports.generate(input);
  assert.deepEqual(result.futureLetter.openWhen, { kind: 'date_ticket', dateId: 'renewed-date' });
  assert.equal(mocks.fetches, 1);
  console.log('PASS proactive letter text, separate drafts, date-ticket refresh, legacy JSON and incomplete response policy');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
