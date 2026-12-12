import type { NotebookEntry } from '../chat/notebookStore';

type SourceMessage = { role: string; content: string };
export type ResolvedNotebookSource = { role?: 'I' | 'you'; content: string };

export async function resolveNotebookSource(
  entry: Pick<NotebookEntry, 'sourceMessageId' | 'sourceExcerpt'>,
  findMessage: (id: string) => Promise<SourceMessage | null>,
  findFocusMessage: (id: string) => Promise<SourceMessage | null>,
): Promise<ResolvedNotebookSource | null> {
  const id = entry.sourceMessageId;
  if (!id) return entry.sourceExcerpt ? { content: entry.sourceExcerpt } : null;
  // FocusScreen assigns this prefix, so these IDs can bypass the chat write queue.
  if (!id.startsWith('focus-log-')) {
    const message = await findMessage(id);
    if (message) return message.role === 'you' && message.content.trim() ? { role: 'you', content: message.content } : null;
  }
  const focus = await findFocusMessage(id);
  return focus && (focus.role === 'I' || focus.role === 'you') && focus.content.trim()
    ? { role: focus.role, content: focus.content } : null;
}
