const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const bridgeSource = process.argv.includes('--bridge-source-stdin') ? fs.readFileSync(0, 'utf8') : null;

function load(name, imports = {}, warn = () => {}) {
  const source = name === 'sync/syncChatStorageBridge' && bridgeSource !== null ? bridgeSource
    : fs.readFileSync(path.join(root, 'src', name + '.ts'), 'utf8');
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText, { module, exports: module.exports, console: { warn }, require(id) {
    assert.ok(Object.hasOwn(imports, id), `unexpected dependency: ${id}`);
    return imports[id];
  }, Date, Promise, Map, Set }, { filename: name + '.js' });
  return module.exports;
}

// Full bridge, derivation, mutation validation and queue; storage/identity/crypto are RAM ports.
const protocol = load('sync/syncProtocol');
const primary = load('chat/primaryChat');
const retired = { stripRetiredActionMetadata: value => value }; // Fixtures contain no retired metadata.
const core = load('sync/syncChatCore', {
  '../chat/chatSummaryCorrection': load('chat/chatSummaryCorrection'),
  './syncProtocol': protocol, '../ai/retiredAssistantFeatureData': retired,
  '../reading/readingReference': {}, '../chat/chatTextFileReference': {}, '../chat/chatImageRecord': {},
  './syncChatRelationship': {}, '../ai/subjectiveMessages': {}, '../chat/chatReminderPlan': {},
});
const derivation = load('sync/syncChatStorageDerivation', { './syncChatCore': core, '../chat/primaryChat': primary });
const apply = load('sync/syncChatCoreApply', { './syncChatCore': core,
  '../ai/retiredAssistantFeatureData': retired, '../chat/primaryChat': primary });
const links = load('sync/syncChatObjectLink', { './syncChatCore': core });
const recovery = load('sync/syncRecoveryIntent', { './syncProtocol': protocol });
const capture = load('sync/syncMutationBatchCapture', { './syncProtocol': protocol, './syncRecoveryIntent': recovery });
const SESSIONS = 'junluo.chat.sessions', PENDING = 'junluo.sync.chatCorePendingCapture.v1';
const ACTIVE = 'junluo.chat.activeSessionId', ORDER = 'junluo.chat.sessionMessageOrder.chat-main-v1';
const LEGACY = 'junluo.chat.sessionMessages.chat-main-v1';
const key = id => `junluo.chat.sessionMessage.chat-main-v1.${id}`;
const message = id => JSON.stringify({ id, role: 'you', content: '', createdAt: 1 });
const session = JSON.stringify([{ id: 'chat-main-v1', title: 'fixture', customTitle: false,
  createdAt: 1, updatedAt: 1, messageCount: 0 }]);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const flush = () => new Promise(setImmediate);

function fixture(hooks = {}) {
  const data = new Map([[key('a'), message('a')], [key('b'), message('b')], [SESSIONS, session]]);
  const sent = [], reads = new Map(), warnings = [];
  let writes = 0, deviceReads = 0, sequence = 0, captures = 0;
  const businessWrite = async () => { writes++; await hooks.businessWrite?.(); };
  const uuid = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;
  const raw = {
    async getItem(k) {
      const count = (reads.get(k) ?? 0) + 1;
      reads.set(k, count);
      const before = data.get(k) ?? null;
      await hooks.read?.(k, count);
      return before;
    },
    async setItem(k, value) { if (k !== PENDING) await businessWrite(); data.set(k, value); },
    async multiSet(entries) { await businessWrite(); for (const [k, value] of entries) data.set(k, value); },
    async removeItem(k) { if (k !== PENDING) await businessWrite(); data.delete(k); },
    async multiRemove(keys) { await businessWrite(); keys.forEach(k => data.delete(k)); },
  };
  const queue = load('sync/syncChatCoreCaptureQueue');
  const api = load('sync/syncChatStorageBridge', {
    '@react-native-async-storage/async-storage': { default: raw },
    './syncChatCoreApply': apply, './syncChatCoreCaptureQueue': queue,
    './syncChatObjectLink': links, './syncChatStorageDerivation': derivation,
    './syncCurrentDevice': { loadCurrentSyncDevice: async () => {
      deviceReads++; await hooks.device?.(); return hooks.unpaired ? null : { identity: {}, secrets: {} };
    } },
    './syncMutationBatchCapture': capture,
    './syncMutationEnvelope': { createSyncMutationEnvelope: async () => ({
      mutationId: uuid(), revisionId: uuid(), sourceSequence: sequence, parentRevisionIds: [],
      vaultId: '11111111-1111-4111-8111-111111111111',
      sourceDeviceId: '22222222-2222-4222-8222-222222222222', createdAt: 1,
    }) },
    './syncMutationStateStore': { syncMutationStatePort: {}, enqueueSyncMutationAndAdvanceHeads: async mutation => {
      await hooks.enqueue?.(mutation); sent.push(mutation);
    } },
    './syncStore': { prepareSyncDurableIntent: async () => { captures++; }, advanceSyncDurableIntent: async () => {} },
    './syncCryptoExpo': { expoSyncRandomUuidV1: uuid },
    './syncChatObjectCaptureRuntime': { captureChatObjectsForStorageChanges: async () => {
      await hooks.objects?.(); return {};
    } },
  }, (...args) => warnings.push(args));
  return { api, data, sent, reads, hooks, queue, warnings, writes: () => writes, deviceReads: () => deviceReads, captures: () => captures,
    pending: () => JSON.parse(data.get(PENDING) ?? '[]') };
}

function replayWrite(f, method, ...args) {
  assert.ok(f.api.chatStorageSyncReplayBridge, 'remote writes require the per-write replay bridge');
  return f.api.chatStorageSyncReplayBridge[method](...args);
}

let passed = 0, failed = 0;
async function test(name, run) {
  try { await run(); passed++; console.log(`PASS ${name}`); }
  catch (error) { failed++; console.error(`FAIL ${name}\n${error.stack}`); }
}

async function main() {
  await test('actual technical classifier excludes body, summary and unknown keys', async () => {
    for (const k of [ACTIVE, ORDER, LEGACY]) assert.equal(derivation.isTechnicalChatKey(k), true);
    for (const k of [SESSIONS, key('a'), ACTIVE + '.unknown', 'junluo.chat.sessionMessageOrderX.chat-main-v1']) {
      assert.equal(derivation.isTechnicalChatKey(k), false);
    }
    const result = await derivation.deriveChatCoreMutationsForStorageChanges({
      changes: [{ kind: 'set', key: ACTIVE, value: 'chat-main-v1' }, { kind: 'set', key: ORDER, value: '{}' }],
      reader: { getItem() { throw Error('technical derivation must not read records'); } },
      envelopeFactory() { throw Error('technical derivation must not allocate mutations'); }, deletedAt: 1,
    });
    assert.equal(result.length, 0);
  });
  for (const method of ['setItem', 'multiSet', 'removeItem', 'multiRemove']) {
    await test(`technical ${method} skips a held identity but retains one original local write`, async () => {
      const gate = deferred(), f = fixture({ device: () => gate.promise });
      f.data.set(ORDER, 'old'); let done = false;
      const pending = method === 'setItem' ? f.api.chatStorageSyncBridge.setItem(ORDER, 'new')
        : method === 'multiSet' ? f.api.chatStorageSyncBridge.multiSet([[ORDER, 'new'], [ACTIVE, 'chat-main-v1']])
          : method === 'removeItem' ? f.api.chatStorageSyncBridge.removeItem(ORDER)
            : f.api.chatStorageSyncBridge.multiRemove([ORDER, LEGACY]);
      const work = pending.then(() => { done = true; });
      try {
        await flush(); assert.equal(done, true); assert.equal(f.deviceReads(), 0);
        assert.equal(f.writes(), 1); assert.equal(f.captures(), 0); assert.equal(f.sent.length, 0);
      } finally { gate.resolve(); await work; }
    });
  }
  await test('technical write retains its FIFO position behind a predecessor', async () => {
    const f = fixture(), gate = deferred(); let entered = false, done = false;
    const predecessor = f.queue.runChatCoreCaptureExclusive(async () => { entered = true; await gate.promise; });
    const pending = f.api.chatStorageSyncBridge.setItem(ORDER, 'new').then(() => { done = true; });
    try { await flush(); assert.equal(entered, true); assert.equal(done, false); assert.equal(f.writes(), 0); }
    finally { gate.resolve(); await Promise.all([predecessor, pending]); }
    assert.equal(f.writes(), 1); assert.equal(f.deviceReads(), 0);
  });
  await test('technical-only batch preserves old pending records until explicit flush resumes them', async () => {
    const f = fixture(), backlog = JSON.stringify([{ createdAt: 1,
      changes: [{ kind: 'remove', key: key('prior') }], beforeEntries: [[key('prior'), message('prior')]] }]);
    f.data.set(PENDING, backlog);
    await f.api.chatStorageSyncBridge.multiSet([[ORDER, 'new'], [ACTIVE, 'chat-main-v1']]);
    assert.equal(f.data.get(PENDING), backlog); assert.equal(f.reads.has(PENDING), false);
    assert.equal(f.deviceReads(), 0); assert.equal(f.sent.length, 0);
    await f.api.flushPendingChatStorageSyncCapture();
    assert.equal(f.deviceReads(), 1); assert.equal(f.sent.length, 1);
    assert.equal(f.sent[0].entity.id, 'prior'); assert.equal(f.sent[0].revision.operation, 'delete');
    assert.equal(f.data.has(PENDING), false); assert.equal(f.writes(), 1);
  });
  await test('body remains blocked by a held identity and is captured normally after release', async () => {
    const gate = deferred(), f = fixture({ device: () => gate.promise }); let done = false;
    const work = f.api.chatStorageSyncBridge.setItem(key('new-body'), message('new-body')).then(() => { done = true; });
    try { await flush(); assert.equal(done, false); assert.equal(f.deviceReads(), 1); assert.equal(f.writes(), 0); }
    finally { gate.resolve(); await work; }
    assert.equal(f.writes(), 1); assert.equal(f.captures(), 1); assert.equal(f.sent.length, 1);
  });
  await test('summary-only index changes still produce their actual summary mutation', async () => {
    const f = fixture(), next = JSON.parse(session); next[0].memoryOrganizedThroughId = 'a';
    await f.api.chatStorageSyncBridge.setItem(SESSIONS, JSON.stringify(next));
    assert.equal(f.deviceReads(), 1); assert.equal(f.writes(), 1); assert.equal(f.captures(), 1);
    assert.equal(f.sent.length, 1); assert.equal(f.sent[0].entity.type, 'message-summary');
  });
  await test('mixed body/order batch retains full capture and pending replay', async () => {
    const f = fixture(); f.data.set(PENDING, JSON.stringify([{ createdAt: 1,
      changes: [{ kind: 'remove', key: key('prior') }], beforeEntries: [[key('prior'), message('prior')]] }]));
    await f.api.chatStorageSyncBridge.multiSet([[ORDER, 'new'], [key('mixed'), message('mixed')]]);
    assert.equal(f.deviceReads(), 1); assert.equal(f.writes(), 1); assert.equal(f.captures(), 1);
    assert.deepEqual(f.sent.map(m => [m.entity.id, m.revision.operation]), [['prior', 'delete'], ['mixed', 'append']]);
    assert.equal(f.pending().length, 0);
  });
  for (const [k, value] of [[ACTIVE, 'foreign'], ['junluo.chat.sessionMessageOrder.foreign', '{}'], ['junluo.chat.sessionMessages.foreign', '[]']]) {
    await test(`invalid old session is rejected before technical set: ${k}`, async () => {
      const f = fixture(), before = new Map(f.data);
      await assert.rejects(f.api.chatStorageSyncBridge.setItem(k, value));
      assert.deepEqual(f.data, before); assert.equal(f.writes(), 0); assert.equal(f.deviceReads(), 0);
    });
  }
  await test('unknown keys retain derivation failure and its original local fallback warning', async () => {
    const f = fixture(), k = 'junluo.chat.unknown-fixture';
    await f.api.chatStorageSyncBridge.setItem(k, 'new');
    assert.equal(f.deviceReads(), 1); assert.equal(f.writes(), 1); assert.equal(f.data.get(k), 'new');
    assert.equal(f.captures(), 0); assert.equal(f.sent.length, 0);
    assert(f.warnings.some(args => String(args[0]).includes('sync capture unavailable')));
    assert(f.warnings.some(args => String(args[1]).includes('未登记 key')));
  });
  await test('technical local failure preserves its original error and never rewrites', async () => {
    const failure = Error('technical original I/O error'), f = fixture({ businessWrite() { throw failure; } });
    const before = new Map(f.data);
    await assert.rejects(f.api.chatStorageSyncBridge.setItem(ORDER, 'new'), error => error === failure);
    assert.equal(f.writes(), 1); assert.equal(f.deviceReads(), 0); assert.equal(f.captures(), 0);
    assert.deepEqual(f.data, before); assert.equal(f.warnings.length, 0);
  });
  await test('paired normal removal captures once, writes once and creates one deletion without pending fallback', async () => {
    const f = fixture();
    await f.api.chatStorageSyncBridge.removeItem(key('a'));
    assert.equal(f.captures(), 1); assert.equal(f.writes(), 1); assert.equal(f.data.has(key('a')), false);
    assert.equal(f.sent.length, 1); assert.equal(f.sent[0].revision.operation, 'delete');
    assert.equal(f.sent[0].entity.id, 'a'); assert.equal(f.pending().length, 0);
  });
  await test('paired local write failure keeps its original error without fallback rewrite or pending capture', async () => {
    const failure = new Error('fixture local business write failure');
    const f = fixture({ businessWrite() { throw failure; } }), before = new Map(f.data);
    await assert.rejects(f.api.chatStorageSyncBridge.removeItem(key('a')), error => error === failure);
    assert.equal(f.captures(), 1); assert.equal(f.writes(), 1); assert.deepEqual(f.data, before);
    assert.equal(f.sent.length, 0); assert.equal(f.pending().length, 0);
  });
  for (const operation of ['remove', 'session-shrink', 'multiSet-shrink']) {
    for (const persistent of [false, true]) await test(`${operation}: ${persistent ? 'persistent failure preserves local records' : 'transient failure retains the deletion before-image'}`, async () => {
      const target = operation === 'remove' ? key('a') : SESSIONS;
      const failure = new Error('fixture before-image read failure');
      const f = fixture({ read(k, count) { if (k === target && (count === 1 || persistent)) throw failure; } });
      const before = new Map(f.data);
      const pending = operation === 'remove' ? f.api.chatStorageSyncBridge.removeItem(target)
        : operation === 'session-shrink' ? f.api.chatStorageSyncBridge.setItem(target, '[]')
        : f.api.chatStorageSyncBridge.multiSet([[target, '[]'], [key('a'), message('a')]]);
      if (persistent) {
        await assert.rejects(pending, error => error === failure);
        assert.equal(f.writes(), 0); assert.deepEqual(f.data, before); assert.equal(f.pending().length, 0);
      } else {
        await pending;
        assert.equal(f.reads.get(target), 2); assert.equal(f.writes(), 1);
        const queued = f.pending(); assert.equal(queued.length, 1);
        assert.equal(new Map(queued[0].beforeEntries).get(target), before.get(target));
        await f.api.flushPendingChatStorageSyncCapture();
        assert.equal(f.sent.length, 1); assert.equal(f.sent[0].revision.operation, 'delete');
        assert.equal(f.sent[0].entity.type, operation === 'remove' ? 'subjective-message' : 'session');
        assert.equal(f.pending().length, 0);
      }
    });
  }
  await test('multiRemove with one unreadable before-image performs no partial local deletion', async () => {
    const failure = new Error('fixture persistent read failure');
    const f = fixture({ read(k) { if (k === key('b')) throw failure; } }), before = new Map(f.data);
    await assert.rejects(f.api.chatStorageSyncBridge.multiRemove([key('a'), key('b')]), error => error === failure);
    assert.equal(f.writes(), 0); assert.deepEqual(f.data, before); assert.equal(f.pending().length, 0);
  });
  await test('fallback waits for all initially launched reads and re-reads only missing keys', async () => {
    const gate = deferred(), f = fixture({ read(k, count) {
      if (k === key('a') && count === 1) throw new Error('fixture first read failure');
      if (k === key('b') && count === 1) return gate.promise;
    } });
    const pending = f.api.chatStorageSyncBridge.multiRemove([key('a'), key('b')]);
    try { await flush(); assert.equal(f.writes(), 0); }
    finally { gate.resolve(); await pending; }
    assert.equal(f.reads.get(key('a')), 2); assert.equal(f.reads.get(key('b')), 1);
    await f.api.flushPendingChatStorageSyncCapture();
    assert.equal(f.sent.length, 2); assert.ok(f.sent.every(mutation => mutation.revision.operation === 'delete'));
  });
  for (const laterFailure of ['objects', 'pending-flush']) await test(`complete before-images preserve local-first after ${laterFailure} failure`, async () => {
    const failure = new Error('fixture later capture failure'); let first = true;
    const failOnce = () => { if (first) { first = false; throw failure; } };
    const f = fixture(laterFailure === 'objects' ? { objects: failOnce } : { enqueue: failOnce });
    if (laterFailure === 'pending-flush') f.data.set(PENDING, JSON.stringify([{
      createdAt: 1, changes: [{ kind: 'remove', key: key('prior') }], beforeEntries: [[key('prior'), message('prior')]],
    }]));
    await f.api.chatStorageSyncBridge.removeItem(key('a'));
    assert.equal(f.writes(), 1); assert.equal(f.data.has(key('a')), false); assert.equal(f.reads.get(key('a')), 1);
    const queued = f.pending(); assert.equal(new Map(queued.at(-1).beforeEntries).get(key('a')), message('a'));
    await f.api.flushPendingChatStorageSyncCapture();
    assert.equal(f.sent.length, laterFailure === 'objects' ? 1 : 2);
    assert.ok(f.sent.every(mutation => mutation.revision.operation === 'delete')); assert.equal(f.pending().length, 0);
  });
  for (const mode of ['unpaired', 'remote-replay']) await test(`${mode} keeps its local-only write path`, async () => {
    const f = fixture({ unpaired: mode === 'unpaired', read() { throw new Error('unexpected before-image read'); } });
    const remove = () => f.api.chatStorageSyncBridge.removeItem(key('a'));
    if (mode === 'remote-replay') await replayWrite(f, 'removeItem', key('a')); else await remove();
    assert.equal(f.writes(), 1); assert.equal(f.data.has(key('a')), false);
    assert.equal(f.reads.size, 0); assert.equal(f.deviceReads(), mode === 'remote-replay' ? 0 : 1);
    assert.equal(f.pending().length, 0); assert.equal(f.sent.length, 0);
  });
  for (const method of ['setItem', 'multiSet', 'removeItem', 'multiRemove']) {
    await test(`remote replay ${method} skips capture only for its own write`, async () => {
      const f = fixture();
      const args = method === 'setItem' ? [key('remote'), message('remote')]
        : method === 'multiSet' ? [[[key('remote'), message('remote')]]]
        : method === 'removeItem' ? [key('a')] : [[key('a'), key('b')]];
      await replayWrite(f, method, ...args);
      assert.equal(f.sent.length, 0); assert.equal(f.captures(), 0); assert.equal(f.deviceReads(), 0);
      assert.equal(f.pending().length, 0);
      await f.api.chatStorageSyncBridge.setItem(key('local'), message('local'));
      assert.equal(f.sent.length, 1); assert.equal(f.sent[0].entity.id, 'local');
      assert.equal(f.sent[0].revision.operation, 'append'); assert.equal(f.captures(), 1);
    });
  }
  for (const method of ['setItem', 'multiSet']) {
    await test(`remote replay ${method} retains the primary-chat boundary`, async () => {
      const f = fixture(), before = new Map(f.data);
      const foreign = 'junluo.chat.sessionMessage.foreign.fixture';
      const args = method === 'setItem' ? [foreign, message('fixture')]
        : [[[key('valid'), message('valid')], [foreign, message('fixture')]]];
      await assert.rejects(replayWrite(f, method, ...args));
      assert.deepEqual(f.data, before); assert.equal(f.writes(), 0); assert.equal(f.sent.length, 0);
    });
  }
  console.log(`chat-storage-capture-failure-eval: ${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch(error => { console.error(error); process.exitCode = 1; });
