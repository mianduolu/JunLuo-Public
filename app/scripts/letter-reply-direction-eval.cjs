const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript');
const source = ts.createSourceFile('store.ts', fs.readFileSync(path.join(__dirname, '../src/letters/letterStore.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
const fn = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'replyToAiLetter');
let callback;
function visit(n) { if (ts.isCallExpression(n) && n.expression.getText(source) === 'runLetterMutation') callback = n.arguments[0]; ts.forEachChild(n, visit); }
visit(fn); assert(callback);
function fixture(letter, onlyIfWaiting = true) {
  const c = { rows: letter ? [letter] : [], options: { onlyIfWaiting }, now: 999, hadReply: false, letterId: 'target', replyContent: ' synthetic reply ', writes: 0 };
  c.loadLetters = async () => c.rows;
  c.updateLetterWithinMutation = async (id, patch) => {
    c.writes++; const previous = c.rows.find(r => r.id === id); if (!previous) return null;
    const updated = { ...previous, ...patch }; c.rows = c.rows.map(r => r.id === id ? updated : r); return updated;
  };
  vm.createContext(c);
  vm.runInContext(ts.transpileModule('globalThis.mutate=' + callback.getText(source), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  }).outputText, c);
  return c;
}
async function main() {
  const base = { id: 'target', direction: 'ai-to-you', status: 'waiting_user' }; let cases = 0;
  for (const row of [null, { ...base, id: 'other' }, ...['waiting_ai', 'completed', 'failed', 'sealed'].map(status => ({ ...base, status })),
    ...['you-to-ai', 'ai-to-future-you'].map(direction => ({ ...base, direction }))]) {
    const c = fixture(row); assert.equal(await c.mutate(), null); assert.equal(c.writes, 0); cases++;
  }
  const fresh = fixture(base), saved = await fresh.mutate();
  assert.equal(saved.replyContent, 'synthetic reply'); assert.equal(saved.status, 'completed'); assert.equal(saved.completedAt, 999);
  assert.equal(await fresh.mutate(), null); assert.equal(fresh.writes, 1); cases++;
  const prior = fixture({ ...base, replyContent: 'existing', completedAt: 123 });
  assert.equal((await prior.mutate()).completedAt, 123); assert.equal(prior.hadReply, true); cases++;
  const edit = fixture({ ...base, status: 'completed', replyContent: 'old', completedAt: 456 }, false);
  assert.equal((await edit.mutate()).replyContent, 'synthetic reply'); assert.equal(edit.writes, 1); cases++;
  console.log(`${cases} actual reply-mutation callback cases passed; RAM ports only, outer persistence/echo not exercised.`);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
