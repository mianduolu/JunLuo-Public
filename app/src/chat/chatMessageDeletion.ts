export function withoutDeletedChatMessages<T extends { id: string; replyTo?: { id: string } }>(
  messages: T[], deletedIds: ReadonlySet<string>,
): T[] {
  let changed = false;
  const kept: T[] = [];
  for (const message of messages) {
    if (deletedIds.has(message.id)) { changed = true; continue; }
    if (message.replyTo && deletedIds.has(message.replyTo.id)) {
      const { replyTo: _quote, ...rest } = message;
      kept.push(rest as T);
      changed = true;
    } else kept.push(message);
  }
  return changed ? kept : messages;
}
