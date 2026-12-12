import type { SubjectiveMessage } from '../ai/subjectiveMessages';

type SourceCoverage = { sessionId: string; dataEpoch: number | null; through: number; revisions: Map<string, string> };
// Keep the most recent attempt so a delayed send receipt cannot retry a covered source.
const sources = new WeakMap<object, SourceCoverage>();
const revision = (message: SubjectiveMessage) => JSON.stringify([
  message.createdAt, message.content, message.voice, message.images?.map(image => image.id), message.readingReference, message.replyTo,
]);

export function recordChatReplySourceCoverage(owner: object, sessionId: string, dataEpoch: number | null,
  messages: readonly SubjectiveMessage[]) {
  const revisions = new Map<string, string>();
  let through = 0;
  for (const message of messages) {
    if (message.role !== 'you') continue;
    through = Math.max(through, message.createdAt);
    revisions.set(message.id, revision(message));
  }
  sources.set(owner, { sessionId, dataEpoch, through, revisions });
}

export function readChatReplySourceCoverage(owner: object, sessionId: string, dataEpoch: number | null,
  messages: readonly SubjectiveMessage[]) {
  const source = sources.get(owner);
  if (!source || source.sessionId !== sessionId || source.dataEpoch !== dataEpoch) return null;
  const includes = (message: SubjectiveMessage) => source.revisions.get(message.id) === revision(message);
  const pendingCount = new Set(messages.filter(message => message.role === 'you' && !includes(message)
    && (source.revisions.has(message.id) || message.createdAt >= source.through)).map(message => message.id)).size;
  return { includes, pendingCount };
}
