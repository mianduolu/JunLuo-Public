import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { AppText as Text } from '../components/AppText';
import { loadPostReplyStatus, retryGeneratedPostReplySave, retryPostReply, subscribePostReplyStatus } from './baiyunPostReplyRuntime';
import { postStyles as s } from './baiyunPostStyles';

/** Technical status only. Its private event does not reload the post feed or the composer. */
export function BaiyunPostReplyStatus({ postId }: { postId: string }) {
  const [status, setStatus] = useState<Awaited<ReturnType<typeof loadPostReplyStatus>>>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true, revision = 0;
    const refresh = () => { const request = ++revision; void loadPostReplyStatus(postId).then(value => {
      if (current && request === revision) setStatus(value);
    }).catch(() => undefined); };
    refresh();
    const unsubscribe = subscribePostReplyStatus(refresh);
    return () => { current = false; unsubscribe(); };
  }, [postId]);
  if (!status) return null;
  return <View style={s.wrap}>
    <Text accessibilityRole="alert" style={[s.muted, s.grow]}>{status.message}</Text>
    <Pressable accessibilityRole="button" disabled={busy} style={s.button} onPress={() => {
      if (busy) return;
      setBusy(true);
      const retry = status.kind === 'generated' ? retryGeneratedPostReplySave : retryPostReply;
      void retry(postId, status.source).catch(() => undefined).finally(() => setBusy(false));
    }}><Text accessibilityLiveRegion="polite" style={s.link}>{busy ? '处理中…' : status.kind === 'generated' ? '再存一次' : '重试'}</Text></Pressable>
  </View>;
}
