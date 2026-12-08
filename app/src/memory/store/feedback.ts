// Recall feedback: record, load and derive quality adjustments.
import { withMemoryDatabaseReadContext, type MemoryDatabaseReadContext } from '../memoryDatabaseWrites';
import { recallQuerySimilarity, type MemoryRecallSource } from '../memoryRecallScoring';
import { runMemoryDuplicateCleanupBusinessWrite } from '../memoryDuplicateCleanupState';
import { type MemoryRecallReason, type MemoryRecallFeedbackKind, type MemoryRecallFeedback, type MemoryRecallQualityAdjustments, type RecallFeedbackRow } from './types';
import { normalizeRecallFeedbackKind, recallFeedbackFromRow } from './shared';
import { getMemoryDatabase } from './database';

export async function createMemoryRecallFeedback(feedback: {
  kind?: MemoryRecallFeedbackKind;
  memoryId: string;
  query: string;
  reason: MemoryRecallReason;
  score?: number;
  sources?: MemoryRecallSource[];
}) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  const now = Date.now();
  const id = `recall-feedback-${now}-${Math.random().toString(36).slice(2, 10)}`;
  await database.runAsync(
    `INSERT INTO memory_recall_feedback (id, memory_id, query, kind, reason, sources_json, score, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    feedback.memoryId,
    feedback.query.trim(),
    feedback.kind ?? 'irrelevant',
    feedback.reason,
    JSON.stringify(feedback.sources ?? []),
    typeof feedback.score === 'number' ? feedback.score : null,
    now,
  );
  return {
    id,
    memoryId: feedback.memoryId,
    query: feedback.query.trim(),
    kind: feedback.kind ?? 'irrelevant',
    reason: feedback.reason,
    sources: feedback.sources ?? [],
    score: feedback.score,
    createdAt: now,
  } satisfies MemoryRecallFeedback;
  });
}

export async function loadRecentRecallFeedback(options: { kinds?: MemoryRecallFeedbackKind[]; limit?: number; memoryId?: string; since?: number } = {},
  readContext?: MemoryDatabaseReadContext) {
  const database = withMemoryDatabaseReadContext(await getMemoryDatabase(), readContext);
  const limit = Math.max(1, Math.min(500, Math.round(options.limit ?? 200)));
  const since = options.since ?? Date.now() - 120 * 86400000;
  const kinds = options.kinds?.length ? options.kinds.map(normalizeRecallFeedbackKind) : undefined;
  const clauses = ['created_at >= ?'];
  const params: Array<number | string> = [since];
  if (options.memoryId) {
    clauses.push('memory_id = ?');
    params.push(options.memoryId);
  }
  if (kinds?.length) {
    clauses.push(`kind IN (${kinds.map(() => '?').join(', ')})`);
    params.push(...kinds);
  }
  const rows = await database.getAllAsync<RecallFeedbackRow>(
    `SELECT * FROM memory_recall_feedback
     WHERE ${clauses.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT ?`,
    ...params,
    limit,
  );
  return rows.map(recallFeedbackFromRow);
}

export async function getRecallFeedbackPenaltyMap(query: string, options: { now?: number } = {}) {
  return (await getRecallQualityAdjustmentMap(query, options)).penalties;
}

export async function getRecallQualityAdjustmentMap(query: string, options: { now?: number } = {},
  readContext?: MemoryDatabaseReadContext): Promise<MemoryRecallQualityAdjustments> {
  const now = options.now ?? Date.now();
  const feedback = await loadRecentRecallFeedback({ limit: 320, since: now - 120 * 86400000 }, readContext);
  const boosts = new Map<string, number>();
  const penalties = new Map<string, number>();
  const tags = new Map<string, string[]>();
  const addTag = (memoryId: string, tag: string) => {
    const current = tags.get(memoryId) ?? [];
    if (!current.includes(tag)) tags.set(memoryId, [...current, tag]);
  };
  feedback.forEach((item) => {
    const similarity = recallQuerySimilarity(query, item.query);
    if (similarity < 0.35) return;
    const ageDays = Math.max(0, (now - item.createdAt) / 86400000);
    const decay = Math.exp(-ageDays / 45);
    if (item.kind === 'confirmed') {
      const boost = Math.min(0.08, similarity * decay * 0.045);
      boosts.set(item.memoryId, Math.min(0.12, (boosts.get(item.memoryId) ?? 0) + boost));
      addTag(item.memoryId, 'quality_confirmed');
      return;
    }

    const multiplier = item.kind === 'corrected' ? 1.7 : item.kind === 'outdated' ? 1.45 : 1;
    const cap = item.kind === 'irrelevant' ? 0.25 : 0.34;
    const penalty = Math.min(cap, similarity * decay * 0.18 * multiplier);
    penalties.set(item.memoryId, Math.min(0.55, (penalties.get(item.memoryId) ?? 0) + penalty));
    addTag(
      item.memoryId,
      item.kind === 'corrected' ? 'quality_corrected' : item.kind === 'outdated' ? 'quality_outdated' : 'quality_irrelevant',
    );
  });
  return { boosts, penalties, tags };
}
