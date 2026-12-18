import { explorationDateKey } from './publicExplorationQuota';
import type { WebVoyageLogEntry } from './webVoyage';
import { isWebVoyageShareableReading } from './webVoyageReading';

type DiaryEntry = Pick<WebVoyageLogEntry, 'at' | 'id' | 'sourceType' | 'stage' | 'status'
  | 'detail' | 'summary' | 'readingStatus' | 'failureReason'>;

export function describeWebVoyageTopicFailure(entry: Pick<DiaryEntry, 'stage' | 'status' | 'failureReason' | 'detail'>) {
  if (entry.stage !== 'query' || entry.status !== 'failed' || entry.failureReason !== 'query_failed') return undefined;
  const detail = entry.detail.trim();
  const http = /^query_http_([45]\d{2})(?:\s+(.*))?$/us.exec(detail);
  if (http) return { title: `选题接口拒绝请求（HTTP ${http[1]}）`, detail: http[2] };
  if (/^(?:timeout|timed out)$/iu.test(detail)) return { title: '选题超时', detail: '没能在等待时间内收到模型的完整回复。' };
  if (/^(?:Network request failed|Failed to fetch|fetch failed)$/iu.test(detail)) {
    return { title: '选题时网络请求失败', detail: '这次没能取得搜索词。' };
  }
  if (/^(?:AbortError|Aborted|The operation was aborted\.?|The user aborted a request\.?)$/iu.test(detail)) {
    return { title: '选题请求中断', detail: '这次没有记录到中断原因。' };
  }
  if (detail === 'query_config_missing') return { title: '选题缺少模型连接', detail: '请检查生活创作模型的连接设置。' };
  return { title: '选题失败', detail: detail === 'unknown_error' ? undefined : detail };
}

export function webVoyageStatusLabel(entry: Pick<DiaryEntry, 'stage' | 'status' | 'detail' | 'failureReason'>) {
  if (entry.status === 'skipped' && entry.stage === 'waiting') return '未出门';
  if (entry.status === 'skipped' && entry.stage === 'query' && entry.detail === '本次选择暂不探索。') return '这次先不逛';
  if (entry.status === 'skipped' && entry.stage === 'search' && entry.detail === '本次没有选择网页。') return '这次先不看';
  if (entry.status === 'failed' && entry.stage === 'query') return '选题失败';
  if (entry.status === 'failed' && entry.stage === 'search') return entry.failureReason?.startsWith('page_choice') ? '选页失败' : '搜索失败';
  if (entry.status === 'failed' && entry.stage === 'fetch') return '正文读取失败';
  switch (entry.status) {
    case 'completed': return '完成';
    case 'skipped': return '跳过';
    case 'blocked': return '被挡住';
    case 'failed': return '失败';
    case 'searching': return '搜索中';
    default: return '状态未知';
  }
}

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
