import { AppState, NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';

// Hosting limit, not the per-request model timeout. No requests are replayed.
export const CHAT_REPLY_BACKGROUND_LIMIT_MS = 15 * 60_000;
const CHAT_REPLY_NOTIFICATION_CHANNEL = 'junluo_chat_reply_processing';
const CHAT_REPLY_NOTIFICATION_PREVIEW_KEY = 'junluo.chat.replyNotificationPreview';
export type ChatReplyNotificationPreview = 'private' | 'full';
const waiting = new Map<string, Promise<void>>();
const activeReplies = new Set<string>();
let sequence = 0;
export function hasActiveChatReplyBackground() { return activeReplies.size > 0; }

export async function loadChatReplyNotificationPreview(): Promise<ChatReplyNotificationPreview> {
  return await AsyncStorage.getItem(CHAT_REPLY_NOTIFICATION_PREVIEW_KEY) === 'full' ? 'full' : 'private';
}

export async function saveChatReplyNotificationPreview(preview: ChatReplyNotificationPreview) {
  await AsyncStorage.setItem(CHAT_REPLY_NOTIFICATION_PREVIEW_KEY, preview);
}

export async function notifySavedBackgroundChatReply(messageId: string, current: () => boolean, content?: string) {
  const canNotify = () => Platform.OS === 'android' && AppState.currentState === 'background' && current();
  if (!canNotify()) return;
  try {
    if (!await Notifications.getNotificationChannelAsync(CHAT_REPLY_NOTIFICATION_CHANNEL)) {
      if (!canNotify()) return;
      await Notifications.setNotificationChannelAsync(CHAT_REPLY_NOTIFICATION_CHANNEL, {
        name: '君落聊天回复',
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'default',
      });
    }
    const preview = await loadChatReplyNotificationPreview().catch(() => 'private');
    if (!canNotify()) return;
    const body = preview === 'full' ? content?.trim() : undefined;
    await Notifications.scheduleNotificationAsync({
      identifier: `junluo-chat-reply:${messageId}`,
      content: {
        title: body ? '白云小姐' : '君落',
        body: body || '白云小姐回复你了',
        sound: 'default',
        data: { kind: 'chat-reply' },
      },
      trigger: { channelId: CHAT_REPLY_NOTIFICATION_CHANNEL },
    });
  } catch {
    console.warn('[chat-reply-notification] saved reply notification failed');
  }
}

export function beginChatReplyBackground() {
  const native = Platform.OS === 'android' ? NativeModules.JunLuoChatReplyBackground : undefined;
  const token = `chat-reply-${Date.now()}-${++sequence}`;
  let resolve!: () => void;
  const done = new Promise<void>(finish => { resolve = finish; });
  activeReplies.add(token);
  if (native?.begin) waiting.set(token, done);
  const timer = setTimeout(() => finish(), CHAT_REPLY_BACKGROUND_LIMIT_MS);
  function finish() {
    if (!activeReplies.delete(token)) return;
    clearTimeout(timer);
    waiting.delete(token);
    resolve();
  }
  // A missing/denied native host must not change foreground reply results.
  try {
    if (native?.begin) Promise.resolve(native.begin(token)).then(started => {
      if (!started) { waiting.delete(token); resolve(); }
    }, () => { waiting.delete(token); resolve(); });
  } catch { waiting.delete(token); resolve(); }
  return finish;
}

// This task only keeps the existing JS work awake. A cold/late invocation has
// no in-memory owner and returns immediately; it cannot generate another reply.
export async function holdChatReplyBackgroundTask(payload: { token?: unknown }) {
  if (typeof payload?.token === 'string') await waiting.get(payload.token);
}
