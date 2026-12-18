import type { SubjectiveMessage } from '../ai/subjectiveMessages';
import { loadChatSessionMessageOrder, loadChatSessionMessagePage } from './chatStorage';
import { chatImageSourceRevision } from './chatImageRecord';

type ChatRequestHistoryInput = {
  sessionId: string;
  throughMessage: SubjectiveMessage;
  summarizedThroughMessageId?: string | null;
  summarizedThroughAt?: number | null;
  summaryPaused?: boolean;
  /** Existing capacity selector; for an unpaused summary it must return a retained suffix. */
  selectMessages?: (messages: SubjectiveMessage[]) => SubjectiveMessage[];
  isCurrent: () => boolean;
};

/** Image observations may update while the original question and attachment stay unchanged. */
function chatHistorySourceSnapshot(message: SubjectiveMessage) {
  const { images, chatImageReviewAttempt: _reviewAttempt, ...original } = message;
  return JSON.stringify({ ...original,
    ...(images ? { images: images.map(image => chatImageSourceRevision(message, image)) } : {}),
  });
}

/** Request-only history. The caller has already saved the current real message. */
export async function loadCheckedChatRequestHistory(input: ChatRequestHistoryInput) {
  const assertCurrent = () => {
    if (!input.isCurrent()) throw Object.assign(new Error('chat_request_history_cancelled'), { name: 'AbortError' });
  };
  assertCurrent();
  const order = await loadChatSessionMessageOrder(input.sessionId, { strict: true });
  assertCurrent();
  const end = order.findIndex(message => message.id === input.throughMessage.id) + 1;
  if (!end) throw new Error('chat_request_history_source_missing');
  const boundary = order.findIndex(message => message.id === input.summarizedThroughMessageId);
  const safeTimeBoundary = input.summaryPaused && typeof input.summarizedThroughAt === 'number'
    ? order.slice(0, end).findIndex(message => message.createdAt > input.summarizedThroughAt!) : -1;
  const start = boundary >= 0 && boundary < end ? boundary + 1
    : input.summaryPaused ? safeTimeBoundary >= 0 ? safeTimeBoundary : Math.max(0, end - 12) : 0;
  let cursor = end;
  let buffered: SubjectiveMessage[] = [];
  let selected: SubjectiveMessage[] = [];
  while (cursor > start) {
    const pageStart = input.selectMessages && !input.summaryPaused ? Math.max(start, cursor - 64) : start;
    const page = await loadChatSessionMessagePage(input.sessionId, { beforeIndex: cursor, limit: cursor - pageStart });
    assertCurrent();
    const expected = order.slice(pageStart, cursor);
    if (page.startIndex !== pageStart || page.messages.length !== expected.length
      || page.messages.some((message, index) => message.id !== expected[index].id
        || message.createdAt !== expected[index].createdAt)) throw new Error('chat_request_history_changed');
    buffered = [...page.messages, ...buffered];
    cursor = pageStart;
    selected = input.selectMessages ? input.selectMessages(buffered) : buffered;
    // The existing budget selects a suffix. Once it cuts an older prefix, more
    // older messages cannot enlarge that suffix. Paused summaries use the full range.
    if (!input.summaryPaused && selected.length < buffered.length) break;
  }
  const assertOrderCurrent = async () => {
    const currentOrder = await loadChatSessionMessageOrder(input.sessionId, { strict: true });
    assertCurrent();
    // A deletion/reorder invalidates offsets. Later appended turns remain outside this request.
    if (currentOrder.length < end || order.slice(0, end).some((message, index) =>
      currentOrder[index]?.id !== message.id || currentOrder[index]?.createdAt !== message.createdAt)) {
      throw new Error('chat_request_history_changed');
    }
  };
  await assertOrderCurrent();
  const source = buffered.at(-1);
  if (source && (source.id !== input.throughMessage.id || source.role !== input.throughMessage.role
    || source.content !== input.throughMessage.content || source.createdAt !== input.throughMessage.createdAt)) {
    throw new Error('chat_request_history_source_changed');
  }
  const revisions = new Map(selected.map(message => [message.id, chatHistorySourceSnapshot(message)]));
  const selectedStart = selected.length ? order.findIndex(message => message.id === selected[0].id) : end;
  const assertSourcesCurrent = async () => {
    assertCurrent();
    await assertOrderCurrent();
    for (let cursor = selectedStart; cursor < end; cursor += 64) {
      const pageEnd = Math.min(end, cursor + 64);
      const page = await loadChatSessionMessagePage(input.sessionId, { beforeIndex: pageEnd, limit: pageEnd - cursor });
      assertCurrent();
      if (page.startIndex !== cursor || page.messages.length !== pageEnd - cursor
        || page.messages.some((message, index) => message.id !== order[cursor + index].id
          || message.createdAt !== order[cursor + index].createdAt
          || revisions.has(message.id) && chatHistorySourceSnapshot(message) !== revisions.get(message.id))) {
        throw new Error('chat_request_history_source_changed');
      }
    }
    await assertOrderCurrent();
  };
  return { messages: selected, assertSourcesCurrent };
}

export async function loadChatRequestHistory(input: ChatRequestHistoryInput): Promise<SubjectiveMessage[]> {
  return (await loadCheckedChatRequestHistory(input)).messages;
}
