// Candidate commit guards, deduplication, merge and merge recovery.
import * as SQLite from 'expo-sqlite';
import { canCommitBackupRestoreDataEpoch } from '../../backup/backupRestoreCoordinator';
import { memoryCandidateEditableHash, type MemoryCandidateReview } from '../memoryCandidateReview';
import { type PostMemoryReadOptions } from '../../posts/baiyunPostMemorySource';
import { episodeSummaryDraftHash, isEpisodeSummaryReviewCurrent } from '../memoryEpisodeSummaryReview';
import { memoryDehydrationSource } from '../memoryCurrentMaterials';
import { isUnderstandingMemory, type UnderstandingBasis } from '../memoryUnderstanding';
import { type MemoryAtomicKind, type MemoryEventTime } from '../memoryAtomicity';
import { buildMemoryDeduplicationVersion, isAutomaticMemoryDeduplicationEligible, normalizeMemoryExactContent, type MemoryDeduplicationOutcome } from '../memoryDeduplication';
import { buildMemoryLifecycleOperationId, insertMemoryLifecycleEventWithDatabase, insertMemoryMergeRecoverySnapshotWithDatabase, loadActiveMemoryMergeRecoveryWithDatabase } from '../memoryLifecycle';
import { deleteMemoryProcessingJobsWithDatabase, enqueueMemoryMergeTargetJobsWithDatabase, enqueueMemoryUpdateJobsWithDatabase } from '../memoryProcessingQueue';
import { notifyMemoryProcessingWorkAvailable } from '../memoryProcessingSignals';
import { runMemoryDuplicateCleanupBusinessWrite } from '../memoryDuplicateCleanupState';
import { type TogetherWalkedMemoryBinding } from '../togetherWalkedMemory';
import { type MemoryConfirmationLevel, type MemorySourceRef } from '../memorySourceRefs';
import { type MemoryDomain, type MemoryType, type MemoryEntry, type MemoryDraft, type MemoryCreateOptions, type MemoryMergeUndoOutcome, type MemoryDeduplicationApplyOptions, type MemoryDeduplicationApplyResult, type MemoryRow, type SourceRefRow, type CommentRow } from './types';
import { normalizeMemoryConfirmationLevel, promoteMemoryConfirmationLevel, memoryFromRow, sourceRefFromRow, commentFromRow } from './shared';
import { getMemoryDatabase } from './database';
import { loadMemory } from './query';

export async function replaceUnderstandingSupports(database: SQLite.SQLiteDatabase, id: string, basis: UnderstandingBasis, now: number) {
  await database.runAsync("DELETE FROM memory_edges WHERE target_id = ? AND relation_type = 'supports'", id);
  for (const evidence of basis.evidence) {
    if (evidence.kind !== 'memory') continue;
    await database.runAsync(
      `INSERT INTO memory_edges (id, source_id, target_id, relation_type, confidence, reason, created_at) VALUES (?, ?, ?, 'supports', 1, '', ?)`,
      `understanding-${id}-${evidence.memoryId}`, evidence.memoryId, id, now);
  }
}

export async function assertCandidateDraftCurrent(database: SQLite.SQLiteDatabase, options: MemoryCreateOptions,
  postOptions: PostMemoryReadOptions = {}) {
  if (!options.ingestionExpectedCandidate) {
    if (options.readingReview) throw new Error('MEMORY_CANDIDATE_CHANGED');
    return;
  }
  if (!options.ingestionResolutions?.length) throw new Error('MEMORY_CANDIDATE_CHANGED');
  let readingBinding: MemoryCandidateReview['readingBinding'];
  const readingBindings: NonNullable<MemoryCandidateReview['readingBindings']> = [];
  const shiyingBindings: NonNullable<MemoryCandidateReview['shiyingBindings']> = [];
  const lifeSelfBindings: NonNullable<MemoryCandidateReview['lifeSelfBindings']> = [];
  for (const ref of options.ingestionResolutions) {
    const row = await database.getFirstAsync<{ candidate_json: string | null; status: string }>(
      'SELECT candidate_json, status FROM memory_ingestion_items WHERE batch_id = ? AND item_key = ?', ref.batchId, ref.itemKey);
    let candidate: MemoryCandidateReview | null = null;
    try { candidate = row?.candidate_json ? JSON.parse(row.candidate_json) : null; } catch { /* Invalid drafts cannot be committed. */ }
    if (row?.status !== 'pending' || candidate?.reviewId !== options.ingestionExpectedCandidate.reviewId
      || memoryCandidateEditableHash(candidate) !== options.ingestionExpectedCandidate.editableHash) throw new Error('MEMORY_CANDIDATE_CHANGED');
    if (options.confirmedEpisodeSummary && (!candidate || !isEpisodeSummaryReviewCurrent(candidate)
      || candidate.episodeSummary?.trim() !== options.confirmedEpisodeSummary.content.trim()
      || candidate.episodeSummaryReview?.draftHash !== options.confirmedEpisodeSummary.draftHash
      || candidate.episodeSummaryReview?.targetSource !== options.confirmedEpisodeSummary.targetSource)) {
      throw new Error('MEMORY_EPISODE_SUMMARY_STALE');
    }
    if (candidate.sourceRefs?.some(ref => ref.sessionId.startsWith('gift-source:'))
      && !(await (await import('../../gifts/giftMemorySource')).validateGiftCandidateSources(candidate, { database }))) throw new Error('MEMORY_SOURCE_CHANGED');
    if (!(await (await import('../../focus/focusMemorySource')).validateFocusCandidateSources(candidate))) throw new Error('MEMORY_SOURCE_CHANGED');
    if ((candidate.lifeSelfBindings?.length || candidate.sourceRefs?.some(ref => ref.sessionId.startsWith('life-self-v1:')))
      && !(await (await import('../lifeSelfMemoryIngestion')).validateLifeSelfCandidateSources(candidate))) throw new Error('MEMORY_SOURCE_CHANGED');
    lifeSelfBindings.push(...candidate.lifeSelfBindings ?? []);
    if ((candidate.shiyingBindings?.length || candidate.sourceRefs?.some(ref => ref.sessionId.startsWith('shiying-source-v1:')))
      && !(await (await import('../../shiying/shiyingMemorySource')).validateShiyingMemoryCandidate(candidate))) throw new Error('MEMORY_SOURCE_CHANGED');
    if (candidate.shiyingBindings?.length) {
      shiyingBindings.push(...candidate.shiyingBindings);
      if (!!(candidate.shiyingCorrection || candidate.readingCorrection || candidate.postCorrection) !== (options.writeIntent === 'correction')) throw new Error('MEMORY_CANDIDATE_CHANGED');
    }
    if ((candidate.readingBindings?.length || candidate.sourceRefs?.some(ref => ref.sessionId.startsWith('reading-auto-v1:')))
      && !(await (await import('../../reading/readingMemoryOrganizationSource')).validateReadingOrganizationCandidate(candidate))) throw new Error('MEMORY_SOURCE_CHANGED');
    if (candidate.readingBindings?.length) {
      readingBindings.push(...candidate.readingBindings);
      if (!!(candidate.readingCorrection || candidate.shiyingCorrection) !== (options.writeIntent === 'correction')) throw new Error('MEMORY_CANDIDATE_CHANGED');
      const expectedTarget = candidate.readingReview?.targetMemoryId ?? candidate.understandingReview?.targetMemoryId ?? candidate.continuationReview?.targetMemoryId;
      const module = await import('../../reading/readingMemoryOrganizationSource');
      for (const binding of candidate.readingBindings) {
        const targets = await module.readingOrganizationTargetIds(database, binding);
        if (targets.some(id => id !== expectedTarget)) throw new Error('MEMORY_EDIT_CONFLICT');
      }
    }
    if ((candidate.observationBindings?.length || candidate.sourceRefs?.some(ref => ref.sessionId.startsWith('observation-source:')))
      && !(await (await import('../memoryUnderstanding')).validateObservationCandidateSources(candidate))) throw new Error('MEMORY_SOURCE_CHANGED');
    for (const binding of candidate.letterBindings ?? []) {
      if (!(await (await import('../letterMemoryIngestion')).validateLetterBinding(binding))) throw new Error('MEMORY_SOURCE_CHANGED');
    }
    if ((candidate.origin === 'post' || candidate.postBindings?.length || candidate.sourceRefs?.some(ref => ref.sessionId.startsWith('post-source:')))
      && !(await (await import('../../posts/baiyunPostMemorySource')).validatePostCandidateSources(candidate, { ...postOptions, database }))) throw new Error('MEMORY_SOURCE_CHANGED');
    if (candidate.origin === 'voice_call' && !candidate.voiceBindings?.length) throw new Error('MEMORY_SOURCE_CHANGED');
    if (candidate.readingBinding && (!canCommitBackupRestoreDataEpoch(candidate.readingBinding.dataEpoch)
      || !(await (await import('../../reading/readingMemorySource')).validateReadingMemoryBinding(candidate.readingBinding)))) {
      throw new Error('MEMORY_SOURCE_CHANGED');
    }
    if (candidate.readingBinding) {
      readingBinding = candidate.readingBinding;
      if (JSON.stringify(candidate.readingReview) !== JSON.stringify(options.readingReview)
        || JSON.stringify(candidate.sourceRefs) !== JSON.stringify(options.sourceRefs)) throw new Error('MEMORY_CANDIDATE_CHANGED');
      const checked = await (await import('../memoryCandidatePersistence')).getMemoryCandidateReviewStatus(database, candidate, postOptions);
      if (checked.status !== 'current') throw new Error(checked.status === 'basis_changed' ? 'MEMORY_SOURCE_CHANGED' : 'MEMORY_EDIT_CONFLICT');
    } else if (options.readingReview) throw new Error('MEMORY_CANDIDATE_CHANGED');
    for (const binding of candidate.voiceBindings ?? []) {
      if (!(await (await import('../../voiceCall/voiceCallMemorySource')).validateVoiceCallMaterialBinding(binding, undefined,
        { waitForPendingWrites: false }))) throw new Error('MEMORY_SOURCE_CHANGED');
    }
  }
  return { manual: readingBinding, automatic: readingBindings, shiying: shiyingBindings, lifeSelf: lifeSelfBindings };
}

export async function assertReadingCandidateCommit(bindings: Awaited<ReturnType<typeof assertCandidateDraftCurrent>>, dataEpoch: number | null) {
  if (!bindings) return;
  for (const binding of bindings.lifeSelf) {
    if (!(await (await import('../../life/lifeSelfMemorySource')).validateLifeSelfBinding(binding))
      || !canCommitBackupRestoreDataEpoch(dataEpoch)) throw new Error('MEMORY_SOURCE_CHANGED');
  }
  for (const binding of bindings.shiying) {
    if (!(await (await import('../../shiying/shiyingMemorySource')).validateShiyingMemoryBinding(binding))
      || !canCommitBackupRestoreDataEpoch(dataEpoch)) throw new Error('MEMORY_SOURCE_CHANGED');
  }
  for (const binding of bindings.automatic) {
    if (!(await (await import('../../reading/readingMemoryOrganizationSource')).validateReadingOrganizationBinding(binding))
      || !canCommitBackupRestoreDataEpoch(dataEpoch)) throw new Error('MEMORY_SOURCE_CHANGED');
  }
  const binding = bindings.manual;
  if (!binding) return;
  // Reading and memory use separate stores. Check after the last SQLite write,
  // and keep the usual later source checks; this is not a cross-store transaction.
  const valid = await (await import('../../reading/readingMemorySource')).validateReadingMemoryBinding(binding);
  if (!valid || !canCommitBackupRestoreDataEpoch(binding.dataEpoch)
    || !canCommitBackupRestoreDataEpoch(dataEpoch)) throw new Error('MEMORY_SOURCE_CHANGED');
}

export async function assertTogetherWalkedCommit(binding: TogetherWalkedMemoryBinding | undefined) {
  if (!binding) return;
  if (!canCommitBackupRestoreDataEpoch(binding.dataEpoch)
    || !(await (await import('../togetherWalkedStore')).isTogetherWalkedMemoryBindingCurrent(binding))) {
    throw new Error('TOGETHER_WALKED_SOURCE_CHANGED');
  }
}

export async function assertEpisodeSummaryCommit(database: SQLite.SQLiteDatabase, draft: MemoryDraft,
  options: MemoryCreateOptions, target?: MemoryEntry) {
  const summary = options.confirmedEpisodeSummary;
  if (!summary) return;
  if (!options.ingestionExpectedCandidate || !summary.content.trim() || summary.content.trim().length > 120
    || episodeSummaryDraftHash(draft, summary.content, summary.targetSource) !== summary.draftHash) {
    throw new Error('MEMORY_EPISODE_SUMMARY_STALE');
  }
  const comments = target ? (await database.getAllAsync<CommentRow>('SELECT * FROM memory_comments WHERE memory_id = ?', target.id)).map(commentFromRow) : [];
  if ((target ? memoryDehydrationSource(target, comments) : undefined) !== summary.targetSource) {
    throw new Error('MEMORY_EPISODE_SUMMARY_STALE');
  }
}

export async function storeConfirmedEpisodeSummary(database: SQLite.SQLiteDatabase, id: string, options: MemoryCreateOptions, now: number) {
  const summary = options.confirmedEpisodeSummary;
  if (!summary) return;
  const row = await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id);
  if (!row) throw new Error('MEMORY_NOT_FOUND');
  const memory = memoryFromRow(row);
  const comments = (await database.getAllAsync<CommentRow>('SELECT * FROM memory_comments WHERE memory_id = ?', id)).map(commentFromRow);
  const source = memoryDehydrationSource(memory, comments);
  for (const comment of comments) {
    if (comment.kind === 'dehydration' && comment.source?.startsWith('memory-dehydration:v1:')
      && ['I', '白云小姐', '记忆系统'].includes(comment.author)) {
      await database.runAsync('DELETE FROM memory_comments WHERE memory_id = ? AND id = ?', id, comment.id);
    }
  }
  await database.runAsync('INSERT INTO memory_comments (id, memory_id, content, source_type, kind, author, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    `comment-${now}-${Math.random().toString(36).slice(2, 10)}`, id, summary.content.trim(), 'digest', 'dehydration', '白云小姐', source, now);
}

export async function assertCandidateCommitBoundary(database: SQLite.SQLiteDatabase, options: MemoryCreateOptions, dataEpoch: number | null) {
  if (!canCommitBackupRestoreDataEpoch(dataEpoch)) throw new Error('MEMORY_DATA_CHANGED');
  if (!options.ingestionExpectedCandidate) return;
  for (const ref of options.ingestionResolutions ?? []) {
    const row = await database.getFirstAsync<{ status: string; candidate_json: string | null }>(
      'SELECT status, candidate_json FROM memory_ingestion_items WHERE batch_id = ? AND item_key = ?', ref.batchId, ref.itemKey);
    let candidate: MemoryCandidateReview | null = null;
    try { candidate = row?.candidate_json ? JSON.parse(row.candidate_json) : null; } catch { /* Reject malformed staging. */ }
    if (row?.status !== 'pending' || candidate?.reviewId !== options.ingestionExpectedCandidate.reviewId
      || memoryCandidateEditableHash(candidate) !== options.ingestionExpectedCandidate.editableHash) throw new Error('MEMORY_CANDIDATE_CHANGED');
  }
}

type MemoryMergeTargetBefore = {
  atomicKind?: MemoryAtomicKind;
  confirmationLevel: MemoryConfirmationLevel;
  confidence?: number;
  content?: string;
  domain?: MemoryDomain;
  eventAt?: number;
  eventTime?: MemoryEventTime;
  importance: number;
  recallCues: string[];
  stability: number;
  tags: string[];
  title?: string;
};

function memorySourceRefRecoveryKey(ref: Pick<MemorySourceRef, 'messageId' | 'relation' | 'sessionId'>) {
  return `${ref.sessionId}\u0000${ref.messageId}\u0000${ref.relation}`;
}

function hashLifecycleVersion(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

async function buildMemoryMergeTargetVersionWithDatabase(
  database: SQLite.SQLiteDatabase,
  memory: MemoryEntry,
) {
  const refRows = await database.getAllAsync<SourceRefRow>(
    `SELECT * FROM memory_source_refs
     WHERE memory_id = ?
     ORDER BY session_id ASC, message_id ASC, relation ASC`,
    memory.id,
  );
  const refs = refRows.map(sourceRefFromRow).map(memorySourceRefRecoveryKey);
  return hashLifecycleVersion(JSON.stringify({
    atomicKind: memory.atomicKind,
    confirmationLevel: memory.confirmationLevel,
    confidence: memory.confidence ?? null,
    content: memory.content,
    domain: memory.domain,
    eventAt: memory.eventAt ?? null,
    eventTime: memory.eventTime ?? null,
    importance: memory.importance,
    recallCues: memory.recallCues,
    refs,
    stability: memory.stability,
    tags: memory.tags,
    title: memory.title,
  }));
}

function parseMergeTargetBefore(value: string | undefined): MemoryMergeTargetBefore | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as MemoryMergeTargetBefore;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function parseIntroducedSourceRefKeys(value: string) {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export async function applyMemoryDeduplication(
  targetId: string,
  sourceId: string,
  options: MemoryDeduplicationApplyOptions,
): Promise<MemoryDeduplicationApplyResult> {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const keptSeparate = (): MemoryDeduplicationApplyResult => ({
    outcome: 'kept_separate',
    sourceId,
    targetId,
  });
  if (targetId === sourceId) return keptSeparate();
  const database = await getMemoryDatabase();
  const actorLevel = normalizeMemoryConfirmationLevel(options.actorLevel);
  const mergedContent = actorLevel === 'automatic' && options.mode === 'merge'
    && typeof options.mergedContent === 'string' ? options.mergedContent.trim() : '';
  const { getPostDerivedStatus, preloadPostDerivedReadOptions } = await import('../../posts/baiyunPostMemoryBasis');
  const postOptions = actorLevel === 'automatic'
    ? await preloadPostDerivedReadOptions(database, [{ kind: 'memory', id: targetId }, { kind: 'memory', id: sourceId }]) : {};
  let result = keptSeparate();
  await database.withExclusiveTransactionAsync(async (database) => {
    const targetRow = await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', targetId);
    const sourceRow = await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', sourceId);
    if (!targetRow || !sourceRow) return;
    const target = memoryFromRow(targetRow);
    const source = memoryFromRow(sourceRow);
    if (isUnderstandingMemory(source) || isUnderstandingMemory(target)) return;
    if (actorLevel === 'automatic' && ((await getPostDerivedStatus(database, 'memory', targetId, undefined, postOptions)).status !== 'current'
      || (await getPostDerivedStatus(database, 'memory', sourceId, undefined, postOptions)).status !== 'current')) return;
    const archivedOutcome: MemoryDeduplicationOutcome = options.mode === 'update'
      ? 'updated_archived'
      : 'merged_archived';
    if (source.type === 'archived') {
      const existingEdge = await database.getFirstAsync<{ id: string }>(
        `SELECT id FROM memory_edges
         WHERE source_id = ? AND target_id = ? AND relation_type = 'supersedes'
         LIMIT 1`,
        targetId,
        sourceId,
      );
      if (existingEdge) result = { outcome: archivedOutcome, sourceId, targetId };
      return;
    }
    if (
      target.type === 'archived'
      || (options.expectedTargetVersion
        && buildMemoryDeduplicationVersion(target) !== options.expectedTargetVersion)
      || (options.expectedSourceVersion
        && buildMemoryDeduplicationVersion(source) !== options.expectedSourceVersion)
    ) {
      result = { outcome: 'retry_latest', sourceId, targetId };
      return;
    }
    if (
      actorLevel === 'automatic'
      && (
        !isAutomaticMemoryDeduplicationEligible(source)
        || !isAutomaticMemoryDeduplicationEligible(target)
        // Differing event bodies can be archived only with their combined body saved below.
        || (options.mode === 'merge'
          && (['event', 'relationship_change'].includes(source.atomicKind)
            || ['event', 'relationship_change'].includes(target.atomicKind))
          && normalizeMemoryExactContent(source.content) !== normalizeMemoryExactContent(target.content)
          && !mergedContent)
      )
    ) return;

    const now = Date.now();
    const operationId = buildMemoryLifecycleOperationId(`memory-${options.mode}`, now);
    const tags = Array.from(new Set([...target.tags, ...source.tags]));
    const recallCues = Array.from(new Set([...target.recallCues, ...source.recallCues]));
    const targetConfirmation = promoteMemoryConfirmationLevel(target.confirmationLevel, actorLevel);
    const targetBefore: MemoryMergeTargetBefore = {
      confirmationLevel: target.confirmationLevel,
      confidence: target.confidence,
      importance: target.importance,
      recallCues: target.recallCues,
      stability: target.stability,
      tags: target.tags,
      ...(mergedContent ? { content: target.content } : {}),
      ...(options.mode === 'update' ? {
        atomicKind: target.atomicKind,
        content: target.content,
        domain: target.domain,
        eventAt: target.eventAt,
        eventTime: target.eventTime,
        title: target.title,
      } : {}),
    };
    const targetRefRowsBefore = await database.getAllAsync<SourceRefRow>(
      'SELECT * FROM memory_source_refs WHERE memory_id = ?',
      targetId,
    );
    const existingTargetRefKeys = new Set(
      targetRefRowsBefore.map(sourceRefFromRow).map(memorySourceRefRecoveryKey),
    );
    const sourceRefRows = await database.getAllAsync<SourceRefRow>(
      'SELECT * FROM memory_source_refs WHERE memory_id = ?',
      sourceId,
    );
    const introducedSourceRefs = sourceRefRows
      .map(sourceRefFromRow)
      .map((ref) => memorySourceRefRecoveryKey({ ...ref, relation: 'derived' }))
      .filter((key) => !existingTargetRefKeys.has(key));
    await database.runAsync(
      `UPDATE memories
       SET tags_json = ?, recall_cues_json = ?, importance = ?, stability = ?,
           confidence = ?, confirmation_level = ?, updated_at = ?
       WHERE id = ?`,
      JSON.stringify(tags),
      JSON.stringify(recallCues),
      Math.max(target.importance, source.importance),
      Math.max(target.stability, source.stability),
      Math.max(target.confidence ?? 0.5, source.confidence ?? 0.5),
      targetConfirmation,
      now,
      targetId,
    );
    if (options.mode === 'update') {
      await database.runAsync(
        `UPDATE memories
         SET title = ?, content = ?, domain = ?, atomic_kind = ?,
             event_at = ?, event_start_at = ?, event_end_at = ?,
             event_time_precision = ?, event_time_basis = ?,
             event_time_source_message_id = ?, event_time_expression = ?,
             updated_at = ?
         WHERE id = ?`,
        source.title,
        source.content,
        source.domain,
        source.atomicKind,
        source.eventTime?.startAt ?? source.eventAt ?? null,
        source.eventTime?.startAt ?? null,
        source.eventTime?.endAt ?? null,
        source.eventTime?.precision ?? 'unknown',
        source.eventTime?.basis ?? 'unknown',
        source.eventTime?.timeSourceMessageId ?? null,
        source.eventTime?.timeExpression ?? null,
        now,
        targetId,
      );
    } else if (mergedContent) {
      await database.runAsync(
        'UPDATE memories SET content = ?, updated_at = ? WHERE id = ?',
        mergedContent,
        now,
        targetId,
      );
    }

    const commentId = `comment-${operationId}`;
    const commentContent = options.mode === 'update'
      ? `更新前正文：${target.content}`
      : `${options.reason ? `${options.reason}\n` : ''}从「${source.title}」归档合并而来；原页保留在归档中。`;
    await database.runAsync(
      `INSERT OR IGNORE INTO memory_comments (
        id, memory_id, content, source_type, kind, author, source, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      commentId,
      targetId,
      commentContent,
      'manual',
      options.mode === 'update' ? 'update' : 'merge',
      '记忆系统',
      sourceId,
      now,
    );
    await database.runAsync(
      `INSERT OR IGNORE INTO memory_source_refs (
        memory_id, session_id, message_id, role, message_created_at, relation, excerpt, created_at
      )
      SELECT ?, session_id, message_id, role, message_created_at, 'derived', NULL, ?
      FROM memory_source_refs WHERE memory_id = ?`,
      targetId,
      now,
      sourceId,
    );
    await database.runAsync(
      `UPDATE memories
       SET source_trace_mode = CASE
         WHEN EXISTS (SELECT 1 FROM memory_source_refs WHERE memory_id = ?) THEN 'exact'
         ELSE source_trace_mode
       END,
       source_start_at = COALESCE(
         (SELECT MIN(message_created_at) FROM memory_source_refs WHERE memory_id = ?),
         source_start_at
       ),
       source_end_at = COALESCE(
         (SELECT MAX(message_created_at) FROM memory_source_refs WHERE memory_id = ?),
         source_end_at
       )
       WHERE id = ?`,
      targetId,
      targetId,
      targetId,
      targetId,
    );
    await database.runAsync(
      `UPDATE memories
       SET type = 'archived', archived_at = ?, archive_reason = ?,
           resolved = 1, updated_at = ?
       WHERE id = ?`,
      now,
      '被另一条记忆替代',
      now,
      sourceId,
    );
    const edgeId = `edge-supersedes-${targetId}-${sourceId}`;
    await database.runAsync(
      `INSERT OR IGNORE INTO memory_edges (
        id, source_id, target_id, relation_type, confidence, reason, created_at
      ) VALUES (?, ?, ?, 'supersedes', ?, ?, ?)`,
      edgeId,
      targetId,
      sourceId,
      1,
      options.reason?.trim().slice(0, 120) || '记忆归档替代',
      now,
    );
    await database.runAsync("DELETE FROM memory_embeddings WHERE target_kind = 'memory' AND memory_id = ?", sourceId);
    await deleteMemoryProcessingJobsWithDatabase(database, sourceId);
    await enqueueMemoryMergeTargetJobsWithDatabase(database, targetId, now);
    const targetAfterRow = await database.getFirstAsync<MemoryRow>(
      'SELECT * FROM memories WHERE id = ?',
      targetId,
    );
    if (!targetAfterRow) {
      result = { outcome: 'retry_latest', sourceId, targetId };
      throw new Error('memory-merge-target-missing-after-update');
    }
    const targetVersionAfter = await buildMemoryMergeTargetVersionWithDatabase(
      database,
      memoryFromRow(targetAfterRow),
    );
    await insertMemoryMergeRecoverySnapshotWithDatabase(database, {
      operationId,
      sourceMemoryId: sourceId,
      targetMemoryId: targetId,
      mode: options.mode,
      targetBeforeJson: JSON.stringify(targetBefore),
      targetVersionAfter,
      introducedSourceRefsJson: JSON.stringify(introducedSourceRefs),
      sourcePreviousType: source.type,
      sourcePreviousResolved: source.resolved,
      legacy: false,
      createdAt: now,
    });
    await insertMemoryLifecycleEventWithDatabase(database, {
      actor: actorLevel === 'automatic' ? 'automatic' : 'manual',
      changedFields: ['archiveReason', 'archivedAt', 'resolved', 'type'],
      commentId,
      eventType: 'merged_into',
      memoryId: sourceId,
      operationId,
      relatedMemoryId: targetId,
      reasonCode: options.mode,
      previousType: source.type,
      nextType: 'archived',
      previousResolved: source.resolved,
      nextResolved: true,
      createdAt: now,
    });
    await insertMemoryLifecycleEventWithDatabase(database, {
      actor: actorLevel === 'automatic' ? 'automatic' : 'manual',
      changedFields: options.mode === 'update'
        ? ['atomicKind', 'confirmationLevel', 'content', 'domain', 'eventTime', 'importance', 'recallCues', 'stability', 'tags', 'title']
        : [...(mergedContent ? ['content'] : []), 'confirmationLevel', 'importance', 'recallCues', 'stability', 'tags'],
      commentId,
      eventType: 'absorbed_merge',
      memoryId: targetId,
      operationId,
      relatedMemoryId: sourceId,
      reasonCode: options.mode,
      previousType: target.type,
      nextType: target.type,
      previousResolved: target.resolved,
      nextResolved: target.resolved,
      createdAt: now,
    });
    result = { outcome: archivedOutcome, sourceId, targetId };
  });
  if (result.outcome === 'merged_archived' || result.outcome === 'updated_archived') {
    notifyMemoryProcessingWorkAvailable('memory_changed');
  }
  return result;
  });
}

export async function mergeMemoryInto(
  targetId: string,
  sourceId: string,
  options: { confirmationLevel?: MemoryConfirmationLevel; dataEpoch?: number | null; reason?: string } = {},
) {
  if (targetId === sourceId) return false;
  const target = await loadMemory(targetId);
  const source = await loadMemory(sourceId);
  if (!target || !source) return false;
  const result = await applyMemoryDeduplication(targetId, sourceId, {
    actorLevel: options.confirmationLevel,
    expectedSourceVersion: buildMemoryDeduplicationVersion(source),
    expectedTargetVersion: buildMemoryDeduplicationVersion(target),
    mode: 'merge',
    reason: options.reason,
  });
  return result.outcome === 'merged_archived';
}

export async function loadActiveMemoryMergeRecovery(sourceMemoryId: string) {
  const database = await getMemoryDatabase();
  return loadActiveMemoryMergeRecoveryWithDatabase(database, sourceMemoryId);
}

export async function undoMemoryMerge(sourceMemoryId: string): Promise<MemoryMergeUndoOutcome> {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  let outcome: MemoryMergeUndoOutcome = 'not_merge_archive';
  await database.withExclusiveTransactionAsync(async (database) => {
    const sourceRow = await database.getFirstAsync<MemoryRow>(
      'SELECT * FROM memories WHERE id = ?',
      sourceMemoryId,
    );
    if (!sourceRow) return;
    const source = memoryFromRow(sourceRow);
    const snapshot = await loadActiveMemoryMergeRecoveryWithDatabase(database, sourceMemoryId);
    if (!snapshot) {
      const undone = await database.getFirstAsync<{ id: string }>(
        `SELECT id FROM memory_lifecycle_events
         WHERE memory_id = ? AND event_type = 'merge_undone'
         ORDER BY created_at DESC LIMIT 1`,
        sourceMemoryId,
      );
      outcome = undone || source.type !== 'archived' ? 'already_undone' : 'not_merge_archive';
      return;
    }
    const supersedes = await database.getFirstAsync<{ id: string }>(
      `SELECT id FROM memory_edges
       WHERE source_id = ? AND target_id = ? AND relation_type = 'supersedes'
       LIMIT 1`,
      snapshot.targetMemoryId,
      sourceMemoryId,
    );
    if (!supersedes && source.type === 'archived') return;

    const targetRow = await database.getFirstAsync<MemoryRow>(
      'SELECT * FROM memories WHERE id = ?',
      snapshot.targetMemoryId,
    );
    const target = targetRow ? memoryFromRow(targetRow) : null;
    const targetBefore = parseMergeTargetBefore(snapshot.targetBeforeJson);
    const targetUnchanged = !!target
      && !snapshot.legacy
      && !!targetBefore
      && await buildMemoryMergeTargetVersionWithDatabase(database, target) === snapshot.targetVersionAfter;
    const now = Date.now();

    if (targetUnchanged && target && targetBefore) {
      await database.runAsync(
        `UPDATE memories
         SET tags_json = ?, recall_cues_json = ?, importance = ?, stability = ?,
             confidence = ?, confirmation_level = ?, updated_at = ?
         WHERE id = ?`,
        JSON.stringify(targetBefore.tags),
        JSON.stringify(targetBefore.recallCues),
        targetBefore.importance,
        targetBefore.stability,
        targetBefore.confidence ?? null,
        targetBefore.confirmationLevel,
        now,
        target.id,
      );
      if (snapshot.mode === 'update') {
        await database.runAsync(
          `UPDATE memories
           SET title = ?, content = ?, domain = ?, atomic_kind = ?, event_at = ?,
               event_start_at = ?, event_end_at = ?, event_time_precision = ?,
               event_time_basis = ?, event_time_source_message_id = ?,
               event_time_expression = ?, updated_at = ?
           WHERE id = ?`,
          targetBefore.title ?? target.title,
          targetBefore.content ?? target.content,
          targetBefore.domain ?? target.domain,
          targetBefore.atomicKind ?? target.atomicKind,
          targetBefore.eventTime?.startAt ?? targetBefore.eventAt ?? null,
          targetBefore.eventTime?.startAt ?? null,
          targetBefore.eventTime?.endAt ?? null,
          targetBefore.eventTime?.precision ?? 'unknown',
          targetBefore.eventTime?.basis ?? 'unknown',
          targetBefore.eventTime?.timeSourceMessageId ?? null,
          targetBefore.eventTime?.timeExpression ?? null,
          now,
          target.id,
        );
      } else if (typeof targetBefore.content === 'string') {
        await database.runAsync(
          'UPDATE memories SET content = ?, updated_at = ? WHERE id = ?',
          targetBefore.content,
          now,
          target.id,
        );
      }
      for (const key of parseIntroducedSourceRefKeys(snapshot.introducedSourceRefsJson)) {
        const [sessionId, messageId, relation] = key.split('\u0000');
        if (!sessionId || !messageId || relation !== 'derived') continue;
        await database.runAsync(
          `DELETE FROM memory_source_refs
           WHERE memory_id = ? AND session_id = ? AND message_id = ? AND relation = 'derived'`,
          target.id,
          sessionId,
          messageId,
        );
      }
      await database.runAsync('DELETE FROM memory_comments WHERE id = ?', `comment-${snapshot.operationId}`);
    }

    const restoredType: MemoryType = snapshot.sourcePreviousType === 'dynamic'
      || snapshot.sourcePreviousType === 'permanent'
      || snapshot.sourcePreviousType === 'feel'
      ? snapshot.sourcePreviousType
      : source.pinned || source.protected ? 'permanent' : 'dynamic';
    const restoredResolved = snapshot.sourcePreviousResolved ?? false;
    await database.runAsync(
      `UPDATE memories
       SET type = ?, resolved = ?, archived_at = NULL, archive_reason = NULL, updated_at = ?
       WHERE id = ?`,
      restoredType,
      restoredResolved ? 1 : 0,
      now,
      sourceMemoryId,
    );
    await database.runAsync(
      `DELETE FROM memory_edges
       WHERE source_id = ? AND target_id = ? AND relation_type = 'supersedes'`,
      snapshot.targetMemoryId,
      sourceMemoryId,
    );
    await insertMemoryLifecycleEventWithDatabase(database, {
      actor: 'manual',
      changedFields: ['archiveReason', 'archivedAt', 'resolved', 'type'],
      eventType: 'merge_undone',
      memoryId: sourceMemoryId,
      operationId: snapshot.operationId,
      relatedMemoryId: snapshot.targetMemoryId,
      reasonCode: targetUnchanged ? 'restored_both' : target ? 'preserved_changed_target' : 'target_missing',
      previousType: source.type,
      nextType: restoredType,
      previousResolved: source.resolved,
      nextResolved: restoredResolved,
      createdAt: now,
    });
    if (target) {
      await insertMemoryLifecycleEventWithDatabase(database, {
        actor: 'manual',
        changedFields: targetUnchanged ? ['mergeRecovery'] : [],
        eventType: 'merge_undone',
        memoryId: target.id,
        operationId: snapshot.operationId,
        relatedMemoryId: sourceMemoryId,
        reasonCode: targetUnchanged ? 'restored_both' : 'preserved_changed_target',
        previousType: target.type,
        nextType: target.type,
        previousResolved: target.resolved,
        nextResolved: target.resolved,
        createdAt: now,
      });
      await enqueueMemoryUpdateJobsWithDatabase(database, target.id, now);
    }
    await enqueueMemoryUpdateJobsWithDatabase(database, sourceMemoryId, now);
    outcome = targetUnchanged
      ? 'restored_both'
      : target ? 'restored_source_preserved_target' : 'restored_source_target_missing';
  });
  if (outcome.startsWith('restored_')) notifyMemoryProcessingWorkAvailable('memory_changed');
  return outcome;
  });
}

