import { getPhoneActivityPermissionStatusResult, loadNativePhoneActivityLogs } from '../backend/phoneActivityNative';
import { formatChatAfterglowMessageTime } from '../chat/chatAfterglowProbe';
import { registerBuiltinTools } from '../tools/builtin/registerBuiltinTools';
import { resolveToolPermissionForCall } from '../tools/toolPermissions';
import { getToolDefinition } from '../tools/toolRegistry';
import { loadPersistedPhoneUsageSegmentsOverlapping, type PhoneActivityLog } from './phoneActivityStore';
import { isVisiblePhoneActivityLog } from './phoneActivityVisibility';

const MAX_TIMELINE_ROWS = 5;
export const CHAT_PHONE_ACTIVITY_WINDOW_MS = 30 * 60_000;
const validTime = (at: unknown): at is number => typeof at === 'number' && Number.isSafeInteger(at) && at > 0 && at < 8.64e15;
const time = (at: number) => formatChatAfterglowMessageTime(at).replace(/:\d{2}(?= [+-])/u, '');

type TimelineEntry = { title: string; start: number; end: number };

export function formatPhoneActivityTimeline(input: {
  since: number; now: number; logs: readonly PhoneActivityLog[]; incomplete?: boolean;
}) {
  const blockedIds = new Set(input.logs.filter(log => log.sensitive_level === 'blocked').map(log => log.id));
  const apps = new Map<string, TimelineEntry[]>();
  for (const log of input.logs) {
    if (blockedIds.has(log.id) || !isVisiblePhoneActivityLog(log)
      || (log.origin_platform && log.origin_platform !== 'android')
      || !['foreground_app', 'foreground_app_duration'].includes(log.kind)) continue;
    const recordedStart = validTime(log.started_at) ? log.started_at : log.created_at;
    if (!validTime(recordedStart) || recordedStart > input.now) continue;
    const recordedEnd = log.kind === 'foreground_app_duration'
      ? validTime(log.ended_at) ? log.ended_at : recordedStart + (log.duration_ms || 0)
      : recordedStart;
    if (!validTime(recordedEnd)) continue;
    const start = Math.max(input.since, recordedStart), end = Math.min(input.now, recordedEnd);
    if (end < start || (log.kind === 'foreground_app_duration' && end === start)) continue;
    const title = (log.title || log.source).replace(/\s+/gu, ' ').trim().slice(0, 32);
    if (!title) continue;
    const entries = apps.get(log.source) ?? [];
    entries.push({ title, start, end });
    apps.set(log.source, entries);
  }
  const entries = [...apps.values()].flatMap(rows => {
    const merged: TimelineEntry[] = [];
    for (const row of rows.sort((a, b) => a.start - b.start || b.end - a.end)) {
      const previous = merged.at(-1);
      if (previous && row.start <= previous.end) previous.end = Math.max(previous.end, row.end);
      else merged.push(row);
    }
    return merged;
  }).sort((a, b) => a.end - b.end || a.start - b.start).slice(-MAX_TIMELINE_ROWS)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (!entries.length) return '';
  return ['【近期手机记录】',
    ...entries.map(row => row.end > row.start
      ? `${time(row.start)} 至 ${time(row.end)} · ${row.title} 在前台`
      : `${time(row.start)} · ${row.title} 进入前台`),
    input.incomplete ? '记录不完整。' : '',
  ].filter(Boolean).join('\n');
}

export async function canReadPhoneActivityTimeline(requestedBy: 'chat' | 'proactive') {
  registerBuiltinTools();
  for (const id of ['phone_context.get_app_usage', 'phone_context.get_recent_activity']) {
    const tool = getToolDefinition(id);
    if (!tool || (await resolveToolPermissionForCall(tool, { input: {}, requestedBy }, undefined, true)).permission !== 'allow') return false;
  }
  const permission = await getPhoneActivityPermissionStatusResult();
  return permission.available && permission.status.usageAccess && permission.status.collectorRunning
    && permission.status.pausedUntil <= Date.now();
}

/** Local, bounded reads only. The original observation and current permissions must both be available. */
export async function loadPhoneActivityTimeline(since: number, requestedBy: 'chat' | 'proactive', now = Date.now()): Promise<string> {
  if (!validTime(since) || !validTime(now) || since >= now) return '';
  const limit = requestedBy === 'chat' ? 100 : 1000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([(async () => {
      if (!await canReadPhoneActivityTimeline(requestedBy)) return '';
      const [stored, native] = await Promise.allSettled([
        loadPersistedPhoneUsageSegmentsOverlapping(since, now, limit), loadNativePhoneActivityLogs(since, limit),
      ]);
      if (!await canReadPhoneActivityTimeline(requestedBy)) return '';
      const storedLogs = stored.status === 'fulfilled' ? stored.value : [];
      const nativeLogs = native.status === 'fulfilled' ? native.value : [];
      return formatPhoneActivityTimeline({ since, now, logs: [...storedLogs, ...nativeLogs],
        incomplete: stored.status === 'rejected' || native.status === 'rejected'
          || storedLogs.length >= limit || nativeLogs.length >= limit || !nativeLogs.length });
    })(), new Promise<string>(resolve => { timer = setTimeout(() => resolve(''), 4000); })]);
  } catch { return ''; }
  finally { if (timer !== undefined) clearTimeout(timer); }
}
