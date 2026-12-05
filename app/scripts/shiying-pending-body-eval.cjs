const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const read = f => { const p = path.join(__dirname, '../src/shiying', f + '.ts'); return ts.createSourceFile(p, fs.readFileSync(p, 'utf8'), ts.ScriptTarget.Latest, true); };
const state = read('shiyingRunState'), contract = read('shiyingContract');
const names = ['runError', 'parseCandidate'];
const functions = names.map(name => { const n = state.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name); assert(n, name); return n.getText(state); });
const categories = contract.statements.find(n => ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(contract) === 'SHIYING_CATEGORIES'));
assert(categories);
const c = {};
vm.createContext(c); vm.runInContext(ts.transpileModule(categories.getText(contract).replace(/^export /u, '') + '\n' + functions.join('\n'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
}).outputText, c);
const materials = [{ sessionId: 'session', messageId: 'you-message', role: 'you' }, { sessionId: 'session', messageId: 'I-message', role: 'I' }];
const base = { category: 'liking', body: 'synthetic', sourceRefs: [{ sessionId: 'session', messageId: 'you-message' }] };
let cases = 0;
for (const length of [1, 2000, 2001, 6000, 12000]) {
  const body = '原'.repeat(length) + '\n\n☁️'; const value = { ...base, body }; const before = JSON.stringify(value);
  assert.equal(c.parseCandidate(value, materials).body, body); assert.equal(JSON.stringify(value), before); cases++;
}
for (const patch of [{ body: '' }, { body: '  \n' }, { body: 3 }, { category: 'unknown' }, { sourceRefs: [] },
  { sourceRefs: [{ sessionId: 'missing', messageId: 'you-message' }] },
  { sourceRefs: [base.sourceRefs[0], base.sourceRefs[0]] },
  { sourceRefs: [{ sessionId: 'session', messageId: 'I-message' }] }]) {
  assert.throws(() => c.parseCandidate({ ...base, ...patch }, materials), /shiying_run_/); cases++;
}
console.log(`${cases} actual pending-candidate parser cases passed; RAM only, no generation or storage.`);
