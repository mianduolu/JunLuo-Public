// Runtime state, normalizers and row mappers shared by the memory store modules.
import { normalizeMemoryChatSummaryCorrection } from '../../chat/chatSummaryCorrection';
import { parseWeeklyContextBasis } from '../memoryWeeklyBasis';
import { isUnderstandingMemory, parseUnderstandingBasis } from '../memoryUnderstanding';
import { type MemoryRecallSource } from '../memoryRecallScoring';
import { normalizeMemoryAtomicKind, normalizeMemoryExtractionBasis, normalizeStoredMemoryEventTime } from '../memoryAtomicity';
import { promoteMemoryConfirmation, type MemoryConfirmationLevel, type MemorySourceRef, type MemorySourceTraceMode } from '../memorySourceRefs';
import { MEMORY_DOMAINS, MEMORY_ANCHOR_KINDS, MEMORY_RELATION_TYPES, type MemoryDomain, type MemoryType, type MemoryTier, type MemorySemanticType, type MemoryAnchorKind, type MemoryRelationType, type MemoryEntry, type MemoryComment, type MemoryEdge, type MemoryRecallFeedbackKind, type MemoryRecallFeedback, type MemoryRow, type SourceRefRow, type CommentRow, type EdgeRow, type RecallFeedbackRow } from './types';

export const memoryDatabaseRuntime: {
  ftsAvailable: boolean;
  ftsLastError: string;
  lastMaintenanceAt: number;
} = { ftsAvailable: false, ftsLastError: '', lastMaintenanceAt: 0 };

export function normalizeMemoryDomain(value: unknown): MemoryDomain {
  return typeof value === 'string' && MEMORY_DOMAINS.includes(value as MemoryDomain)
    ? (value as MemoryDomain)
    : '其他';
}

export function normalizeMemoryAnchorKind(value: unknown): MemoryAnchorKind {
  return typeof value === 'string' && MEMORY_ANCHOR_KINDS.includes(value as MemoryAnchorKind)
    ? (value as MemoryAnchorKind)
    : 'other';
}

export function normalizeMemoryType(value: unknown): MemoryType {
  return value === 'permanent' || value === 'feel' || value === 'archived' ? value : 'dynamic';
}

export function normalizeMemoryConfirmationLevel(value: unknown): MemoryConfirmationLevel {
  return value === 'reviewed' || value === 'manual' ? value : 'automatic';
}

export function normalizeMemorySourceTraceMode(value: unknown): MemorySourceTraceMode {
  return value === 'exact' || value === 'none' ? value : 'legacy_range';
}

export function promoteMemoryConfirmationLevel(
  current: MemoryConfirmationLevel,
  requested: MemoryConfirmationLevel,
) {
  return promoteMemoryConfirmation(current, requested);
}

export function normalizeMemoryTier(value: unknown): MemoryTier {
  return value === 'core' || value === 'peripheral' ? value : 'working';
}

export function normalizeMemorySemanticType(value: unknown): MemorySemanticType {
  return value === 'profile'
    || value === 'preference'
    || value === 'entity'
    || value === 'event'
    || value === 'case'
    || value === 'pattern'
    ? value
    : 'other';
}

export function inferSemanticType(domain: MemoryDomain): MemorySemanticType {
  if (domain === '喜好' || domain === '边界' || domain === '称呼') return 'preference';
  if (domain === '经历' || domain === '日常') return 'event';
  if (domain === '约定') return 'pattern';
  if (domain === '相处') return 'profile';
  return 'other';
}

export function inferTier(memory: {
  pinned?: boolean;
  protected?: boolean;
  anchor?: boolean;
  importance?: number;
  domain?: MemoryDomain;
}): MemoryTier {
  if (
    memory.pinned
    || memory.protected
    || memory.anchor
    || (memory.importance ?? 0) >= 8
    || memory.domain === '边界'
    || memory.domain === '称呼'
    || memory.domain === '约定'
  ) return 'core';
  return 'working';
}

export function normalizeRelationType(value: unknown): MemoryRelationType {
  return typeof value === 'string' && MEMORY_RELATION_TYPES.includes(value as MemoryRelationType)
    ? (value as MemoryRelationType)
    : 'relates_to';
}

export function normalizeRecallFeedbackKind(value: unknown): MemoryRecallFeedbackKind {
  return value === 'corrected' || value === 'outdated' || value === 'confirmed' ? value : 'irrelevant';
}

export function deriveMemoryTitle(content: string) {
  const compact = content.replace(/\s+/g, ' ').trim();
  return compact.slice(0, 24) || '未命名记忆';
}

export function isWhisperMemory(memory: Pick<MemoryEntry, 'period' | 'source' | 'tags'>) {
  return (
    memory.period === 'whisper'
    || memory.source === 'assistant-life-state'
    || memory.tags.some((tag) => tag.toLowerCase() === 'whisper' || tag === '碎碎念' || tag === '白云动态')
  );
}

export function isDailyImpressionMemory(memory: Pick<MemoryEntry, 'type' | 'period'>) {
  return memory.type === 'feel' && memory.period === 'daily';
}

export function isTimelineEligibleMemory(memory: MemoryEntry) {
  return !isUnderstandingMemory(memory) && memory.type !== 'archived' && memory.type !== 'feel' && !isWhisperMemory(memory) && !isDailyImpressionMemory(memory);
}

export function clampNumber(value: unknown, minimum: number, maximum: number, fallback: number) {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback;
}

function parseStringArray(value: string | null | undefined) {
  try {
    const parsed = JSON.parse(value ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function readStoredChatSummaryCorrection(value: string | null | undefined) {
  try { return value ? normalizeMemoryChatSummaryCorrection(JSON.parse(value)) ?? undefined : undefined; }
  catch { return undefined; } // The summary reader independently rejects malformed raw metadata; ordinary cards remain readable.
}

export function memoryFromRow(row: MemoryRow): MemoryEntry {
  const pinned = row.pinned === 1;
  const protectedMemory = row.protected === 1;
  const storedType = normalizeMemoryType(row.type);
  const type = storedType === 'archived'
    ? 'archived'
    : pinned || protectedMemory
      ? 'permanent'
      : storedType === 'permanent' ? 'dynamic' : storedType;
  return {
    chatSummaryCorrection: readStoredChatSummaryCorrection(row.chat_summary_correction_json),
    weeklyContextBasis: parseWeeklyContextBasis(row.weekly_context_basis_json),
    understandingSubject: row.understanding_subject === 'I' || row.understanding_subject === 'you' ? row.understanding_subject : undefined,
    understandingBasis: parseUnderstandingBasis(row.understanding_basis_json),
    id: row.id,
    title: row.title?.trim() || deriveMemoryTitle(row.content),
    content: row.content,
    domain: normalizeMemoryDomain(row.domain),
    tags: parseStringArray(row.tags_json),
    recallCues: parseStringArray(row.recall_cues_json),
    importance: pinned || protectedMemory ? 10 : row.importance,
    valence: row.valence,
    arousal: row.arousal,
    pinned,
    anchor: row.anchor === 1,
    anchorKind: row.anchor === 1 ? normalizeMemoryAnchorKind(row.anchor_kind) : undefined,
    type,
    tier: normalizeMemoryTier(row.tier),
    semanticType: normalizeMemorySemanticType(row.semantic_type),
    stability: clampNumber(row.stability, 0, 1, 0.5),
    resolved: row.resolved === 1,
    digested: row.digested === 1,
    protected: protectedMemory,
    activationCount: row.stats_semantics_version === 1 ? Number(row.activation_count ?? 0) : 0,
    lastActiveAt: row.stats_semantics_version === 1 ? row.last_active_at ?? 0 : 0,
    statsSemanticsVersion: Number(row.stats_semantics_version ?? 0),
    lastMentionedAt: row.stats_semantics_version === 1 ? row.last_mentioned_at ?? undefined : undefined,
    confidence: row.confidence ?? undefined,
    modelValence: row.model_valence ?? undefined,
    archivedAt: row.archived_at ?? undefined,
    archiveReason: row.archive_reason ?? undefined,
    atomicKind: normalizeMemoryAtomicKind(row.atomic_kind),
    eventAt: row.event_at ?? undefined,
    eventTime: normalizeStoredMemoryEventTime({
      basis: row.event_time_basis,
      endAt: row.event_end_at,
      precision: row.event_time_precision,
      startAt: row.event_start_at,
      timeExpression: row.event_time_expression,
      timeSourceMessageId: row.event_time_source_message_id,
    }),
    extractionBasis: normalizeMemoryExtractionBasis(row.extraction_basis),
    source: row.source ?? undefined,
    period: row.period ?? undefined,
    date: row.date ?? undefined,
    sourceType: row.source_type,
    sourceStartAt: row.source_start_at ?? undefined,
    sourceEndAt: row.source_end_at ?? undefined,
    confirmationLevel: normalizeMemoryConfirmationLevel(row.confirmation_level),
    sourceTraceMode: normalizeMemorySourceTraceMode(row.source_trace_mode),
    rememberedReason: row.remembered_reason?.trim() || undefined,
    lastSurfacedAt: row.last_surfaced_at ?? undefined,
    surfaceSuppressedUntil: row.surface_suppressed_until ?? undefined,
    surfaceMutedAt: row.surface_muted_at ?? undefined,
    surfaceCount: row.stats_semantics_version === 1 ? Number(row.surface_count ?? 0) : 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function sourceRefFromRow(row: SourceRefRow): MemorySourceRef {
  return {
    memoryId: row.memory_id,
    sessionId: row.session_id,
    messageId: row.message_id,
    role: row.role === 'I' ? 'I' : 'you',
    messageCreatedAt: row.message_created_at,
    relation: row.relation === 'derived' ? 'derived' : 'direct',
    excerpt: row.excerpt?.trim() || undefined,
    createdAt: row.created_at,
  };
}

export function commentFromRow(row: CommentRow): MemoryComment {
  return {
    id: row.id,
    memoryId: row.memory_id,
    content: row.content,
    sourceType: row.source_type,
    kind: row.kind ?? 'comment',
    author: row.author ?? '白云小姐',
    valence: row.valence ?? undefined,
    arousal: row.arousal ?? undefined,
    source: row.source ?? undefined,
    createdAt: row.created_at,
  };
}

export function edgeFromRow(row: EdgeRow): MemoryEdge {
  return {
    id: row.id,
    sourceId: row.source_id,
    targetId: row.target_id,
    relationType: normalizeRelationType(row.relation_type),
    confidence: clampNumber(row.confidence, 0, 1, 0.5),
    reason: row.reason ?? '',
    createdAt: row.created_at,
  };
}

export function recallFeedbackFromRow(row: RecallFeedbackRow): MemoryRecallFeedback {
  return {
    id: row.id,
    memoryId: row.memory_id,
    query: row.query,
    kind: normalizeRecallFeedbackKind(row.kind),
    reason: row.reason ?? 'text',
    sources: parseStringArray(row.sources_json).filter((source): source is MemoryRecallSource =>
      ['vector', 'fts', 'cjk', 'bridge', 'pinned', 'related', 'reranker'].includes(source),
    ),
    score: row.score ?? undefined,
    createdAt: row.created_at,
  };
}

