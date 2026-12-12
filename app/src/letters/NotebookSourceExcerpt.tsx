import { useEffect, useState } from 'react';
import type { StyleProp, TextStyle } from 'react-native';
import { AppText as Text } from '../components/AppText';
import { findChatSessionContainingMessage, loadChatSessionMessage } from '../chat/chatStorage';
import type { NotebookEntry } from '../chat/notebookStore';
import { findFocusConversationContainingMessage } from '../focus/focusStore';
import { isFocusOriginalLog } from '../focus/focusMemorySource';
import { resolveNotebookSource, type ResolvedNotebookSource } from './notebookSource';

export function NotebookSourceExcerpt({ entry, style }: { entry: NotebookEntry; style: StyleProp<TextStyle> }) {
  const [result, setResult] = useState<{ entry: NotebookEntry; source: ResolvedNotebookSource | null; failed?: boolean } | null>(null);
  useEffect(() => {
    let active = true;
    void resolveNotebookSource(entry, async (messageId) => {
      const sessionId = await findChatSessionContainingMessage(messageId);
      return sessionId ? loadChatSessionMessage(sessionId, messageId) : null;
    }, async (messageId) => {
      const source = await findFocusConversationContainingMessage(messageId, true);
      return source?.logs.find(log => log.id === messageId && isFocusOriginalLog(log)) ?? null;
    }).then(source => {
      if (active) setResult({ entry, source });
    }).catch(() => {
      if (active) setResult({ entry, source: null, failed: true });
    });
    return () => { active = false; };
  }, [entry]);

  if (!entry.sourceMessageId && !entry.sourceExcerpt) return null;
  if (result?.entry !== entry) return <Text style={style}>正在读取原消息…</Text>;
  if (result.failed) return <Text style={style}>原消息读取失败，请重新打开小本本。</Text>;
  return <Text style={style}>{result.source ? `${result.source.role === 'I' ? '白云原话' : '原话'}：${result.source.content}` : '原消息已不可用'}</Text>;
}
