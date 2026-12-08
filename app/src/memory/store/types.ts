// Domain types, constants and database row shapes for the memory store.
import { type MemoryChatSummaryCorrection } from '../../chat/chatSummaryCorrection';
import { type ReadingMemoryReview } from '../memoryCandidateReview';
import { type PostMetadata } from '../../posts/baiyunPostMetadata';
import { type WeeklyContextBasis } from '../memoryWeeklyBasis';
import { type UnderstandingBasis, type UnderstandingSubject } from '../memoryUnderstanding';
import { type MemoryRecallSource } from '../memoryRecallScoring';
import { type MemoryAtomicKind, type MemoryEventTime, type MemoryExtractionBasis } from '../memoryAtomicity';
import { type MemoryDeduplicationOutcome } from '../memoryDeduplication';
import { type MemoryIngestionItemRef } from '../memoryIngestionLedger';
import { type MemoryLifecycleActor, type MemoryLifecycleEventType } from '../memoryLifecycle';
import { type TogetherWalkedMemoryBinding } from '../togetherWalkedMemory';
import { type MemoryConfirmationLevel, type MemorySourceRefInput, type MemorySourceTraceMode } from '../memorySourceRefs';

export type MemorySourceType = 'manual' | 'message' | 'digest' | 'automatic';
export type MemoryCommentSourceType = 'manual' | 'chat';
export type MemoryCommentKind = 'comment' | 'feel' | 'merge' | 'daily_impression' | 'dehydration' | 'correction' | 'update' | 'confirmation';
export type MemoryDomain = '相处' | '称呼' | '喜好' | '边界' | '经历' | '约定' | '日常' | '其他';
export type MemoryType = 'dynamic' | 'permanent' | 'feel' | 'archived';
export type MemoryTier = 'core' | 'working' | 'peripheral';
export type MemorySemanticType = 'profile' | 'preference' | 'entity' | 'event' | 'case' | 'pattern' | 'other';
export type MemoryAnchorKind = 'name' | 'boundary' | 'relationship_rule' | 'preference' | 'promise' | 'identity' | 'other';
export type MemoryRecallReason = 'pinned' | 'anchor' | 'semantic' | 'text' | 'direct' | 'context' | 'related' | 'random' | 'recent' | 'quiet_context' | 'suggested_mention';
export type MemoryRelationType =
  | 'triggers'
  | 'causes'
  | 'updates'
  | 'contradicts'
  | 'supports'
  | 'promises'
  | 'blocks'
  | 'belongs_to'
  | 'emotional_echo'
  | 'supersedes'
  | 'relates_to';

export const MEMORY_DOMAINS: MemoryDomain[] = ['相处', '称呼', '喜好', '边界', '经历', '约定', '日常', '其他'];
export const MEMORY_ANCHOR_KINDS: MemoryAnchorKind[] = [
  'name',
  'boundary',
  'relationship_rule',
  'preference',
  'promise',
  'identity',
  'other',
];
export const MEMORY_RELATION_TYPES: MemoryRelationType[] = [
  'triggers',
  'causes',
  'updates',
  'contradicts',
  'supports',
  'promises',
  'blocks',
  'belongs_to',
  'emotional_echo',
  'supersedes',
  'relates_to',
];

export type MemoryEntry = {
  chatSummaryCorrection?: MemoryChatSummaryCorrection;
  understandingSubject?: UnderstandingSubject;
  understandingBasis?: UnderstandingBasis;
  weeklyContextBasis?: WeeklyContextBasis;
  id: string;
  title: string;
  content: string;
  domain: MemoryDomain;
  tags: string[];
  recallCues: string[];
  importance: number;
  valence: number;
  arousal: number;
  pinned: boolean;
  anchor: boolean;
  anchorKind?: MemoryAnchorKind;
  type: MemoryType;
  tier: MemoryTier;
  semanticType: MemorySemanticType;
  stability: number;
  resolved: boolean;
  digested: boolean;
  protected: boolean;
  activationCount: number;
  lastActiveAt: number;
  statsSemanticsVersion?: number;
  lastMentionedAt?: number;
  confidence?: number;
  modelValence?: number;
  archivedAt?: number;
  archiveReason?: string;
  atomicKind: MemoryAtomicKind;
  eventAt?: number;
  eventTime?: MemoryEventTime;
  extractionBasis: MemoryExtractionBasis;
  source?: string;
  period?: string;
  date?: string;
  sourceType: MemorySourceType;
  sourceStartAt?: number;
  sourceEndAt?: number;
  confirmationLevel: MemoryConfirmationLevel;
  sourceTraceMode: MemorySourceTraceMode;
  rememberedReason?: string;
  lastSurfacedAt?: number;
  surfaceSuppressedUntil?: number;
  surfaceMutedAt?: number;
  surfaceCount?: number;
  createdAt: number;
  updatedAt: number;
};

export type MemoryDraft = Omit<
  MemoryEntry,
  | 'chatSummaryCorrection'
  | 'id'
  | 'createdAt'
  | 'updatedAt'
  | 'activationCount'
  | 'lastActiveAt'
  | 'tier'
  | 'semanticType'
  | 'stability'
  | 'confirmationLevel'
  | 'sourceTraceMode'
  | 'atomicKind'
  | 'extractionBasis'
> & {
  activationCount?: number;
  atomicKind?: MemoryAtomicKind;
  extractionBasis?: MemoryExtractionBasis;
  lastActiveAt?: number;
  tier?: MemoryTier;
  semanticType?: MemorySemanticType;
  stability?: number;
};

export type MemoryComment = {
  id: string;
  memoryId: string;
  content: string;
  sourceType: MemoryCommentSourceType;
  kind: MemoryCommentKind;
  author: string;
  valence?: number;
  arousal?: number;
  source?: string;
  createdAt: number;
};

export type MemoryEdge = {
  id: string;
  sourceId: string;
  targetId: string;
  relationType: MemoryRelationType;
  confidence: number;
  reason: string;
  createdAt: number;
};

export type EventThread = {
  id: string;
  title: string;
  memoryIds: string[];
  firstAt: number;
  lastAt: number;
  eventStartAt?: number;
  eventEndAt?: number;
  savedAt: number;
  updatedAt: number;
  summary: string;
  latestText: string;
  manual?: boolean;
};

export type TimelineThreadOverride = {
  id: string;
  title?: string;
  hidden: boolean;
  manual: boolean;
  createdAt: number;
  updatedAt: number;
};

export type TimelineMemberOverride = {
  threadId: string;
  memoryId: string;
  included: boolean;
  position: number;
};

export type MemoryRecallItem = {
  memory: MemoryEntry;
  reason: MemoryRecallReason;
  latestComment?: MemoryComment;
  commentsChecked?: boolean;
  score?: number;
  baseRankScore?: number;
  relevanceTier?: 'direct' | 'context' | 'semantic' | 'weak';
  modelRanked?: boolean;
  sources?: MemoryRecallSource[];
  recallReasons?: string[];
};

export type MemoryRecallFeedbackKind = 'irrelevant' | 'corrected' | 'outdated' | 'confirmed';

export type MemoryRecallFeedback = {
  id: string;
  memoryId: string;
  query: string;
  kind: MemoryRecallFeedbackKind;
  reason: MemoryRecallReason;
  sources: MemoryRecallSource[];
  score?: number;
  createdAt: number;
};

export type MemoryRecallQualityAdjustments = {
  boosts: Map<string, number>;
  penalties: Map<string, number>;
  tags: Map<string, string[]>;
};

export type MemoryRecallResult = {
  context: string;
  items: MemoryRecallItem[];
  backgroundCandidates?: MemoryRecallItem[];
};

export type MemoryTextCandidateScore = {
  fts: number;
  cjk: number;
  hintFts?: number;
  hintCjk?: number;
};

export type MemoryQuery = {
  currentOnly?: boolean;
  anchorOnly?: boolean;
  archivedOnly?: boolean;
  date?: Date;
  domain?: MemoryDomain;
  includeArchived?: boolean;
  search?: string;
  type?: MemoryType;
  undigestedOnly?: boolean;
};

export type MemoryCreateOptions = {
  confirmedEpisodeSummary?: { content: string; draftHash: string; targetSource?: string };
  togetherWalkedBinding?: TogetherWalkedMemoryBinding;
  readingReview?: ReadingMemoryReview;
  conversationReview?: import('../memoryEpisodeReview').ContinuationReview;
  expectedEditableHash?: string;
  writeIntent?: 'correction' | 'update';
  ingestionExpectedCandidate?: { reviewId: string; editableHash: string };
  beforeUpdateComment?: Pick<MemoryComment, 'content' | 'sourceType' | 'kind' | 'author'> & Pick<Partial<MemoryComment>, 'source'>;
  correctionFeedbackQuery?: string;
  postMetadata?: PostMetadata;
  postExpectedUpdatedAt?: number;
  understandingExpectedTargetHash?: string;
  understandingReviewed?: boolean;
  weeklyExpectedTargetHash?: string;
  continuationAi?: {
    apiKey: string;
    connection: import('../../ai/types').AiConnection;
  };
  confirmationLevel?: MemoryConfirmationLevel;
  dataEpoch?: number | null;
  ingestionResolutions?: MemoryIngestionItemRef[];
  requirePendingIngestion?: boolean;
  sourceRefs?: MemorySourceRefInput[];
  sourceTraceMode?: MemorySourceTraceMode;
  lifecycleActor?: MemoryLifecycleActor;
  lifecycleEventType?: Extract<MemoryLifecycleEventType, 'confirmed' | 'corrected' | 'edited' | 'organized' | 'state_changed'>;
  lifecycleOperationId?: string;
  lifecycleReasonCode?: string;
};

export type MemoryArchiveOutcome = 'archived' | 'already_archived' | 'not_found';
export type MemoryRestoreOutcome = 'restored' | 'already_active' | 'not_found';
export type MemoryHardDeleteOutcome = 'deleted' | 'active_memory' | 'not_found';
export type MemoryMergeUndoOutcome =
  | 'restored_both'
  | 'restored_source_preserved_target'
  | 'restored_source_target_missing'
  | 'already_undone'
  | 'not_merge_archive'
  | 'retry_latest';

export type MemoryDeduplicationApplyOptions = {
  actorLevel?: MemoryConfirmationLevel;
  expectedSourceVersion?: string;
  expectedTargetVersion?: string;
  mode: 'merge' | 'update';
  mergedContent?: string;
  reason?: string;
};

export type MemoryDeduplicationApplyResult = {
  outcome: MemoryDeduplicationOutcome;
  sourceId: string;
  targetId: string;
};

export type MemoryRow = {
  chat_summary_correction_json?: string | null;
  understanding_subject?: string | null;
  understanding_basis_json?: string | null;
  weekly_context_basis_json?: string | null;
  id: string;
  title: string | null;
  content: string;
  domain: string | null;
  tags_json: string;
  recall_cues_json: string | null;
  importance: number;
  valence: number;
  arousal: number;
  pinned: number;
  anchor: number | null;
  anchor_kind: string | null;
  type: string | null;
  tier: string | null;
  semantic_type: string | null;
  stability: number | null;
  resolved: number | null;
  digested: number | null;
  activation_count: number | null;
  last_active_at: number | null;
  stats_semantics_version?: number | null;
  last_mentioned_at?: number | null;
  confidence: number | null;
  model_valence: number | null;
  protected: number | null;
  archived_at: number | null;
  archive_reason: string | null;
  atomic_kind: string | null;
  event_at: number | null;
  event_start_at: number | null;
  event_end_at: number | null;
  event_time_precision: string | null;
  event_time_basis: string | null;
  event_time_source_message_id: string | null;
  event_time_expression: string | null;
  extraction_basis: string | null;
  source: string | null;
  period: string | null;
  date: string | null;
  source_type: MemorySourceType;
  source_start_at: number | null;
  source_end_at: number | null;
  confirmation_level: string | null;
  source_trace_mode: string | null;
  remembered_reason: string | null;
  last_surfaced_at: number | null;
  surface_suppressed_until: number | null;
  surface_muted_at: number | null;
  surface_count: number | null;
  created_at: number;
  updated_at: number;
};

export type SourceRefRow = {
  memory_id: string;
  session_id: string;
  message_id: string;
  role: string;
  message_created_at: number;
  relation: string;
  excerpt: string | null;
  created_at: number;
};

export type CommentRow = {
  id: string;
  memory_id: string;
  content: string;
  source_type: MemoryCommentSourceType;
  kind: MemoryCommentKind | null;
  author: string | null;
  valence: number | null;
  arousal: number | null;
  source: string | null;
  created_at: number;
};

export type EdgeRow = {
  id: string;
  source_id: string;
  target_id: string;
  relation_type: MemoryRelationType | string;
  confidence: number;
  reason: string | null;
  created_at: number;
};

export type RecallFeedbackRow = {
  id: string;
  memory_id: string;
  query: string;
  kind: MemoryRecallFeedbackKind;
  reason: MemoryRecallReason | null;
  sources_json: string | null;
  score: number | null;
  created_at: number;
};

