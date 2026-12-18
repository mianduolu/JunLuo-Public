const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function production(file, names, ports) {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), ts.ScriptTarget.Latest, true);
  const declarations = new Map();
  function visit(node) {
    if ((ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) && node.name) {
      const name = node.name.getText(source);
      if (names.includes(name)) declarations.set(name, (ts.isVariableDeclaration(node) ? 'const ' : '') + node.getText(source));
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(declarations.size, names.length);
  const input = names.map(name => declarations.get(name).replace(/^export /, '')).join('\n') + `\nreturn { ${names.join(', ')} };`;
  const js = ts.transpileModule(input, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(ports), js)(...Object.values(ports));
}

const { withoutDeletedChatMessages } = production('chat/chatMessageDeletion.ts', ['withoutDeletedChatMessages'], {});
const sessionId = 'chat-main-v1';
const ids = messages => messages.map(message => message.id);
const before = { id: 'keep', role: 'you', createdAt: 1 };
const removed = { id: 'confirmed', role: 'I', createdAt: 2 };
const late = { id: 'late', role: 'you', createdAt: 3, replyTo: removed };
const draft = { id: 'draft', role: 'I', createdAt: 4 };

function fixture(failure) {
  let records = [before, removed], shown = [...records, draft], index = { id: sessionId, contextCompression: { summary: 'old summary' } };
  const events = [], errors = [];
  let queued = Promise.resolve(), current = true, heartCalled = false;
  const appStorage = {
    getItem: async key => key === 'sessions' ? JSON.stringify([index]) : sessionId,
    setItem: async (_key, value) => {
      if (failure === 'index') throw Error('fixture index write rejected');
      index = JSON.parse(value)[0];
    },
  };
  const storage = production('chat/chatStorage.ts', ['replaceChatSessionMessages', 'contextAfterSingleDeletion', 'deleteStoredChatMessage', 'rollbackStoredChatMessages'], {
    PRIMARY_CHAT_SESSION_ID: sessionId, CHAT_SESSIONS_KEY: 'sessions', ACTIVE_CHAT_SESSION_KEY: 'active',
    SLEEP_REPLY_DRAFT_KEY: 'sleep', RawAsyncStorage: { getItem: async () => null }, readSleepReplyDraft: () => null,
    AsyncStorage: appStorage, enqueueChatStateWrite: work => queued.then(work),
    assertPrimaryStoredIndex: raw => ({ readSessions: [{ index: JSON.parse(raw)[0] }] }),
    loadSessionMessagePage: async () => ({ messages: records }), hydrateSession: value => value,
    updateChatSession: (value, messages) => ({ ...value, messages }), emptyChatContextCompressionState: { summary: '' },
    discardPendingChatReplyDraftNow: async () => ({ messages: [draft] }), withoutDeletedChatMessages,
    writeSessionMessagesIncrementally: async (_id, messages) => {
      if (failure === 'records') throw Error('fixture records write rejected');
      records = messages;
    },
    toSessionIndex: ({ messages, ...value }) => value, readSessionIndex: value => ({ index: value }),
    invalidateChatMessageWriteSnapshots: (_id, deleted) => events.push([...deleted]),
    emitChatDataChanged: () => {}, cachedSessionIds: new Set(),
  });
  const messagesRef = { get current() { return shown; } };
  const { rollbackActiveSessionToMessage: rollback } = production('chat/useChatSessionsController.ts', ['rollbackActiveSessionToMessage'], {
    useCallback: callback => callback, activeSessionRef: { current: sessionId }, isSending: () => false,
    optionsRef: { current: { isSending: () => false, onSessionContextLoaded: () => {}, onStorageError: error => errors.push(error) } },
    rollbackInFlightRef: { current: false }, mountedRef: { current: true }, canCommitChatData: () => current,
    runChatDataWrite: async work => { await work(); return true; }, clearMemoryIngestionForSession: async () => {},
    ...storage, messagesRef, sessionsRef: { current: [{ id: sessionId }] }, withoutDeletedChatMessages,
    mergeSubjectiveMessages: (preferred, incoming) => [...new Map([...incoming, ...preferred].map(message => [message.id, message])).values()],
    filterDeletedMessages: (_id, messages) => messages, CHAT_MESSAGE_PAGE_SIZE: 40, skipNextStoredMessageMergeRef: { current: false },
    updateLoadedMessageStartIndex: () => {}, commitMessages: messages => { shown = messages; }, commitSessions: () => {},
    updateChatSession: (session, messages) => ({ ...session, messages }),
    removeHeartCorpusEntriesForMessageIds: () => { heartCalled = true; return new Promise(() => {}); },
  });
  return { rollback, storage, isCurrent: () => current, events, errors, view: () => shown, records: () => records, index: () => index, heartCalled: () => heartCalled,
    append: message => { records = [...records, message]; shown = [...shown, message]; },
    hold: promise => { queued = promise; }, invalidate: () => { current = false; } };
}

async function main() {
  const second = { id: 'second-selected', role: 'I', createdAt: 3 };
  const survivor = { id: 'kept-quote', role: 'you', createdAt: 4, replyTo: second };
  const batch = fixture();
  batch.append(second);
  batch.append(survivor);
  batch.index().contextCompression.summarizedThroughMessageId = second.id;
  batch.index().contextCompression.summarizedThroughAt = second.createdAt;
  const savedBatch = await batch.storage.deleteStoredChatMessage(sessionId, [removed.id, second.id, removed.id], batch.isCurrent);
  assert(savedBatch);
  assert.deepEqual(ids(batch.records()), [before.id, survivor.id]);
  assert.equal(batch.records()[1].replyTo, undefined);
  assert.deepEqual(batch.events, [[removed.id, second.id]]);
  assert.equal(batch.index().contextCompression.reasoningRevision, 1);
  assert.equal(batch.index().contextCompression.summary, '');

  for (const invalid of ['missing', 'voice', 'stale']) {
    const f = fixture();
    f.append({ ...second, voiceCallRecord: invalid === 'voice' ? {} : undefined });
    if (invalid === 'stale') f.invalidate();
    const selected = [removed.id, invalid === 'missing' ? 'missing-message' : second.id];
    assert.equal(await f.storage.deleteStoredChatMessage(sessionId, selected, f.isCurrent), null);
    assert.deepEqual(ids(f.records()), [before.id, removed.id, second.id]);
    assert.deepEqual(f.events, []);
  }
  const failedBatch = fixture('records');
  failedBatch.append(second);
  await assert.rejects(failedBatch.storage.deleteStoredChatMessage(sessionId, [removed.id, second.id], failedBatch.isCurrent));
  assert.deepEqual(ids(failedBatch.records()), [before.id, removed.id, second.id]);
  assert.deepEqual(failedBatch.events, []);
  console.log('PASS batch deletion: exact IDs, quotes, one revision, missing/voice/stale rejection and failed write');

  const order = [removed];
  const success = fixture();
  let release;
  success.hold(new Promise(resolve => { release = resolve; }));
  const pending = success.rollback(removed.id, order);
  success.append(late);
  assert.equal(await success.rollback(removed.id, order), null);
  assert.deepEqual(ids(success.view()), ['keep', 'confirmed', 'draft', 'late']);
  release();
  assert(await pending);
  assert.deepEqual(ids(success.records()), ['keep', 'late']);
  assert.deepEqual(ids(success.view()).sort(), ['keep', 'late']);
  assert.equal(success.records()[1].replyTo, undefined);
  assert.deepEqual(success.events, [['confirmed', 'draft']]);
  assert(success.heartCalled());
  assert.equal(success.index().contextCompression.reasoningRevision, 1);
  assert.equal(success.index().contextCompression.summary, '');

  for (const stage of ['index', 'records']) {
    const failed = fixture(stage);
    assert.equal(await failed.rollback(removed.id, order), null);
    assert.deepEqual(ids(failed.view()), ['keep', 'confirmed', 'draft']);
    assert.deepEqual(ids(failed.records()), ['keep', 'confirmed']);
    assert.equal(failed.errors.length, 1);
    assert.deepEqual(failed.events, []);
    if (stage === 'records') assert.equal(failed.index().contextCompression.summary, '');
  }
  const stale = fixture();
  stale.hold(new Promise(resolve => { release = resolve; }));
  const waiting = stale.rollback(removed.id, order);
  await Promise.resolve();
  await Promise.resolve();
  stale.invalidate();
  release();
  assert.equal(await waiting, null);
  assert.deepEqual(ids(stale.records()), ['keep', 'confirmed']);

  const { protectChatSummaryAutosave } = production('chat/chatSummaryCorrection.ts', ['protectChatSummaryAutosave'], {});
  const cleared = success.index().contextCompression;
  assert.equal(protectChatSummaryAutosave(cleared, { summary: 'old summary' }), cleared);
  const liveOrder = [before, removed];
  let buttons, sentRange, finishSave, exits = 0, pendingFeedback = false;
  const noop = () => {};
  const { handleRollbackToMessage } = production('screens/ChatScreen.tsx', ['handleRollbackToMessage'], {
    replyBusy: false, activeSessionId: sessionId, activeSessionRef: { current: sessionId },
    captureBackupRestoreDataEpoch: () => 1, canCommitBackupRestoreDataEpoch: () => true,
    loadChatSessionMessageOrder: async () => liveOrder,
    Alert: { alert: (_title, _description, options) => { buttons = options; } },
    deletionFeedback: { begin: (kind, id) => {
      assert.equal(kind, 'rollback');
      assert.equal(id, sessionId);
      pendingFeedback = true;
      return () => { pendingFeedback = false; };
    } },
    rollbackActiveSessionToMessage: async (_id, range) => {
      sentRange = range;
      return new Promise(resolve => { finishSave = resolve; });
    },
    historySearch: { returnToLatest: () => { exits++; } },
    pendingFactMessagesRef: { current: [] }, answeredYouMessageIdsRef: { current: new Set() },
    setMemoryCandidates: noop, clearScheduleReviews: noop, clearExpenseReviews: noop, setOrganizedThroughId: noop,
    setProactiveReviewedThroughId: noop, clearSessionMemoryState: noop, setMemoryRecallOpen: noop,
    resetConversationInteraction: noop, setError: noop, setMemoryNotice: noop, clearReplyingToMessage: noop,
    cancelPendingReplyWait: noop, needsFollowUpRef: { current: false }, setQueuedMessageCount: noop,
    requestRef: { current: null }, showTransientMemoryNotice: noop, InteractionManager: { runAfterInteractions: noop },
  });
  await handleRollbackToMessage(removed);
  assert.equal(pendingFeedback, false);
  liveOrder.push(late);
  const rejected = buttons[1].onPress();
  assert.deepEqual(ids(sentRange), ['confirmed']);
  assert.equal(exits, 0);
  assert.equal(pendingFeedback, true);
  finishSave(null);
  await rejected;
  assert.equal(exits, 0);
  assert.equal(pendingFeedback, false);
  const saved = buttons[1].onPress();
  assert.equal(exits, 0);
  assert.equal(pendingFeedback, true);
  finishSave({ keptMessages: [before, late], removedMessages: [removed] });
  await saved;
  assert.equal(exits, 1);
  assert.equal(pendingFeedback, false);
  console.log('PASS queued confirmed range, late input, quotes, unpublished draft, repeated confirmation, heart cleanup, index and record failures, stale epoch, stale summary.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
