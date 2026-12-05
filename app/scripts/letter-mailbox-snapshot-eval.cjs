const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript');
const compile = s => ts.transpileModule(s, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText;
function parsed(relative) {
  const file = path.join(__dirname, '../src', relative);
  return ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}
const store = parsed('letters/letterStore.ts'), screen = parsed('screens/LetterScreen.tsx');
const lock = store.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'getMailboxLock');
let refresh;
function visit(n) {
  if (ts.isVariableDeclaration(n) && n.name.getText(screen) === 'refresh' && n.initializer && ts.isArrowFunction(n.initializer)) {
    assert(!refresh, 'unique production refresh'); refresh = n.initializer;
  }
  ts.forEachChild(n, visit);
}
visit(screen); assert(lock && refresh);
const waiting = id => ({ id, kind: 'exchange', direction: 'you-to-ai', status: 'waiting_ai', content: 'synthetic' });
const incoming = id => ({ id, kind: 'exchange', direction: 'ai-to-you', status: 'waiting_user', content: 'synthetic' });
function fixture() {
  const c = { rows: [waiting('first')], laterRows: [incoming('later')], reads: 0, sets: {},
    refreshVersion: { current: 0 }, epoch: 1, committed: true, staleVersion: false, failRead: false };
  Object.assign(c, {
    captureBackupRestoreDataEpoch: () => c.epoch,
    canCommitBackupRestoreDataEpoch: epoch => c.epoch === epoch,
    migrateKeywordCountersToNotebook: async () => {},
    loadLetters: async () => { c.reads++; if (c.failRead) throw Error('synthetic read failure'); return c.reads === 1 ? c.rows : c.laterRows; },
    loadKeywordCounterSnapshot: async () => 'synthetic counters', loadNotebookSnapshot: async () => 'synthetic notebook',
    runBackupRestoreDataEpochCommit: async (_epoch, work) => {
      const value = await work(); if (c.staleVersion) c.refreshVersion.current++;
      return { committed: c.committed, value };
    },
    setLetters: value => { c.sets.letters = value; }, setLock: value => { c.sets.lock = value; },
    setKeywordCounterSnapshot: value => { c.sets.counters = value; }, setNotebookSnapshot: value => { c.sets.notebook = value; },
  });
  vm.createContext(c);
  vm.runInContext(compile(lock.getText(store).replace(/^export /u, '') + '\nconst refresh=' + refresh.getText(screen) + ';globalThis.refresh=refresh;'), c);
  return c;
}
async function main() {
  let checks = 0;
  const c = fixture(); assert.equal(await c.refresh(), true); assert.equal(c.reads, 1);
  assert.equal(c.sets.letters[0].id, 'first'); assert.equal(c.sets.lock.letter.id, 'first'); checks++;
  const empty = fixture(); empty.rows = [];
  assert.equal(await empty.refresh(), true); assert.equal(empty.reads, 1); assert.equal(empty.sets.lock, null); checks++;
  const explicit = fixture(); const snapshot = Object.freeze([incoming('snapshot')]);
  assert.equal((await explicit.getMailboxLock(snapshot)).letter, snapshot[0]); assert.equal(explicit.reads, 0); checks++;
  assert.equal(await explicit.getMailboxLock(Object.freeze([])), null); assert.equal(explicit.reads, 0); checks++;
  const fresh = fixture(); assert.equal((await fresh.getMailboxLock()).letter.id, 'first');
  assert.equal((await fresh.getMailboxLock()).letter.id, 'later'); assert.equal(fresh.reads, 2); checks++;
  const priority = fixture(); const failed = { ...waiting('failed'), status: 'failed' };
  assert.equal((await priority.getMailboxLock([incoming('incoming'), failed])).letter.id, 'failed'); checks++;
  const future = fixture(); assert.equal(await future.getMailboxLock([{ ...incoming('future'), kind: 'future-self', status: 'sealed' }]), null); checks++;
  for (const options of [{ committed: false }, { staleVersion: true }, { epoch: null }]) {
    const f = fixture(); Object.assign(f, options); assert.equal(await f.refresh(), false); assert.deepEqual(f.sets, {}); checks++;
  }
  const epoch = fixture(); assert.equal(await epoch.refresh(0), false); assert.deepEqual(epoch.sets, {}); checks++;
  const failedRead = fixture(); failedRead.failRead = true;
  await assert.rejects(() => failedRead.refresh(), /synthetic read failure/); assert.deepEqual(failedRead.sets, {}); checks++;
  console.log(`${checks} production mailbox-lock / screen-refresh cases passed; RAM ports only, no storage/network/device writes.`);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
