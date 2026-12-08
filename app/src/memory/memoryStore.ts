// Aggregation entry point for the memory store. Implementation lives in ./store.
export type { TogetherWalkedMemoryLink } from './togetherWalkedMemory';
export type {
  MemoryConfirmationLevel,
  MemorySourceRef,
  MemorySourceRefInput,
  MemorySourceRelation,
  MemorySourceTraceMode,
} from './memorySourceRefs';
export type {
  MemoryAtomicKind,
  MemoryEventTime,
  MemoryEventTimeBasis,
  MemoryEventTimePrecision,
  MemoryExtractionBasis,
} from './memoryAtomicity';
export type { MemoryIngestionItemRef } from './memoryIngestionLedger';
export type {
  MemoryLifecycleActor,
  MemoryLifecycleEvent,
  MemoryLifecycleEventType,
  MemoryMergeRecoverySnapshot,
} from './memoryLifecycle';
export { buildMemoryLifecycleSummary } from './memoryLifecycle';

export {
  MEMORY_ANCHOR_KINDS,
  MEMORY_DOMAINS,
  MEMORY_RELATION_TYPES,
} from './store/types';

export type {
  EventThread,
  MemoryAnchorKind,
  MemoryArchiveOutcome,
  MemoryComment,
  MemoryCommentKind,
  MemoryCommentSourceType,
  MemoryCreateOptions,
  MemoryDeduplicationApplyOptions,
  MemoryDeduplicationApplyResult,
  MemoryDomain,
  MemoryDraft,
  MemoryEdge,
  MemoryEntry,
  MemoryHardDeleteOutcome,
  MemoryMergeUndoOutcome,
  MemoryQuery,
  MemoryRecallFeedback,
  MemoryRecallFeedbackKind,
  MemoryRecallItem,
  MemoryRecallQualityAdjustments,
  MemoryRecallReason,
  MemoryRecallResult,
  MemoryRelationType,
  MemoryRestoreOutcome,
  MemorySemanticType,
  MemorySourceType,
  MemoryTextCandidateScore,
  MemoryTier,
  MemoryType,
  TimelineMemberOverride,
  TimelineThreadOverride,
} from './store/types';

export {
  clampNumber,
  commentFromRow,
  deriveMemoryTitle,
  isDailyImpressionMemory,
  isTimelineEligibleMemory,
  isWhisperMemory,
  memoryFromRow,
  normalizeMemoryAnchorKind,
  normalizeMemoryConfirmationLevel,
  normalizeMemoryDomain,
  normalizeMemorySemanticType,
  normalizeMemorySourceTraceMode,
  normalizeMemoryTier,
  normalizeMemoryType,
  normalizeRecallFeedbackKind,
  normalizeRelationType,
  promoteMemoryConfirmationLevel,
} from './store/shared';

export {
  MEMORY_DATABASE_DIAGNOSTIC_SOURCES,
  closeMemoryDatabaseForMaintenance,
  compactMemoryDatabaseForMaintenance,
  exportMemoryDatabase,
  getMemoryDatabase,
  importMemoryDatabase,
} from './store/database';

export type {
  MemoryDatabaseDiagnosticSource,
} from './store/database';

export {
  filterCurrentMemories,
  isCurrentMemory,
  loadActiveMemoriesCoveringDirectSourceRefs,
  loadDerivedMemorySourceRefs,
  loadMemories,
  loadMemory,
  loadMemoryBySource,
  loadMemoryLifecycleEvents,
  loadMemoryMaterialBatch,
  loadMemorySourcePage,
  loadMemorySourceRefs,
  loadTogetherWalkedMemoryLinks,
} from './store/query';

export {
  createMemory,
  replaceMemorySourceRefs,
  setMemoryConfirmationLevel,
  updateMemory,
} from './store/mutation';

export {
  archiveMemory,
  deleteGeneratedMemoriesForSourceRange,
  deleteMemory,
  hardDeleteMemory,
  restoreMemory,
  touchMemory,
  updateMemoryReliabilityState,
  updateMemoryState,
  updateMemorySurfacingState,
} from './store/state';

export {
  applyMemoryDeduplication,
  loadActiveMemoryMergeRecovery,
  mergeMemoryInto,
  undoMemoryMerge,
} from './store/ledger';

export {
  createMemoryComment,
  deleteMemoryComment,
  hasMemoryCommentSource,
  loadMemoryComments,
} from './store/comments';

export {
  createMemoryRecallFeedback,
  getRecallFeedbackPenaltyMap,
  getRecallQualityAdjustmentMap,
  loadRecentRecallFeedback,
} from './store/feedback';

export {
  createManualTimeline,
  createMemoryEdge,
  deleteMemoryEdge,
  loadAllMemoryEdges,
  loadMemoryGraphLinks,
  loadRelatedMemories,
  loadRelatedMemoryEdges,
  loadRelatedMemoryMatches,
  loadTimelineOverrides,
  reverseMemoryEdge,
  setTimelineHidden,
  setTimelineMemoryIncluded,
  updateMemoryEdge,
  updateTimelineTitle,
} from './store/graph';

export {
  calculateDecayScore,
  runMemoryMaintenance,
} from './store/maintenance';

export {
  buildMemoryContext,
  buildMemoryIntrospection,
  buildMemoryRecall,
  createWhisperMemory,
  formatMemoryRecallItemsContext,
  getMemoryRetrievalDiagnostics,
  isMemoryRecallEligible,
  loadWhisperMemories,
  refreshMemoryRecallItems,
  searchMemories,
  searchMemoryScreenEntries,
  searchMemoryTextCandidates,
  selectRefreshedMemoryRecallItems,
} from './store/search';
