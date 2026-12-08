// Memory edges, graph links and timeline thread overrides.
import * as SQLite from 'expo-sqlite';
import { withMemoryDatabaseReadContext, type MemoryDatabaseReadContext } from '../memoryDatabaseWrites';
import { canCommitBackupRestoreDataEpoch, captureBackupRestoreDataEpoch } from '../../backup/backupRestoreCoordinator';
import { weeklyTargetHash } from '../memoryWeeklyBasis';
import { isUnderstandingMemory } from '../memoryUnderstanding';
import { type MemoryEdgeDiagnostic, type MemoryGraphLink } from '../memoryGraphMaintenance';
import { isBaiyunPostMemory } from '../../posts/baiyunPostContract';
import { runMemoryDuplicateCleanupBusinessWrite } from '../memoryDuplicateCleanupState';
import { type MemoryRelationType, type MemoryEntry, type MemoryEdge, type TimelineThreadOverride, type TimelineMemberOverride, type MemoryRow, type EdgeRow } from './types';
import { normalizeRelationType, isTimelineEligibleMemory, clampNumber, memoryFromRow, edgeFromRow } from './shared';
import { getMemoryDatabase } from './database';
import { filterCurrentMemories, isCurrentMemory, loadMemory } from './query';

export async function createMemoryEdge(edge: {
  sourceId: string;
  targetId: string;
  relationType?: MemoryRelationType;
  confidence?: number;
  reason?: string;
  expectedCurrentMaterials?: { sourceHash: string; targetHash: string; dataEpoch?: number };
}) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const sourceId = edge.sourceId.trim();
  const targetId = edge.targetId.trim();
  if (!sourceId || !targetId || sourceId === targetId) return null;
  const database = await getMemoryDatabase();
  const relationType = normalizeRelationType(edge.relationType);
  const confidence = clampNumber(edge.confidence, 0, 1, 0.5);
  const writeEdge = async (database: SQLite.SQLiteDatabase) => {
  const existing = await database.getFirstAsync<EdgeRow>(
    'SELECT * FROM memory_edges WHERE source_id = ? AND target_id = ? AND relation_type = ?',
    sourceId,
    targetId,
    relationType,
  );
  const now = Date.now();
  if (existing) {
    if (existing.confidence <= confidence) {
      await database.runAsync(
        'UPDATE memory_edges SET confidence = ?, reason = ?, created_at = ? WHERE id = ?',
        confidence,
        (edge.reason ?? '').slice(0, 240),
        now,
        existing.id,
      );
    }
    return edgeFromRow({ ...existing, confidence, reason: edge.reason ?? existing.reason, created_at: now });
  }

  const id = `edge-${now}-${Math.random().toString(36).slice(2, 10)}`;
  await database.runAsync(
    'INSERT INTO memory_edges (id, source_id, target_id, relation_type, confidence, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id,
    sourceId,
    targetId,
    relationType,
    confidence,
    (edge.reason ?? '').slice(0, 240),
    now,
  );
  return { id, sourceId, targetId, relationType, confidence, reason: edge.reason ?? '', createdAt: now };
  };
  const expected = edge.expectedCurrentMaterials;
  if (!expected) return writeEdge(database);
  const dataEpoch = expected.dataEpoch ?? captureBackupRestoreDataEpoch();
  let stored: Awaited<ReturnType<typeof writeEdge>> | null = null;
  await database.withExclusiveTransactionAsync(async transaction => {
    if (!canCommitBackupRestoreDataEpoch(dataEpoch)) throw new Error('memory-edge-material-changed');
    for (const [id, hash] of [[sourceId, expected.sourceHash], [targetId, expected.targetHash]]) {
      const row = await transaction.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id);
      const memory = row ? memoryFromRow(row) : null;
      if (!memory || weeklyTargetHash(memory) !== hash || !isTimelineEligibleMemory(memory)
        || isBaiyunPostMemory(memory) || !(await isCurrentMemory(memory, transaction))) throw new Error('memory-edge-material-changed');
    }
    stored = await writeEdge(transaction);
    if (!canCommitBackupRestoreDataEpoch(dataEpoch)) throw new Error('memory-edge-material-changed');
  });
  return stored;
  });
}

export async function reverseMemoryEdge(edgeId: string) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const id = edgeId.trim();
  if (!id) return null;
  const database = await getMemoryDatabase();
  const existing = await database.getFirstAsync<EdgeRow>('SELECT * FROM memory_edges WHERE id = ?', id);
  if (!existing) return null;
  await database.runAsync(
    'UPDATE memory_edges SET source_id = ?, target_id = ?, created_at = ? WHERE id = ?',
    existing.target_id,
    existing.source_id,
    Date.now(),
    id,
  );
  return edgeFromRow({
    ...existing,
    source_id: existing.target_id,
    target_id: existing.source_id,
    created_at: Date.now(),
  });
  });
}

export async function updateMemoryEdge(edgeId: string, updates: { relationType?: MemoryRelationType; reason?: string }) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const id = edgeId.trim();
  if (!id) return null;
  const database = await getMemoryDatabase();
  const existing = await database.getFirstAsync<EdgeRow>('SELECT * FROM memory_edges WHERE id = ?', id);
  if (!existing) return null;
  const relationType = updates.relationType ? normalizeRelationType(updates.relationType) : normalizeRelationType(existing.relation_type);
  const reason = typeof updates.reason === 'string' ? updates.reason.slice(0, 240) : existing.reason;
  const now = Date.now();
  await database.runAsync(
    'UPDATE memory_edges SET relation_type = ?, reason = ?, created_at = ? WHERE id = ?',
    relationType,
    reason,
    now,
    id,
  );
  return edgeFromRow({ ...existing, relation_type: relationType, reason, created_at: now });
  });
}

export async function deleteMemoryEdge(edgeId: string) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
    const id = edgeId.trim();
    if (!id) return;
    const database = await getMemoryDatabase();
    await database.runAsync('DELETE FROM memory_edges WHERE id = ?', id);
  });
}

export async function loadAllMemoryEdges(minConfidence = 0.55) {
  const database = await getMemoryDatabase();
  const rows = await database.getAllAsync<EdgeRow>('SELECT * FROM memory_edges WHERE confidence >= ? ORDER BY created_at ASC', minConfidence);
  return rows.map(edgeFromRow);
}

export async function loadTimelineOverrides() {
  const database = await getMemoryDatabase();
  const [threadRows, memberRows] = await Promise.all([
    database.getAllAsync<{
      id: string;
      title: string | null;
      hidden: number;
      manual: number;
      created_at: number;
      updated_at: number;
    }>('SELECT * FROM memory_timeline_threads ORDER BY created_at ASC'),
    database.getAllAsync<{
      thread_id: string;
      memory_id: string;
      included: number;
      position: number;
    }>('SELECT * FROM memory_timeline_members ORDER BY position ASC, created_at ASC'),
  ]);
  return {
    threads: threadRows.map((row): TimelineThreadOverride => ({
      id: row.id,
      title: row.title ?? undefined,
      hidden: row.hidden === 1,
      manual: row.manual === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    members: memberRows.map((row): TimelineMemberOverride => ({
      threadId: row.thread_id,
      memoryId: row.memory_id,
      included: row.included === 1,
      position: row.position,
    })),
  };
}

export async function createManualTimeline(title: string, memoryIds: string[]) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  const now = Date.now();
  const id = `timeline-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const uniqueIds = Array.from(new Set(memoryIds.filter(Boolean)));
  await database.withExclusiveTransactionAsync(async (database) => {
    await database.runAsync(
      'INSERT INTO memory_timeline_threads (id, title, hidden, manual, created_at, updated_at) VALUES (?, ?, 0, 1, ?, ?)',
      id,
      title.trim() || '未命名事件',
      now,
      now,
    );
    for (let index = 0; index < uniqueIds.length; index += 1) {
      await database.runAsync(
        'INSERT INTO memory_timeline_members (thread_id, memory_id, included, position, created_at) VALUES (?, ?, 1, ?, ?)',
        id,
        uniqueIds[index],
        index,
        now,
      );
    }
  });
  return id;
  });
}

export async function updateTimelineTitle(threadId: string, title: string, manual = false) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  const now = Date.now();
  await database.runAsync(
    `INSERT INTO memory_timeline_threads (id, title, hidden, manual, created_at, updated_at)
     VALUES (?, ?, 0, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, hidden = 0, updated_at = excluded.updated_at`,
    threadId,
    title.trim() || null,
    manual ? 1 : 0,
    now,
    now,
  );
  });
}

export async function setTimelineHidden(threadId: string, hidden: boolean, manual = false) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  const now = Date.now();
  await database.runAsync(
    `INSERT INTO memory_timeline_threads (id, hidden, manual, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET hidden = excluded.hidden, updated_at = excluded.updated_at`,
    threadId,
    hidden ? 1 : 0,
    manual ? 1 : 0,
    now,
    now,
  );
  });
}

export async function setTimelineMemoryIncluded(
  threadId: string,
  memoryId: string,
  included: boolean,
  position = Date.now(),
) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  await database.runAsync(
    `INSERT INTO memory_timeline_members (thread_id, memory_id, included, position, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(thread_id, memory_id) DO UPDATE SET included = excluded.included, position = excluded.position`,
    threadId,
    memoryId,
    included ? 1 : 0,
    position,
    Date.now(),
  );
  });
}

export async function loadRelatedMemoryEdges(memoryIds: string[], minConfidence = 0.55, limitPerSource = 1,
  readContext?: MemoryDatabaseReadContext) {
  const ids = Array.from(new Set(memoryIds.filter(Boolean)));
  if (!ids.length) return [];
  const database = withMemoryDatabaseReadContext(await getMemoryDatabase(), readContext);
  const rows = await database.getAllAsync<EdgeRow>('SELECT * FROM memory_edges WHERE confidence >= ? ORDER BY confidence DESC', minConfidence);
  const grouped = new Map<string, MemoryEdge[]>();
  for (const row of rows.map(edgeFromRow)) {
    if (ids.includes(row.sourceId)) {
      grouped.set(row.sourceId, [...(grouped.get(row.sourceId) ?? []), row]);
    } else if (ids.includes(row.targetId)) {
      grouped.set(row.targetId, [
        ...(grouped.get(row.targetId) ?? []),
        { ...row, sourceId: row.targetId, targetId: row.sourceId },
      ]);
    }
  }
  return Array.from(grouped.values())
    .flatMap((edges) => edges.sort((left, right) => right.confidence - left.confidence).slice(0, Math.max(1, limitPerSource)))
    .sort((left, right) => right.confidence - left.confidence);
}

export async function loadMemoryGraphLinks(memoryId: string, options: { limit?: number; minConfidence?: number; currentOnly?: boolean } = {}): Promise<MemoryGraphLink[]> {
  const { diagnoseMemoryEdge } = await import('../memoryGraphMaintenance');
  const limit = Math.max(1, Math.min(20, Math.round(options.limit ?? 5)));
  const edges = (await loadAllMemoryEdges(options.minConfidence ?? 0))
    .filter((edge) => edge.sourceId === memoryId || edge.targetId === memoryId)
    .sort((left, right) => right.confidence - left.confidence || right.createdAt - left.createdAt);
  const links = await Promise.all(edges.map(async (edge): Promise<MemoryGraphLink | null> => {
    const direction = edge.sourceId === memoryId ? 'outgoing' as const : 'incoming' as const;
    const [sourceMemory, targetMemory] = await Promise.all([loadMemory(edge.sourceId), loadMemory(edge.targetId)]);
    const otherMemory = direction === 'outgoing' ? targetMemory : sourceMemory;
    if (!otherMemory) return null;
    if (options.currentOnly && (!(await isCurrentMemory(otherMemory))
      || (sourceMemory && !(await isCurrentMemory(sourceMemory)))
      || (targetMemory && !(await isCurrentMemory(targetMemory))))) return null;
    return {
      diagnostic: diagnoseMemoryEdge(edge, sourceMemory, targetMemory),
      direction,
      edge,
      memory: otherMemory,
    };
  }));
  return links.filter((link): link is MemoryGraphLink => !!link).slice(0, limit);
}

export async function loadRelatedMemories(memoryIds: string[], options: { minConfidence?: number; limitPerSource?: number } = {}) {
  const edges = await loadRelatedMemoryEdges(memoryIds, options.minConfidence, options.limitPerSource);
  const memories = await Promise.all(edges.map((edge) => loadMemory(edge.targetId)));
  return filterCurrentMemories(await getMemoryDatabase(), memories.filter((memory): memory is MemoryEntry => memory !== null && (isUnderstandingMemory(memory) || isTimelineEligibleMemory(memory))));
}

export async function loadRelatedMemoryMatches(memoryIds: string[], options: { minConfidence?: number; limitPerSource?: number } = {},
  readContext?: MemoryDatabaseReadContext) {
  const { diagnoseMemoryEdge, shouldUseEdgeForRelatedRecall } = await import('../memoryGraphMaintenance');
  const edges = await loadRelatedMemoryEdges(memoryIds, options.minConfidence, options.limitPerSource, readContext);
  const reader = readContext ? withMemoryDatabaseReadContext(await getMemoryDatabase(), readContext) : undefined;
  const matches = await Promise.all(edges.map(async (edge) => {
    const [sourceMemory, targetMemory] = await Promise.all([loadMemory(edge.sourceId, readContext), loadMemory(edge.targetId, readContext)]);
    const diagnostic = diagnoseMemoryEdge(edge, sourceMemory, targetMemory);
    if (!shouldUseEdgeForRelatedRecall(edge, diagnostic)) return null;
    return targetMemory && (isUnderstandingMemory(targetMemory) || isTimelineEligibleMemory(targetMemory)) && await isCurrentMemory(targetMemory, reader, { signal: readContext?.signal })
      && (!sourceMemory || await isCurrentMemory(sourceMemory, reader, { signal: readContext?.signal })) ? { diagnostic, edge, memory: targetMemory } : null;
  }));
  return matches.filter((match): match is { diagnostic: MemoryEdgeDiagnostic; edge: MemoryEdge; memory: MemoryEntry } => match !== null);
}
