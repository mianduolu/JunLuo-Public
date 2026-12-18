import { formatChatAfterglowMessageTime } from '../chat/chatAfterglowProbe';

type Activity = { kind: string; createdAt: number; startedAt?: number; endedAt?: number;
  durationMs?: number; title?: string; source: string; summary?: string };

const validTime = (n: number | undefined): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n < 8.64e15;
const time = (n: number | undefined) => validTime(n) ? formatChatAfterglowMessageTime(n) : '未记录';

function duration(ms: number | undefined) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '未记录';
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${Math.max(1, seconds)}秒`;
  const minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60), rest = minutes % 60;
  return hours ? `${hours}小时${rest ? `${rest}分钟` : ''}` : `${minutes}分钟`;
}

/** Preserve event types and original times in the existing five-record summary. */
export function phoneActivityReading(activities: readonly Activity[]): string {
  const lines = activities.slice(0, 5).map(a => {
    const app = a.title || a.source;
    if (a.kind === 'notification') return `通知到达｜${time(a.createdAt)}｜${app}｜${a.summary ?? ''}`;
    if (a.kind === 'foreground_app') return `应用进入前台｜${time(a.createdAt)}｜${app}`;
    if (a.kind === 'foreground_app_duration') return `前台停留｜${time(a.startedAt)}—${time(a.endedAt)}｜${app}｜${duration(a.durationMs)}`;
    return `其它记录｜${time(a.createdAt)}｜${app}｜${a.summary ?? ''}`;
  });
  const selected = ['近期手机记录：', ...lines];
  while (selected.length > 1 && selected.join('\n').length > 1200) selected.pop();
  return selected.join('\n');
}
