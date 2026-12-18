import { explorationDateKey } from './publicExplorationQuota';
import type { WebVoyageLogEntry } from './webVoyage';
import { isWebVoyageShareableReading } from './webVoyageReading';

type DiaryEntry = Pick<WebVoyageLogEntry, 'at' | 'id' | 'sourceType' | 'stage' | 'status'
  | 'detail' | 'summary' | 'readingStatus' | 'failureReason'>;

function outcomeLabel(entry: DiaryEntry): string | undefined {
  if (entry.status === 'skipped') {
    if (entry.stage === 'query' && entry.detail === '本次选择暂不探索。') return '先不逛';
    if (entry.stage === 'search' && entry.detail === '本次没有选择网页。') return '先不看';
  }
  if (entry.status === 'completed' && entry.summary?.trim() && isWebVoyageShareableReading(entry)) return '带回见闻';
  if (entry.status !== 'failed') return undefined;
  switch (entry.stage) {
    case 'query': return '选题失败';
    case 'search': return entry.failureReason?.startsWith('page_choice') ? '选页失败' : '搜索阶段失败';
    case 'fetch': return '取正文失败';
    case 'summarize': return '整理失败';
    default: return '生成失败';
  }
}

export function formatDailyWebVoyageStatus(
  now: number, attemptCount: number | undefined, limit: number, entries: readonly DiaryEntry[] | undefined,
): string {
  const quota = attemptCount === undefined ? '今日网页／GitHub 共用机会暂不可读'
    : `今日网页／GitHub 共用机会已用 ${attemptCount} / ${limit}`;
  if (!entries) return `${quota}\n远游结果暂不可读`;
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  const day = explorationDateKey(now);
  for (const entry of entries) {
    if (entry.at > now || explorationDateKey(entry.at) !== day || seen.has(entry.id)) continue;
    seen.add(entry.id);
    const label = outcomeLabel(entry);
    if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const outcomes = [...counts].map(([label, count]) => `${label} ${count} 次`);
  return outcomes.length ? `${quota}\n${outcomes.join(' · ')}`
    : attemptCount ? `${quota}\n暂无可显示的远游结果` : quota;
}
