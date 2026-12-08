// State transitions: archive, restore, surfacing, reliability and deletion.
import { normalizeMemoryChatSummaryCorrection } from '../../chat/chatSummaryCorrection';
import { canCommitBackupRestoreDataEpoch, captureBackupRestoreDataEpoch } from '../../backup/backupRestoreCoordinator';
import { buildMemoryLifecycleOperationId, insertMemoryLifecycleEventWithDatabase, type MemoryLifecycleActor } from '../memoryLifecycle';
import { deleteMemoryProcessingJobsWithDatabase, enqueueMemoryUpdateJobsWithDatabase } from '../memoryProcessingQueue';
import { notifyMemoryProcessingWorkAvailable } from '../memoryProcessingSignals';
import { runMemoryDuplicateCleanupBusinessWrite } from '../memoryDuplicateCleanupState';
import { type MemoryType, type MemoryEntry, type MemoryArchiveOutcome, type MemoryRestoreOutcome, type MemoryHardDeleteOutcome, type MemoryRow } from './types';
import { clampNumber, memoryFromRow } from './shared';
import { getMemoryDatabase } from './database';
import { loadMemory } from './query';
import { normalizeDraft, collectMemoryLifecycleChangedFields } from './mutation';

export async function updateMemoryState(
  id: string,
  patch: Partial<Pick<MemoryEntry, 'resolved' | 'digested' | 'pinned' | 'anchor' | 'anchorKind' | 'protected' | 'type' | 'tier' | 'archivedAt' | 'archiveReason' | 'surfaceMutedAt'>>,
) {
  const dataEpoch = captureBackupRestoreDataEpoch();
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  let saved: MemoryEntry | undefined;
  await database.withExclusiveTransactionAsync(async transaction => {
  if (!canCommitBackupRestoreDataEpoch(dataEpoch)) throw new Error('MEMORY_DATA_CHANGED');
  const row = await transaction.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id);
  if (!row) throw new Error('MEMORY_NOT_FOUND');
  const memory = memoryFromRow(row);
  const nextPinned = patch.pinned ?? memory.pinned;
  const nextProtected = patch.protected ?? memory.protected;
  const requestedType = patch.type ?? memory.type;
  const nextType = requestedType === 'archived'
    ? 'archived'
    : nextPinned || nextProtected ? 'permanent' : requestedType;
  const normalized = normalizeDraft({
    ...memory,
    ...patch,
    type: nextType,
  });
  const now = Date.now();
  await transaction.runAsync(`UPDATE memories SET resolved = ?, digested = ?, pinned = ?, anchor = ?, anchor_kind = ?, protected = ?,
    type = ?, tier = ?, archived_at = ?, archive_reason = ?, surface_muted_at = ?, importance = ?, updated_at = ? WHERE id = ?`,
    normalized.resolved ? 1 : 0, normalized.digested ? 1 : 0, normalized.pinned ? 1 : 0, normalized.anchor ? 1 : 0,
    normalized.anchorKind ?? null, normalized.protected ? 1 : 0, normalized.type, normalized.tier,
    normalized.archivedAt ?? null, normalized.archiveReason ?? null, normalized.surfaceMutedAt ?? null, normalized.importance, now, id);
  const changedFields = collectMemoryLifecycleChangedFields(memory, normalized, { confirmationLevel: memory.confirmationLevel, replacingRefs: false });
  if (changedFields.length) await insertMemoryLifecycleEventWithDatabase(transaction, {
    actor: 'manual', eventType: 'state_changed', changedFields, memoryId: id,
    operationId: buildMemoryLifecycleOperationId('memory-state', now), previousType: memory.type, nextType: normalized.type,
    previousResolved: memory.resolved, nextResolved: normalized.resolved, createdAt: now,
  });
  await enqueueMemoryUpdateJobsWithDatabase(transaction, id, now);
  saved = memoryFromRow((await transaction.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id))!);
  });
  notifyMemoryProcessingWorkAvailable('memory_changed');
  return saved!;
  });
}

export async function archiveMemory(
  id: string,
  reason?: string,
  actor: MemoryLifecycleActor = 'manual',
): Promise<MemoryArchiveOutcome> {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  const now = Date.now();
  const operationId = buildMemoryLifecycleOperationId('memory-archive', now);
  let outcome: MemoryArchiveOutcome = 'not_found';
  await database.withExclusiveTransactionAsync(async (database) => {
    const row = await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id);
    if (!row) return;
    const memory = memoryFromRow(row);
    if (memory.type === 'archived') {
      outcome = 'already_archived';
      return;
    }
    await database.runAsync(
      `UPDATE memories
       SET type = 'archived', archived_at = ?, archive_reason = ?, resolved = 1, updated_at = ?
       WHERE id = ?`,
      now,
      reason?.trim() || null,
      now,
      id,
    );
    await insertMemoryLifecycleEventWithDatabase(database, {
      actor,
      changedFields: ['archiveReason', 'archivedAt', 'resolved', 'type'],
      eventType: 'archived',
      memoryId: id,
      operationId,
      previousType: memory.type,
      nextType: 'archived',
      previousResolved: memory.resolved,
      nextResolved: true,
      reasonCode: reason?.trim() ? 'explicit_archive' : 'manual_archive',
      createdAt: now,
    });
    await deleteMemoryProcessingJobsWithDatabase(database, id);
    await database.runAsync("DELETE FROM memory_embeddings WHERE target_kind = 'memory' AND memory_id = ?", id);
    outcome = 'archived';
  });
  return outcome;
  });
}

export async function restoreMemory(id: string): Promise<MemoryRestoreOutcome> {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  const now = Date.now();
  const operationId = buildMemoryLifecycleOperationId('memory-restore', now);
  let outcome: MemoryRestoreOutcome = 'not_found';
  await database.withExclusiveTransactionAsync(async (database) => {
    const row = await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id);
    if (!row) return;
    const memory = memoryFromRow(row);
    if (memory.type !== 'archived') {
      outcome = 'already_active';
      return;
    }
    const archiveEvent = await database.getFirstAsync<{
      previous_resolved: number | null;
      previous_type: string | null;
    }>(
      `SELECT previous_type, previous_resolved
       FROM memory_lifecycle_events
       WHERE memory_id = ? AND event_type = 'archived'
       ORDER BY created_at DESC, id DESC LIMIT 1`,
      id,
    );
    const hasRecordedType = archiveEvent?.previous_type === 'dynamic'
      || archiveEvent?.previous_type === 'permanent'
      || archiveEvent?.previous_type === 'feel';
    const restoredType: MemoryType = hasRecordedType
      ? archiveEvent!.previous_type as MemoryType
      : memory.pinned || memory.protected ? 'permanent' : 'dynamic';
    const restoredResolved = archiveEvent?.previous_resolved === null
      || archiveEvent?.previous_resolved === undefined
      ? false
      : archiveEvent.previous_resolved === 1;
    await database.runAsync(
      `UPDATE memories
       SET type = ?, resolved = ?, archived_at = NULL, archive_reason = NULL, updated_at = ?
       WHERE id = ?`,
      restoredType,
      restoredResolved ? 1 : 0,
      now,
      id,
    );
    await insertMemoryLifecycleEventWithDatabase(database, {
      actor: 'manual',
      changedFields: ['archiveReason', 'archivedAt', 'resolved', 'type'],
      eventType: 'restored',
      memoryId: id,
      operationId,
      previousType: 'archived',
      nextType: restoredType,
      previousResolved: memory.resolved,
      nextResolved: restoredResolved,
      reasonCode: hasRecordedType ? 'recorded_archive_state' : 'legacy_type_fallback',
      createdAt: now,
    });
    await enqueueMemoryUpdateJobsWithDatabase(database, id, now);
    outcome = 'restored';
  });
  if ((outcome as MemoryRestoreOutcome) === 'restored') {
    notifyMemoryProcessingWorkAvailable('memory_changed');
  }
  return outcome;
  });
}

export async function updateMemorySurfacingState(
  id: string,
  patch: Partial<Pick<MemoryEntry, 'lastSurfacedAt' | 'surfaceSuppressedUntil'>>,
) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  const now = Date.now();
  await database.withExclusiveTransactionAsync(async transaction => {
    const fields: string[] = [];
    const values: Array<number | null> = [];
    if (patch.lastSurfacedAt !== undefined) {
      fields.push('last_surfaced_at = MAX(COALESCE(last_surfaced_at, 0), ?)');
      values.push(patch.lastSurfacedAt);
    }
    if (patch.surfaceSuppressedUntil !== undefined) {
      fields.push('surface_suppressed_until = ?');
      values.push(patch.surfaceSuppressedUntil);
    }
    if (!fields.length) return;
    await transaction.runAsync(`UPDATE memories SET ${fields.join(', ')}, updated_at = MAX(updated_at, ?) WHERE id = ?`, ...values, now, id);
  });
  });
}

export async function updateMemoryReliabilityState(
  id: string,
  patch: Partial<Pick<MemoryEntry, 'confidence' | 'stability'>>,
) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const memory = await loadMemory(id);
  if (!memory) return;
  const database = await getMemoryDatabase();
  await database.runAsync(
    `UPDATE memories
     SET stability = ?,
         confidence = ?,
         updated_at = ?
     WHERE id = ?`,
    patch.stability === undefined ? memory.stability : clampNumber(patch.stability, 0, 1, memory.stability),
    patch.confidence === undefined ? memory.confidence ?? null : clampNumber(patch.confidence, 0, 1, memory.confidence ?? 0.5),
    Date.now(),
    id,
  );
  });
}

export async function hardDeleteMemory(id: string): Promise<MemoryHardDeleteOutcome> {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const dataEpoch = captureBackupRestoreDataEpoch();
  const database = await getMemoryDatabase();
  const memory = await loadMemory(id);
  if (!memory) return 'not_found';
  if (memory.type !== 'archived') return 'active_memory';
  if (memory.chatSummaryCorrection) {
    await (await import('../../chat/chatSummaryCorrectionStore')).pauseChatSummaryForDeletedCorrection(id, memory.chatSummaryCorrection);
  }
  await database.withExclusiveTransactionAsync(async (database) => {
    if (!canCommitBackupRestoreDataEpoch(dataEpoch)) throw new Error('MEMORY_DATA_CHANGED');
    const current = await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id);
    const currentCorrection = current?.chat_summary_correction_json
      ? normalizeMemoryChatSummaryCorrection(JSON.parse(current.chat_summary_correction_json)) : undefined;
    if (JSON.stringify(currentCorrection ?? null) !== JSON.stringify(memory.chatSummaryCorrection ?? null)) {
      throw new Error('MEMORY_EDIT_CONFLICT');
    }
    await database.runAsync(
      `UPDATE memory_current_states
       SET source_type = 'manual', source_memory_id = NULL, source_title = NULL
       WHERE source_memory_id = ?`,
      id,
    );
    await database.runAsync('UPDATE memory_ingestion_items SET memory_id = NULL WHERE memory_id = ?', id);
    await database.runAsync('DELETE FROM memory_timeline_members WHERE memory_id = ?', id);
    await database.runAsync('DELETE FROM memory_recall_feedback WHERE memory_id = ?', id);
    await database.runAsync('DELETE FROM memory_comments WHERE source = ?', id);
    await database.runAsync('DELETE FROM memory_comments WHERE memory_id = ?', id);
    await database.runAsync('DELETE FROM memory_edges WHERE source_id = ? OR target_id = ?', id, id);
    await database.runAsync("DELETE FROM memory_embeddings WHERE target_kind = 'memory' AND memory_id = ?", id);
    await database.runAsync('DELETE FROM memory_source_refs WHERE memory_id = ?', id);
    await database.runAsync('DELETE FROM memory_lifecycle_events WHERE memory_id = ? OR related_memory_id = ?', id, id);
    await database.runAsync(
      'DELETE FROM memory_merge_recovery_snapshots WHERE source_memory_id = ? OR target_memory_id = ?',
      id,
      id,
    );
    await database.runAsync(
      `DELETE FROM continuity_event_links
       WHERE relation = 'memory' AND target_kind = 'memory' AND target_id = ?`,
      id,
    );
    await deleteMemoryProcessingJobsWithDatabase(database, id);
    await database.runAsync('DELETE FROM memories WHERE id = ?', id);
  });
  return 'deleted';
  });
}

/** @deprecated UI callers must archive first, then use hardDeleteMemory from the archive detail. */
export const deleteMemory = hardDeleteMemory;

export async function deleteGeneratedMemoriesForSourceRange(startAt: number, endAt: number) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  const rows = await database.getAllAsync<{ id: string }>(
    `SELECT id FROM memories
      WHERE pinned = 0
        AND protected = 0
        AND confirmation_level = 'automatic'
        AND source_type IN ('message', 'digest', 'automatic')
        AND source_start_at IS NOT NULL
        AND source_end_at IS NOT NULL
        AND source_start_at <= ?
        AND source_end_at >= ?`,
    endAt,
    startAt,
  );
  const ids = rows.map((row) => row.id);
  if (!ids.length) return 0;
  await database.withExclusiveTransactionAsync(async (database) => {
    for (let index = 0; index < ids.length; index += 80) {
      const chunk = ids.slice(index, index + 80);
      const placeholders = chunk.map(() => '?').join(',');
      await database.runAsync(
        `UPDATE memory_current_states
         SET source_type = 'manual', source_memory_id = NULL, source_title = NULL
         WHERE source_memory_id IN (${placeholders})`,
        ...chunk,
      );
      await database.runAsync(
        `UPDATE memory_ingestion_items SET memory_id = NULL WHERE memory_id IN (${placeholders})`,
        ...chunk,
      );
      await database.runAsync(`DELETE FROM memory_timeline_members WHERE memory_id IN (${placeholders})`, ...chunk);
      await database.runAsync(`DELETE FROM memory_recall_feedback WHERE memory_id IN (${placeholders})`, ...chunk);
      await database.runAsync(`DELETE FROM memory_comments WHERE source IN (${placeholders})`, ...chunk);
      await database.runAsync(`DELETE FROM memory_comments WHERE memory_id IN (${placeholders})`, ...chunk);
      await database.runAsync(
        `DELETE FROM memory_edges WHERE source_id IN (${placeholders}) OR target_id IN (${placeholders})`,
        ...chunk,
        ...chunk,
      );
      await database.runAsync(`DELETE FROM memory_embeddings WHERE target_kind = 'memory' AND memory_id IN (${placeholders})`, ...chunk);
      await database.runAsync(`DELETE FROM memory_source_refs WHERE memory_id IN (${placeholders})`, ...chunk);
      await database.runAsync(`DELETE FROM memory_processing_jobs WHERE target_kind = 'memory' AND memory_id IN (${placeholders})`, ...chunk);
      await database.runAsync(
        `DELETE FROM memory_lifecycle_events
         WHERE memory_id IN (${placeholders}) OR related_memory_id IN (${placeholders})`,
        ...chunk,
        ...chunk,
      );
      await database.runAsync(
        `DELETE FROM memory_merge_recovery_snapshots
         WHERE source_memory_id IN (${placeholders}) OR target_memory_id IN (${placeholders})`,
        ...chunk,
        ...chunk,
      );
      await database.runAsync(`DELETE FROM memories WHERE id IN (${placeholders})`, ...chunk);
    }
  });
  return ids.length;
  });
}

/** @deprecated Preparation is not usage. Settlement requires a saved model body. */
export async function touchMemory(_id: string, _options: { ripple?: boolean } = {}) {}
