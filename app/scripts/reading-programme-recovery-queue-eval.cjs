const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const filename = path.resolve(__dirname, '../src/reading/readingProgrammeStore.ts');
const text = process.argv.includes('--source-stdin') ? fs.readFileSync(0, 'utf8') : fs.readFileSync(filename, 'utf8');
const tree = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);
const functions = ['settleInterruptedProgrammePreparations', 'commit'].map(name => {
  const declaration = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(declaration);
  return declaration.getText(tree).replace(/^export /, '');
});
const js = ts.transpileModule(functions.join('\n') + '\nreturn settleInterruptedProgrammePreparations;', {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

function fixture(books = []) {
  let epoch = 1, queue = Promise.resolve(), reads = 0, queued = 0, saves = 0, readError;
  const activeDownloads = new Map();
  const ports = {
    captureBackupRestoreDataEpoch: () => epoch,
    runBackupRestoreDataEpochCommit: async (expected, work) => expected === epoch
      ? { committed: true, value: await work() } : { committed: false },
    runReadingStoreExclusive: work => {
      queued++;
      const task = queue.then(work);
      queue = task.catch(() => undefined);
      return task;
    },
    loadReadingLibraryStrict: async () => { reads++; if (readError) throw readError; return books; },
    saveReadingLibrary: async next => { saves++; books = next; },
    retryReadingSave: work => work(),
    activeDownloads,
  };
  return {
    settle: new Function(...Object.keys(ports), js)(...Object.values(ports)),
    counts: () => ({ reads, queued, saves }),
    get books() { return books; },
    set books(next) { books = next; },
    hold() { let release; queue = new Promise(resolve => { release = resolve; }); return release; },
    setEpoch: next => { epoch = next; },
    failRead: error => { readError = error; },
    activeDownloads,
  };
}

const preparing = { id: 'synthetic-book', programme: { preparation: 'preparing', sourceName: 'fixture' } };
const ready = { ...preparing, programme: { ...preparing.programme, preparation: 'ready' } };
const flush = () => new Promise(resolve => setImmediate(resolve));

async function main() {
  for (const books of [[], [ready]]) {
    const f = fixture(books);
    const release = f.hold();
    let finished = false;
    const settled = f.settle().then(() => { finished = true; });
    await flush();
    release();
    assert.equal(finished, true, 'a clean shelf must finish while the writer is occupied');
    await settled;
    assert.deepEqual(f.counts(), { reads: 1, queued: 0, saves: 0 });
  }
  const stale = fixture([preparing]);
  const release = stale.hold();
  const waiting = stale.settle();
  await flush();
  assert.deepEqual(stale.counts(), { reads: 1, queued: 1, saves: 0 });
  stale.books = [ready];
  release();
  await waiting;
  assert.deepEqual(stale.counts(), { reads: 2, queued: 1, saves: 0 });
  assert.equal(stale.books[0], ready);

  const interrupted = fixture([preparing, { ...preparing, id: 'downloading' }]);
  interrupted.activeDownloads.set('downloading', Promise.resolve());
  await interrupted.settle();
  assert.equal(interrupted.books[0].programme.errorCode, 'programme-preparation-interrupted');
  assert.equal(interrupted.books[0].programme.preparation, 'failed');
  assert.equal(interrupted.books[0].programme.sourceName, 'fixture');
  assert.equal(interrupted.books[1].programme.preparation, 'preparing');
  assert.deepEqual(interrupted.counts(), { reads: 2, queued: 1, saves: 1 });

  const restoring = fixture([preparing]);
  const finishRestoreWait = restoring.hold();
  const rejected = assert.rejects(restoring.settle(), /programme-restore/);
  await flush();
  restoring.setEpoch(2);
  finishRestoreWait();
  await rejected;
  assert.deepEqual(restoring.counts(), { reads: 1, queued: 1, saves: 0 });
  restoring.setEpoch(null);
  await assert.rejects(restoring.settle(), /programme-restore/);
  assert.deepEqual(restoring.counts(), { reads: 1, queued: 1, saves: 0 });

  const unreadable = fixture();
  const error = Error('synthetic strict read failure');
  unreadable.failRead(error);
  await assert.rejects(unreadable.settle(), e => e === error);
  assert.deepEqual(unreadable.counts(), { reads: 1, queued: 0, saves: 0 });
  console.log('PASS 7 programme recovery cases with public production functions and RAM ports');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
