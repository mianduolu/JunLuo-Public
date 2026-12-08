// Write paths: create, update and source ref binding.
import * as SQLite from 'expo-sqlite';
import { createMemoryChatSummaryCorrection } from '../../chat/chatSummaryCorrection';
import { canCommitBackupRestoreDataEpoch, captureBackupRestoreDataEpoch } from '../../backup/backupRestoreCoordinator';
import { memoryCandidateEditableFields, type MemoryCandidateReview } from '../memoryCandidateReview';
import { type PostMemoryReadOptions } from '../../posts/baiyunPostMemorySource';
import { writePostMetadata } from '../../posts/baiyunPostMetadata';
import { isMemoryBeforeUpdateComment, memoryDehydrationSource } from '../memoryCurrentMaterials';
import { weeklyBasisMatches, weeklyTargetHash } from '../memoryWeeklyBasis';
import { getUnderstandingStatus, isUnderstandingMemory } from '../memoryUnderstanding';
import { deriveMemoryExtractionBasis, normalizeMemoryAtomicKind, normalizeMemoryExtractionBasis, normalizeStoredMemoryEventTime } from '../memoryAtomicity';
import { canReuseExactMemory, isAutomaticMemoryDeduplicationEligible } from '../memoryDeduplication';
import { matchesSavedMemoryCandidateReceipt, resolveMemoryIngestionItemsWithDatabase } from '../memoryIngestionLedger';
import { buildMemoryLifecycleOperationId, insertMemoryLifecycleEventWithDatabase, type MemoryLifecycleActor, type MemoryLifecycleEventType } from '../memoryLifecycle';
import { enqueueMemoryCreateJobsWithDatabase, enqueueMemoryMergeTargetJobsWithDatabase, enqueueMemoryUpdateJobsWithDatabase } from '../memoryProcessingQueue';
import { notifyMemoryProcessingWorkAvailable } from '../memoryProcessingSignals';
import { isBaiyunPostMemory } from '../../posts/baiyunPostContract';
import { runMemoryDuplicateCleanupBusinessWrite } from '../memoryDuplicateCleanupState';
import { assertTogetherWalkedMemoryLink, togetherWalkedMemorySource } from '../togetherWalkedMemory';
import { limitMemorySourceExcerpts, type MemoryConfirmationLevel, type MemorySourceRefInput, type MemorySourceRelation } from '../memorySourceRefs';
import { type MemoryEntry, type MemoryDraft, type MemoryCreateOptions, type MemoryRow, type CommentRow } from './types';
import { normalizeMemoryDomain, normalizeMemoryAnchorKind, normalizeMemoryType, normalizeMemoryConfirmationLevel, promoteMemoryConfirmationLevel, normalizeMemoryTier, normalizeMemorySemanticType, inferSemanticType, inferTier, deriveMemoryTitle, clampNumber, memoryFromRow, commentFromRow } from './shared';
import { getMemoryDatabase } from './database';
import { loadMemory, loadTogetherWalkedMemoryLinks, loadMemorySourceRefs, loadActiveMemoriesCoveringDirectSourceRefs } from './query';
import { replaceUnderstandingSupports, assertCandidateDraftCurrent, assertReadingCandidateCommit, assertTogetherWalkedCommit, assertEpisodeSummaryCommit, storeConfirmedEpisodeSummary, assertCandidateCommitBoundary } from './ledger';

export async function replaceMemorySourceRefs(memoryId: string, sourceRefs: MemorySourceRefInput[]) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  const memory = await loadMemory(memoryId);
  if (!memory) throw new Error('memory-not-found');
  const confirmationLevel = promoteMemoryConfirmationLevel(memory.confirmationLevel, 'reviewed');
  const refs = normalizeSourceRefs(sourceRefs, normalizeDraft(memory), confirmationLevel);
  if (!refs.length) throw new Error('memory-source-required');
  const range = sourceRange(refs);
  const now = Date.now();
  const operationId = buildMemoryLifecycleOperationId('source-rebound', now);
  await database.withExclusiveTransactionAsync(async (database) => {
    await database.runAsync('DELETE FROM memory_source_refs WHERE memory_id = ?', memoryId);
    await insertSourceRefs(database, memoryId, refs, now);
    await database.runAsync(
      `UPDATE memories
       SET source_start_at = ?, source_end_at = ?, source_trace_mode = 'exact',
           confirmation_level = ?, updated_at = ?
       WHERE id = ?`,
      range.startAt ?? null,
      range.endAt ?? null,
      confirmationLevel,
      now,
      memoryId,
    );
    await insertMemoryLifecycleEventWithDatabase(database, {
      actor: 'manual',
      changedFields: ['confirmationLevel', 'sourceRefs', 'sourceStartAt', 'sourceEndAt', 'sourceTraceMode'],
      eventType: 'source_rebound',
      memoryId,
      operationId,
      previousType: memory.type,
      nextType: memory.type,
      previousResolved: memory.resolved,
      nextResolved: memory.resolved,
    });
    await enqueueMemoryUpdateJobsWithDatabase(database, memoryId, now);
  });
  notifyMemoryProcessingWorkAvailable('memory_changed');
  });
}

export async function setMemoryConfirmationLevel(memoryId: string, requested: MemoryConfirmationLevel) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const memory = await loadMemory(memoryId);
  if (!memory) return;
  const next = promoteMemoryConfirmationLevel(memory.confirmationLevel, requested);
  if (next === memory.confirmationLevel) return;
  const database = await getMemoryDatabase();
  const now = Date.now();
  const operationId = buildMemoryLifecycleOperationId('confirm', now);
  await database.withExclusiveTransactionAsync(async (database) => {
    await database.runAsync(
      'UPDATE memories SET confirmation_level = ?, updated_at = ? WHERE id = ?',
      next,
      now,
      memoryId,
    );
    await insertMemoryLifecycleEventWithDatabase(database, {
      actor: 'manual',
      changedFields: ['confirmationLevel'],
      eventType: 'confirmed',
      memoryId,
      operationId,
      previousType: memory.type,
      nextType: memory.type,
      previousResolved: memory.resolved,
      nextResolved: memory.resolved,
    });
    await enqueueMemoryUpdateJobsWithDatabase(database, memoryId, now);
  });
  notifyMemoryProcessingWorkAvailable('memory_changed');
  });
}

export function normalizeDraft(draft: MemoryDraft) {
  const pinned = draft.pinned || draft.protected;
  const anchor = draft.anchor === true;
  const draftType = normalizeMemoryType(draft.type);
  const type = draftType === 'archived'
    ? 'archived'
    : pinned ? 'permanent'
      : draftType === 'permanent' ? 'dynamic' : draftType;
  const domain = normalizeMemoryDomain(draft.domain);
  return {
    ...draft,
    title: draft.title.trim() || deriveMemoryTitle(draft.content),
    content: draft.content.trim(),
    domain,
    tags: draft.tags.filter(Boolean),
    recallCues: draft.recallCues.filter(Boolean),
    importance: pinned ? 10 : Math.round(clampNumber(draft.importance, 1, 10, 5)),
    valence: clampNumber(draft.valence, 0, 1, 0.5),
    arousal: clampNumber(draft.arousal, 0, 1, 0.3),
    anchor,
    anchorKind: anchor ? normalizeMemoryAnchorKind(draft.anchorKind) : undefined,
    type,
    tier: pinned ? 'core' : normalizeMemoryTier(draft.tier ?? inferTier({ ...draft, domain })),
    semanticType: normalizeMemorySemanticType(draft.semanticType ?? inferSemanticType(domain)),
    stability: clampNumber(draft.stability, 0, 1, pinned ? 1 : 0.5),
    resolved: draft.resolved === true,
    digested: draft.digested === true,
    protected: draft.protected === true,
    atomicKind: normalizeMemoryAtomicKind(draft.atomicKind),
    eventTime: normalizeStoredMemoryEventTime(draft.eventTime ?? {
      basis: 'unknown',
      precision: typeof draft.eventAt === 'number' ? 'instant' : 'unknown',
      startAt: draft.eventAt,
    }),
    extractionBasis: normalizeMemoryExtractionBasis(draft.extractionBasis),
    rememberedReason: isUnderstandingMemory(draft) ? draft.rememberedReason?.trim() : draft.rememberedReason?.trim().slice(0, 80) || undefined,
  };
}

function shouldKeepSourceExcerpt(
  draft: ReturnType<typeof normalizeDraft>,
  confirmationLevel: MemoryConfirmationLevel,
) {
  return confirmationLevel !== 'automatic' && (
    draft.pinned
    || draft.protected
    || draft.anchor
    || draft.tier === 'core'
    || draft.importance >= 8
    || draft.domain === '边界'
    || draft.domain === '称呼'
    || draft.domain === '约定'
  );
}

function normalizeSourceRefs(
  refs: MemorySourceRefInput[] | undefined,
  draft: ReturnType<typeof normalizeDraft>,
  confirmationLevel: MemoryConfirmationLevel,
  limit = 80,
) {
  const keepExcerpt = shouldKeepSourceExcerpt(draft, confirmationLevel);
  const deduped = new Map<string, MemorySourceRefInput>();
  for (const ref of refs ?? []) {
    const sessionId = ref.sessionId?.trim();
    const messageId = ref.messageId?.trim();
    if (!sessionId || !messageId || (ref.role !== 'I' && ref.role !== 'you')) continue;
    if (!Number.isFinite(ref.messageCreatedAt)) continue;
    const relation: MemorySourceRelation = ref.relation === 'derived' ? 'derived' : 'direct';
    const key = `${sessionId}\u0000${messageId}\u0000${relation}`;
    if (!deduped.has(key)) {
      deduped.set(key, {
        sessionId,
        messageId,
        role: ref.role,
        messageCreatedAt: ref.messageCreatedAt,
        relation,
        excerpt: ref.excerpt,
      });
    }
    if (deduped.size >= limit) break;
  }
  return limitMemorySourceExcerpts(Array.from(deduped.values()), keepExcerpt);
}

function sourceRange(refs: MemorySourceRefInput[]) {
  if (!refs.length) return { startAt: undefined, endAt: undefined };
  const times = refs.map((ref) => ref.messageCreatedAt);
  return { startAt: Math.min(...times), endAt: Math.max(...times) };
}

async function insertSourceRefs(
  database: SQLite.SQLiteDatabase,
  memoryId: string,
  refs: MemorySourceRefInput[],
  createdAt: number,
) {
  for (const ref of refs) {
    await database.runAsync(
      `INSERT OR IGNORE INTO memory_source_refs (
        memory_id, session_id, message_id, role, message_created_at, relation, excerpt, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      memoryId,
      ref.sessionId,
      ref.messageId,
      ref.role,
      ref.messageCreatedAt,
      ref.relation,
      ref.excerpt ?? null,
      createdAt,
    );
  }
}

function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function collectMemoryLifecycleChangedFields(
  existing: MemoryEntry,
  next: ReturnType<typeof normalizeDraft>,
  options: { confirmationLevel: MemoryConfirmationLevel; replacingRefs: boolean },
) {
  const changed: string[] = [];
  const compare = (field: string, left: unknown, right: unknown) => {
    if (!sameJson(left, right)) changed.push(field);
  };
  compare('title', existing.title, next.title);
  compare('content', existing.content, next.content);
  compare('domain', existing.domain, next.domain);
  compare('tags', existing.tags, next.tags);
  compare('recallCues', existing.recallCues, next.recallCues);
  compare('importance', existing.importance, next.importance);
  compare('valence', existing.valence, next.valence);
  compare('arousal', existing.arousal, next.arousal);
  compare('pinned', existing.pinned, next.pinned);
  compare('anchor', existing.anchor, next.anchor);
  compare('anchorKind', existing.anchorKind, next.anchorKind);
  compare('type', existing.type, next.type);
  compare('tier', existing.tier, next.tier);
  compare('semanticType', existing.semanticType, next.semanticType);
  compare('resolved', existing.resolved, next.resolved);
  compare('digested', existing.digested, next.digested);
  compare('protected', existing.protected, next.protected);
  compare('atomicKind', existing.atomicKind, next.atomicKind);
  compare('eventTime', existing.eventTime, next.eventTime);
  compare('extractionBasis', existing.extractionBasis, next.extractionBasis);
  compare('rememberedReason', existing.rememberedReason, next.rememberedReason);
  compare('surfaceMutedAt', existing.surfaceMutedAt, next.surfaceMutedAt);
  if (options.confirmationLevel !== existing.confirmationLevel) changed.push('confirmationLevel');
  if (options.replacingRefs) changed.push('sourceRefs');
  return Array.from(new Set(changed));
}

function inferMemoryLifecycleActor(
  requestedLevel: MemoryConfirmationLevel,
  override?: MemoryLifecycleActor,
): MemoryLifecycleActor {
  if (override) return override;
  return requestedLevel === 'automatic' ? 'automatic' : 'manual';
}

function inferMemoryUpdateLifecycleType(
  changedFields: string[],
  requested?: MemoryCreateOptions['lifecycleEventType'],
): MemoryLifecycleEventType {
  if (requested) return requested;
  if (changedFields.length === 1 && changedFields[0] === 'confirmationLevel') return 'confirmed';
  if (changedFields.includes('sourceRefs')) return 'source_rebound';
  const stateFields = new Set([
    'pinned', 'anchor', 'anchorKind', 'type', 'tier', 'resolved', 'digested',
    'protected', 'rememberedReason', 'surfaceMutedAt',
  ]);
  return changedFields.every((field) => stateFields.has(field)) ? 'state_changed' : 'edited';
}

export function createMemory(draft: MemoryDraft, options: MemoryCreateOptions & { returnRecord: true }): Promise<MemoryEntry>;
export function createMemory(draft: MemoryDraft, options?: MemoryCreateOptions): Promise<string>;
export async function createMemory(draft: MemoryDraft, options: MemoryCreateOptions & { returnRecord?: boolean } = {}): Promise<string | MemoryEntry> {
  const dataEpoch = options.dataEpoch === undefined ? captureBackupRestoreDataEpoch() : options.dataEpoch;
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  const now = Date.now();
  const normalized = normalizeDraft(draft);
  if (options.ingestionExpectedCandidate) normalized.rememberedReason = draft.rememberedReason?.trim() || undefined;
  const confirmationLevel = normalizeMemoryConfirmationLevel(options.confirmationLevel);
  const refs = normalizeSourceRefs(options.sourceRefs, normalized, confirmationLevel);
  const range = sourceRange(refs);
  const extractionBasis = deriveMemoryExtractionBasis({
    existing: normalized.extractionBasis,
    origin: normalized.source,
    sourceRefCount: refs.length,
    sourceType: normalized.sourceType,
  });
  const eventTime = normalized.eventTime;
  const sourceTraceMode = refs.length
    ? 'exact'
    : options.sourceTraceMode === 'legacy_range' ? 'legacy_range' : 'none';
  const id = `memory-${now}-${Math.random().toString(36).slice(2, 10)}`;
  let savedRecord: MemoryEntry | undefined;
    const operationId = options.lifecycleOperationId
    ?? buildMemoryLifecycleOperationId('memory-created', now);
  const initialPostOptions: PostMemoryReadOptions = options.sourceRefs?.some(ref => ref.sessionId.startsWith('post-source:'))
    || normalized.understandingBasis?.evidence.some(item => item.kind === 'message' && item.sessionId.startsWith('post-source:'))
    ? { knowledge: await (await import('../../posts/baiyunPostMemorySource')).loadPostMemoryKnowledgeSnapshot(database) } : {};
  const postOptions = await (await import('../../posts/baiyunPostMemoryBasis')).preloadPostDerivedReadOptions(database,
    (normalized.weeklyContextBasis?.materials ?? []).map(material => ({ kind: 'memory', id: material.memoryId })), initialPostOptions);
  let storedId = id;
  await database.withExclusiveTransactionAsync(async (database) => {
    if (!canCommitBackupRestoreDataEpoch(dataEpoch)) throw new Error('MEMORY_DATA_CHANGED');
    if (options.togetherWalkedBinding) {
      const binding = options.togetherWalkedBinding;
      if (binding.dataEpoch !== dataEpoch || normalized.source !== togetherWalkedMemorySource(binding.id)) {
        throw new Error('TOGETHER_WALKED_SOURCE_CHANGED');
      }
      await assertTogetherWalkedCommit(binding);
      const link = (await loadTogetherWalkedMemoryLinks([binding], database)).get(binding.id)!;
      assertTogetherWalkedMemoryLink(link);
      if (link.memory) {
        storedId = link.memory.id;
        if (options.returnRecord) savedRecord = link.memory;
        await assertTogetherWalkedCommit(binding);
        return;
      }
    }
    const ingestionItems: Array<{ status: string; memory_id: string | null; candidate_json: string | null }> = [];
    for (const ref of options.ingestionResolutions ?? []) {
      const item = await database.getFirstAsync<{ status: string; memory_id: string | null; candidate_json: string | null }>(
        `SELECT status, memory_id, candidate_json FROM memory_ingestion_items WHERE batch_id = ? AND item_key = ?`,
        ref.batchId, ref.itemKey,
      );
      if (!item) throw new Error('memory-ingestion-no-longer-pending');
      ingestionItems.push(item);
    }
    if (options.requirePendingIngestion && !ingestionItems.length) {
      throw new Error('memory-ingestion-no-longer-pending');
    }
    if (ingestionItems.length && ingestionItems.every((item) => (
      item.status === 'saved' && item.memory_id && item.memory_id === ingestionItems[0].memory_id
    ))) {
      if (options.ingestionExpectedCandidate && !ingestionItems.every(item => matchesSavedMemoryCandidateReceipt(item.candidate_json, options.ingestionExpectedCandidate!))) {
        throw new Error('MEMORY_CANDIDATE_CHANGED');
      }
      storedId = ingestionItems[0].memory_id!;
      if (!(await database.getFirstAsync('SELECT 1 FROM memories WHERE id = ?', storedId))) {
        throw new Error('memory-ingestion-no-longer-pending');
      }
      if (options.returnRecord) savedRecord = memoryFromRow((await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', storedId))!);
      return;
    }
    if (ingestionItems.some((item) => item.status !== 'pending')) {
      throw new Error('memory-ingestion-no-longer-pending');
    }
    if (isUnderstandingMemory(normalized) && (!options.understandingReviewed
      || await getUnderstandingStatus(database, normalized, postOptions) !== 'current')) throw new Error('MEMORY_UNDERSTANDING_STALE');
    if (normalized.weeklyContextBasis && !(await weeklyBasisMatches(database, normalized.weeklyContextBasis, postOptions))) {
      throw new Error('MEMORY_WEEKLY_STALE');
    }
    if (normalized.source === 'weekly-context' && options.ingestionExpectedCandidate
      && await database.getFirstAsync("SELECT 1 FROM memories WHERE source = 'weekly-context' AND date = ? LIMIT 1", normalized.date ?? null)) {
      throw new Error('MEMORY_WEEKLY_TARGET_CHANGED');
    }
    const readingBinding = await assertCandidateDraftCurrent(database, options, postOptions);
    await assertEpisodeSummaryCommit(database, normalized as MemoryDraft, options);
    if (options.readingReview) throw new Error('MEMORY_EDIT_CONFLICT');
    if (options.conversationReview && !(await (await import('../memoryEpisodeReview')).isConversationMemoryCandidateCurrent(database,
      { continuationReview: options.conversationReview }, postOptions))) throw new Error('MEMORY_CONTINUATION_STALE');
    const canReuseExact = !options.togetherWalkedBinding && normalized.source !== 'weekly-context' && !isUnderstandingMemory(normalized) && !isBaiyunPostMemory(normalized) && confirmationLevel === 'automatic'
      && normalized.type !== 'archived'
      && !normalized.pinned
      && !normalized.protected
      && !normalized.anchor
      && normalized.tier !== 'core';
    if (canReuseExact) {
      const coveredIds = new Set((await loadActiveMemoriesCoveringDirectSourceRefs(refs, database)).map((item) => item.id));
      const rows = await database.getAllAsync<MemoryRow>(
        `SELECT * FROM memories
         WHERE type != 'archived'
         ORDER BY created_at ASC, id ASC`,
      );
      const canonical = rows
        .map(memoryFromRow)
        .find((candidate) => (
          isAutomaticMemoryDeduplicationEligible(candidate)
          && canReuseExactMemory(normalized, candidate, coveredIds.has(candidate.id))
        ));
      if (canonical) {
        storedId = canonical.id;
        await insertSourceRefs(database, canonical.id, refs, now);
        await database.runAsync(
          `UPDATE memories
           SET source_trace_mode = CASE
                 WHEN EXISTS (
                   SELECT 1 FROM memory_source_refs WHERE memory_id = ?
                 ) THEN 'exact'
                 ELSE source_trace_mode
               END,
               source_start_at = COALESCE(
                 (SELECT MIN(message_created_at) FROM memory_source_refs WHERE memory_id = ?),
                 source_start_at
               ),
               source_end_at = COALESCE(
                 (SELECT MAX(message_created_at) FROM memory_source_refs WHERE memory_id = ?),
                 source_end_at
               ),
               updated_at = ?
           WHERE id = ?`,
          canonical.id,
          canonical.id,
          canonical.id,
          now,
          canonical.id,
        );
        if (options.ingestionResolutions?.length) {
          await resolveMemoryIngestionItemsWithDatabase(
            database,
            options.ingestionResolutions,
            'saved',
            { memoryId: canonical.id, now },
          );
        }
        await enqueueMemoryMergeTargetJobsWithDatabase(database, canonical.id, now);
        if (options.returnRecord) savedRecord = memoryFromRow((await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', canonical.id))!);
        await assertReadingCandidateCommit(readingBinding, dataEpoch);
        return;
      }
    }
    await database.runAsync(
      `INSERT INTO memories (
        id, title, content, domain, tags_json, recall_cues_json, importance, valence, arousal, pinned, anchor, anchor_kind,
        type, tier, semantic_type, stability, resolved, digested, activation_count, last_active_at, confidence, model_valence, protected,
        archived_at, archive_reason, event_at, source, period, date, source_type, source_start_at, source_end_at,
        confirmation_level, source_trace_mode, remembered_reason, surface_muted_at, created_at, updated_at, stats_semantics_version
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      id,
      normalized.title,
      normalized.content,
      normalized.domain,
      JSON.stringify(normalized.tags),
      JSON.stringify(normalized.recallCues),
      normalized.importance,
      normalized.valence,
      normalized.arousal,
      normalized.pinned ? 1 : 0,
      normalized.anchor ? 1 : 0,
      normalized.anchorKind ?? null,
      normalized.type,
      normalized.tier,
      normalized.semanticType,
      normalized.stability,
      normalized.resolved ? 1 : 0,
      normalized.digested ? 1 : 0,
      0,
      0,
      normalized.confidence ?? null,
      normalized.modelValence ?? null,
      normalized.protected ? 1 : 0,
      normalized.archivedAt ?? null,
      normalized.archiveReason ?? null,
      eventTime?.startAt ?? null,
      normalized.source ?? null,
      normalized.period ?? null,
      normalized.date ?? null,
      normalized.sourceType,
      range.startAt ?? normalized.sourceStartAt ?? null,
      range.endAt ?? normalized.sourceEndAt ?? null,
      confirmationLevel,
      sourceTraceMode,
      normalized.rememberedReason ?? null,
      normalized.surfaceMutedAt ?? null,
      now,
      now,
    );
    await database.runAsync(
      `UPDATE memories
       SET atomic_kind = ?, event_start_at = ?, event_end_at = ?,
           event_time_precision = ?, event_time_basis = ?,
           event_time_source_message_id = ?, event_time_expression = ?, extraction_basis = ?, weekly_context_basis_json = ?, understanding_subject = ?, understanding_basis_json = ?
       WHERE id = ?`,
      normalized.atomicKind,
      eventTime?.startAt ?? null,
      eventTime?.endAt ?? null,
      eventTime?.precision ?? 'unknown',
      eventTime?.basis ?? 'unknown',
      eventTime?.timeSourceMessageId ?? null,
      eventTime?.timeExpression ?? null,
      extractionBasis,
      normalized.weeklyContextBasis ? JSON.stringify(normalized.weeklyContextBasis) : null,
      normalized.understandingSubject ?? null,
      normalized.understandingBasis ? JSON.stringify(normalized.understandingBasis) : null,
      id,
    );
    if (options.postMetadata) await writePostMetadata(database, id, options.postMetadata, true);
    // Publish the joined final body after author/title metadata, including legacy I posts.
    await database.runAsync('UPDATE baiyun_post_metadata SET author = author WHERE post_id = ?', id);
    await insertSourceRefs(database, id, refs, now);
    await storeConfirmedEpisodeSummary(database, id, options, now);
    if (isUnderstandingMemory(normalized)) await replaceUnderstandingSupports(database, id, normalized.understandingBasis!, now);
    await assertCandidateCommitBoundary(database, options, dataEpoch);
    if (options.ingestionResolutions?.length) {
      const weeklyRow = normalized.source === 'weekly-context' ? await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id) : null;
      await resolveMemoryIngestionItemsWithDatabase(
        database,
        options.ingestionResolutions,
        'saved',
        { memoryId: id, now, ...(weeklyRow ? { savedWeeklyVersion: weeklyTargetHash(memoryFromRow(weeklyRow)) } : {}) },
      );
    }
    await enqueueMemoryCreateJobsWithDatabase(database, id, now);
    await insertMemoryLifecycleEventWithDatabase(database, {
      actor: inferMemoryLifecycleActor(confirmationLevel, options.lifecycleActor),
      changedFields: [],
      eventType: 'created',
      memoryId: id,
      operationId,
      reasonCode: confirmationLevel === 'manual'
        ? 'manual_created'
        : confirmationLevel === 'reviewed' ? 'reviewed_created' : 'automatic_created',
      nextType: normalized.type,
      nextResolved: normalized.resolved,
      createdAt: now,
    });
    if (options.returnRecord) savedRecord = memoryFromRow((await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id))!);
    await assertReadingCandidateCommit(readingBinding, dataEpoch);
    await assertTogetherWalkedCommit(options.togetherWalkedBinding);
  });
  if (!options.togetherWalkedBinding || storedId === id) notifyMemoryProcessingWorkAvailable('memory_changed');
  return options.returnRecord ? savedRecord! : storedId;
  });
}

export async function updateMemory(id: string, draft: MemoryDraft, options: MemoryCreateOptions & { correctionExpectedUpdatedAt?: number } = {}) {
  const dataEpoch = options.dataEpoch === undefined ? captureBackupRestoreDataEpoch() : options.dataEpoch;
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  const initialPostOptions: PostMemoryReadOptions = options.sourceRefs?.some(ref => ref.sessionId.startsWith('post-source:'))
    || draft.understandingBasis?.evidence.some(item => item.kind === 'message' && item.sessionId.startsWith('post-source:'))
    || options.conversationReview?.evidence.some(item => item.kind === 'message' && item.sessionId.startsWith('post-source:'))
    ? { knowledge: await (await import('../../posts/baiyunPostMemorySource')).loadPostMemoryKnowledgeSnapshot(database) } : {};
  const postOptions = await (await import('../../posts/baiyunPostMemoryBasis')).preloadPostDerivedReadOptions(database,
    (draft.weeklyContextBasis?.materials ?? []).map(material => ({ kind: 'memory', id: material.memoryId })), initialPostOptions);
  let saved: MemoryEntry | undefined;
  await database.withExclusiveTransactionAsync(async (database) => {
  if (!canCommitBackupRestoreDataEpoch(dataEpoch)) throw new Error('MEMORY_DATA_CHANGED');
  const existingRow = await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id);
  const existing = existingRow ? memoryFromRow(existingRow) : null;
  if (!existing) {
    if (options.correctionExpectedUpdatedAt !== undefined) throw new Error('MEMORY_CORRECTION_STALE');
    if (options.postExpectedUpdatedAt !== undefined) throw new Error('baiyun-post-stale');
    throw new Error('MEMORY_NOT_FOUND');
  }
  const items = await Promise.all((options.ingestionResolutions ?? []).map(ref => database.getFirstAsync<{ status: string; memory_id: string | null; candidate_json: string | null }>(
    'SELECT status, memory_id, candidate_json FROM memory_ingestion_items WHERE batch_id = ? AND item_key = ?', ref.batchId, ref.itemKey)));
  if (items.length && items.every(item => item?.status === 'saved' && item.memory_id === id)) {
    if (options.ingestionExpectedCandidate && !items.every(item => matchesSavedMemoryCandidateReceipt(item!.candidate_json, options.ingestionExpectedCandidate!))) {
      throw new Error('MEMORY_CANDIDATE_CHANGED');
    }
    saved = existing; return;
  }
  if (options.expectedEditableHash !== undefined) {
    if (existing.type === 'archived') throw new Error('MEMORY_ARCHIVED');
    if (weeklyTargetHash(existing) !== options.expectedEditableHash) throw new Error('MEMORY_EDIT_CONFLICT');
  }
  const readingBinding = await assertCandidateDraftCurrent(database, options, postOptions);
  if (options.readingReview && (options.readingReview.targetMemoryId !== id
    || options.expectedEditableHash !== options.readingReview.targetHash
    || existing.type === 'archived' || weeklyTargetHash(existing) !== options.readingReview.targetHash)) {
    throw new Error('MEMORY_EDIT_CONFLICT');
  }
  if (options.conversationReview) {
    if (options.conversationReview.targetMemoryId !== id || !items.length || items.some(item => item?.status !== 'pending')
      || !(await (await import('../memoryEpisodeReview')).isConversationMemoryCandidateCurrent(database,
        { continuationReview: options.conversationReview }, postOptions))) throw new Error('MEMORY_CONTINUATION_STALE');
  }
  const requestedLevel = normalizeMemoryConfirmationLevel(options.confirmationLevel);
  const confirmationLevel = promoteMemoryConfirmationLevel(existing.confirmationLevel, requestedLevel);
  const editableDraft = options.readingReview ? { ...existing, ...memoryCandidateEditableFields(draft as MemoryCandidateReview) } : draft;
  const normalizedDraft = normalizeDraft({ ...editableDraft, weeklyContextBasis: editableDraft.weeklyContextBasis ?? existing.weeklyContextBasis,
    understandingSubject: existing.understandingSubject,
    understandingBasis: options.understandingReviewed ? draft.understandingBasis : existing.understandingBasis });
  if (options.correctionExpectedUpdatedAt !== undefined || options.writeIntent === 'correction' || options.ingestionExpectedCandidate) {
    // The correction card has already shown this complete value for confirmation.
    normalizedDraft.rememberedReason = draft.rememberedReason?.trim() || undefined;
  }
  const normalized = existing.confirmationLevel !== 'automatic' && requestedLevel === 'automatic'
    ? { ...normalizedDraft, title: existing.title, content: existing.content }
    : normalizedDraft;
  await assertEpisodeSummaryCommit(database, normalized as MemoryDraft, options, existing);
  const replacingRefs = options.sourceRefs !== undefined;
  // Corrections append a real source to existing references; keep both even at the extraction limit.
  const refs = replacingRefs ? normalizeSourceRefs(options.sourceRefs, normalized, confirmationLevel,
    options.correctionExpectedUpdatedAt !== undefined || options.writeIntent === 'correction' || options.conversationReview ? options.sourceRefs!.length : 80) : [];
  const range = sourceRange(refs);
  const sourceTraceMode = replacingRefs
    ? refs.length ? 'exact' : options.sourceTraceMode === 'legacy_range' ? 'legacy_range' : 'none'
    : options.sourceTraceMode ?? existing.sourceTraceMode;
  const sourceStartAt = replacingRefs ? range.startAt : normalized.sourceStartAt;
  const sourceEndAt = replacingRefs ? range.endAt : normalized.sourceEndAt;
  const sourceRefCount = replacingRefs
    ? refs.length
    : (await database.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM memory_source_refs WHERE memory_id = ?',
      id,
    ))?.count ?? 0;
  const eventTime = normalized.eventTime;
  const extractionBasis = deriveMemoryExtractionBasis({
    existing: normalized.extractionBasis,
    origin: normalized.source,
    sourceRefCount,
    sourceType: normalized.sourceType,
  });
  const now = Date.now();
  const postUpdatedAt = options.postMetadata ? Math.max(now, existing.updatedAt + 1) : now;
  const changedFields = collectMemoryLifecycleChangedFields(existing, normalized, {
    confirmationLevel,
    replacingRefs,
  });
  const operationId = options.lifecycleOperationId
    ?? buildMemoryLifecycleOperationId('memory-updated', now);
  const summaryFactFields = new Set(['title', 'content', 'domain', 'tags', 'recallCues', 'rememberedReason', 'eventAt', 'eventTime']);
  const confirmedCorrection = (options.writeIntent === 'correction' || options.correctionExpectedUpdatedAt !== undefined
    || options.lifecycleEventType === 'corrected') && confirmationLevel !== 'automatic'
    && changedFields.some(field => summaryFactFields.has(field));
  const previousSummaryRefs = confirmedCorrection ? await loadMemorySourceRefs(id, database) : [];
  const toSummaryRef = (ref: MemorySourceRefInput) => ({ sessionId: ref.sessionId, messageId: ref.messageId, createdAt: ref.messageCreatedAt });
  const chatSummaryCorrection = confirmedCorrection ? createMemoryChatSummaryCorrection({
    id: operationId, beforeRefs: previousSummaryRefs.map(toSummaryRef),
    afterRefs: (replacingRefs ? refs : previousSummaryRefs).map(toSummaryRef), previous: existing.chatSummaryCorrection,
    unknownSource: !previousSummaryRefs.some(ref => ref.sessionId === 'chat-main-v1'),
  }) : existing.chatSummaryCorrection;
    if (options.postExpectedUpdatedAt !== undefined) {
      const current = await database.getFirstAsync<{ updated_at: number; type: string }>(
        'SELECT updated_at, type FROM memories WHERE id = ?', id);
      if (!current || current.type === 'archived' || current.updated_at !== options.postExpectedUpdatedAt) {
        throw new Error('baiyun-post-stale');
      }
    }
    if (options.understandingReviewed) {
      // Repeated confirmation resolves to the already saved card, without another history entry.
      const row = await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id);
      if (!items.length || items.some(item => item?.status !== 'pending') || !row || row.type === 'archived'
        || weeklyTargetHash(memoryFromRow(row)) !== options.understandingExpectedTargetHash
        || normalized.understandingSubject !== row.understanding_subject
        || await getUnderstandingStatus(database, normalized, postOptions) !== 'current') throw new Error('MEMORY_UNDERSTANDING_STALE');
      if (options.writeIntent !== 'correction') {
      const previousRefs = await database.getAllAsync('SELECT * FROM memory_source_refs WHERE memory_id = ?', id);
      await database.runAsync(
        `INSERT INTO memory_comments (id, memory_id, content, source_type, kind, author, created_at) VALUES (?, ?, ?, 'manual', 'update', '记忆系统', ?)`,
        `comment-${now}-${Math.random().toString(36).slice(2, 10)}`, id,
        `更新前正文：${row.content}\n${JSON.stringify({ ...memoryFromRow(row), sourceRefs: previousRefs })}`, now);
      }
    }
    if (options.conversationReview && options.writeIntent !== 'correction') {
      const previousRefs = await database.getAllAsync('SELECT * FROM memory_source_refs WHERE memory_id = ?', id);
      await database.runAsync(
        `INSERT INTO memory_comments (id, memory_id, content, source_type, kind, author, created_at) VALUES (?, ?, ?, 'manual', 'update', '记忆系统', ?)`,
        `comment-${now}-${Math.random().toString(36).slice(2, 10)}`, id,
        `更新前正文：${existing.content}\n${JSON.stringify({ ...existing, sourceRefs: previousRefs })}`, now);
    }
    if (options.weeklyExpectedTargetHash !== undefined) {
      const row = await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id);
      if (!row || weeklyTargetHash(memoryFromRow(row)) !== options.weeklyExpectedTargetHash
        || row.type === 'archived' || !normalized.weeklyContextBasis
        || !(await weeklyBasisMatches(database, normalized.weeklyContextBasis, postOptions))) throw new Error('MEMORY_WEEKLY_STALE');
      for (const ref of options.ingestionResolutions ?? []) {
        const item = await database.getFirstAsync<{ status: string }>(
          'SELECT status FROM memory_ingestion_items WHERE batch_id = ? AND item_key = ?', ref.batchId, ref.itemKey);
        if (item?.status !== 'pending') throw new Error('MEMORY_WEEKLY_STALE');
      }
      if (options.writeIntent !== 'correction') {
      const previousRefs = await database.getAllAsync('SELECT * FROM memory_source_refs WHERE memory_id = ?', id);
      await database.runAsync(
        `INSERT INTO memory_comments (id, memory_id, content, source_type, kind, author, created_at)
         VALUES (?, ?, ?, 'automatic', 'update', '记忆系统', ?)`,
        `comment-${now}-${Math.random().toString(36).slice(2, 10)}`, id,
        `更新前正文：${existing.content}\n${JSON.stringify({ ...memoryFromRow(row), sourceRefs: previousRefs })}`, now,
      );
      }
    }
    if (options.correctionExpectedUpdatedAt !== undefined) {
      const current = await database.getFirstAsync<{ updated_at: number; type: string }>(
        'SELECT updated_at, type FROM memories WHERE id = ?', id,
      );
      if (!current || current.updated_at !== options.correctionExpectedUpdatedAt || current.type === 'archived') {
        throw new Error('MEMORY_CORRECTION_STALE');
      }
    }
    if (options.beforeUpdateComment && options.writeIntent !== 'correction' && !options.readingReview) {
      const comment = options.beforeUpdateComment;
      await database.runAsync('INSERT INTO memory_comments (id, memory_id, content, source_type, kind, author, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        `comment-${now}-${Math.random().toString(36).slice(2, 10)}`, id, comment.content, comment.sourceType, comment.kind, comment.author, comment.source ?? null, now);
    }
    await database.runAsync(
      `UPDATE memories SET title = ?, content = ?, domain = ?, tags_json = ?, recall_cues_json = ?, importance = ?, valence = ?, arousal = ?,
        pinned = ?, anchor = ?, anchor_kind = ?, type = ?, tier = ?, semantic_type = ?, stability = ?, resolved = ?, digested = ?, confidence = ?, model_valence = ?, protected = ?,
        archived_at = ?, archive_reason = ?, atomic_kind = ?, event_at = ?, event_start_at = ?, event_end_at = ?,
        event_time_precision = ?, event_time_basis = ?, event_time_source_message_id = ?, event_time_expression = ?,
        extraction_basis = ?, source = ?, period = ?, date = ?, source_type = ?, source_start_at = ?,
        source_end_at = ?, confirmation_level = ?, source_trace_mode = ?, remembered_reason = ?, surface_muted_at = ?, weekly_context_basis_json = ?, understanding_subject = ?, understanding_basis_json = ?, chat_summary_correction_json = ?, updated_at = ? WHERE id = ?`,
    normalized.title,
    normalized.content,
    normalized.domain,
    JSON.stringify(normalized.tags),
    JSON.stringify(normalized.recallCues),
    normalized.importance,
    normalized.valence,
    normalized.arousal,
    normalized.pinned ? 1 : 0,
    normalized.anchor ? 1 : 0,
    normalized.anchorKind ?? null,
    normalized.type,
    normalized.tier,
    normalized.semanticType,
    normalized.stability,
    normalized.resolved ? 1 : 0,
    normalized.digested ? 1 : 0,
    normalized.confidence ?? null,
    normalized.modelValence ?? null,
    normalized.protected ? 1 : 0,
    normalized.archivedAt ?? null,
    normalized.archiveReason ?? null,
    normalized.atomicKind,
    eventTime?.startAt ?? null,
    eventTime?.startAt ?? null,
    eventTime?.endAt ?? null,
    eventTime?.precision ?? 'unknown',
    eventTime?.basis ?? 'unknown',
    eventTime?.timeSourceMessageId ?? null,
    eventTime?.timeExpression ?? null,
    extractionBasis,
    normalized.source ?? null,
    normalized.period ?? null,
    normalized.date ?? null,
    normalized.sourceType,
    sourceStartAt ?? null,
    sourceEndAt ?? null,
    confirmationLevel,
    sourceTraceMode,
    normalized.rememberedReason ?? null,
    normalized.surfaceMutedAt ?? null,
    normalized.weeklyContextBasis ? JSON.stringify(normalized.weeklyContextBasis) : null,
    normalized.understandingSubject ?? null,
    normalized.understandingBasis ? JSON.stringify(normalized.understandingBasis) : null,
    chatSummaryCorrection ? JSON.stringify(chatSummaryCorrection) : null,
    postUpdatedAt,
    id,
    );
    if (options.postMetadata) await writePostMetadata(database, id, options.postMetadata);
    await database.runAsync('UPDATE baiyun_post_metadata SET author = author WHERE post_id = ?', id);
    if (replacingRefs) {
      await database.runAsync('DELETE FROM memory_source_refs WHERE memory_id = ?', id);
      await insertSourceRefs(database, id, refs, now);
    }
    if (options.readingReview || options.writeIntent === 'correction' && (readingBinding?.automatic.length || readingBinding?.shiying.length)) {
      const current = memoryFromRow((await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id))!);
      const comments = (await database.getAllAsync<CommentRow>('SELECT * FROM memory_comments WHERE memory_id = ?', id)).map(commentFromRow);
      const source = memoryDehydrationSource(current, comments);
      for (const comment of comments) {
        if (isMemoryBeforeUpdateComment(comment) || comment.kind === 'dehydration' && comment.source !== source) {
          await database.runAsync('DELETE FROM memory_comments WHERE memory_id = ? AND id = ?', id, comment.id);
        }
      }
    }
    if (options.understandingReviewed) await replaceUnderstandingSupports(database, id, normalized.understandingBasis!, now);
    await storeConfirmedEpisodeSummary(database, id, options, now);
    await assertCandidateCommitBoundary(database, options, dataEpoch);
    if (options.ingestionResolutions?.length) {
      const weeklyRow = normalized.source === 'weekly-context' ? await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id) : null;
      await resolveMemoryIngestionItemsWithDatabase(database, options.ingestionResolutions, 'saved', {
        memoryId: id, now, ...(weeklyRow ? { savedWeeklyVersion: weeklyTargetHash(memoryFromRow(weeklyRow)) } : {}),
      });
    }
    if (options.correctionFeedbackQuery !== undefined) {
      await database.runAsync(`INSERT INTO memory_recall_feedback (id, memory_id, query, kind, reason, sources_json, score, created_at)
        VALUES (?, ?, ?, 'corrected', 'direct', '[]', NULL, ?)`,
        `recall-feedback-${now}-${Math.random().toString(36).slice(2, 10)}`, id, options.correctionFeedbackQuery.trim(), now);
    }
    await enqueueMemoryUpdateJobsWithDatabase(database, id, now);
    if (changedFields.length) {
      await insertMemoryLifecycleEventWithDatabase(database, {
        actor: inferMemoryLifecycleActor(requestedLevel, options.lifecycleActor),
        changedFields,
        eventType: options.writeIntent === 'correction' ? 'corrected' : inferMemoryUpdateLifecycleType(changedFields, options.lifecycleEventType),
        memoryId: id,
        operationId,
        reasonCode: options.lifecycleReasonCode,
        previousType: existing.type,
        nextType: normalized.type,
        previousResolved: existing.resolved,
        nextResolved: normalized.resolved,
        createdAt: now,
      });
    }
    saved = memoryFromRow((await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id))!);
    await assertReadingCandidateCommit(readingBinding, dataEpoch);
  });
  notifyMemoryProcessingWorkAvailable('memory_changed');
  return saved!;
  });
}

