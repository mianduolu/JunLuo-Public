// Keyword/vector candidate search, recall assembly and introspection.
import { withMemoryDatabaseReadContext, type MemoryDatabaseReadContext } from '../memoryDatabaseWrites';
import { createMemoryMaterialPreparation, currentMemoryComments, type MemoryMaterialPreparation } from '../memoryCurrentMaterials';
import { loadMemoryRerankerSettings, skipMemoryReranking, rerankMemoryCandidates } from '../memoryReranker';
import { cjkBigrams, countCjkBigramMatches, queryTerms, rankMemoryEntriesForRecall, rankMemoryEntriesForSearch, scoreMemoryForRecall, compareMemoryRecallRanks } from '../memoryRecallScoring';
import { isBaiyunPostMemory } from '../../posts/baiyunPostContract';
import { type MemoryRelationType, type MemoryEntry, type MemoryComment, type MemoryRecallItem, type MemoryRecallResult, type MemoryTextCandidateScore, type MemoryCreateOptions } from './types';
import { deriveMemoryTitle, isWhisperMemory, isTimelineEligibleMemory, memoryDatabaseRuntime } from './shared';
import { getMemoryDatabase } from './database';
import { loadMemories, filterCurrentMemories } from './query';
import { createMemory } from './mutation';
import { loadMemoryComments } from './comments';
import { getRecallQualityAdjustmentMap } from './feedback';
import { loadRelatedMemoryMatches } from './graph';
import { runMemoryMaintenance } from './maintenance';

function escapeFtsTerm(term: string) {
  return `"${term.replace(/"/g, '""')}"`;
}

export async function searchMemoryTextCandidates(
  query: string,
  limit = 30,
  scope: 'active' | 'archived' | 'all' = 'active',
  memoriesSnapshot?: readonly MemoryEntry[],
  materialPreparation?: MemoryMaterialPreparation,
  readContext?: MemoryDatabaseReadContext,
) {
  const database = withMemoryDatabaseReadContext(await getMemoryDatabase(), readContext);
  const candidates = memoriesSnapshot ?? await loadMemories({ includeArchived: true }, readContext);
  const currentIds = new Set((await (materialPreparation?.hasCandidateSnapshot()
    ? materialPreparation.filterCandidateSnapshots(candidates)
    : filterCurrentMemories(database, candidates))).map(memory => memory.id));
  const terms = queryTerms(query);
  const scores = new Map<string, { fts: number; cjk: number }>();
  const typeClause = scope === 'archived'
    ? "memory.type = 'archived'"
    : scope === 'all' ? '1 = 1' : "memory.type != 'archived'";

  if (memoryDatabaseRuntime.ftsAvailable && terms.length) {
    try {
      const expression = terms.map(escapeFtsTerm).join(' OR ');
      const rows = await database.getAllAsync<{ memory_id: string; rank: number }>(
        `SELECT memory_fts.memory_id, bm25(memory_fts, 0.0, 5.0, 2.0, 2.5, 2.0, 2.5) AS rank
         FROM memory_fts
         JOIN memories memory ON memory.id = memory_fts.memory_id
         WHERE memory_fts MATCH ? AND ${typeClause}
         ORDER BY rank
         LIMIT ?`,
        expression,
        limit,
      );
      const best = Math.max(1, rows.length);
      rows.forEach((row, index) => {
        scores.set(row.memory_id, { fts: 1 - index / (best + 1), cjk: 0 });
      });
    } catch (error) {
      if (readContext?.signal?.aborted || error instanceof Error && error.name === 'AbortError') throw error;
      memoryDatabaseRuntime.ftsAvailable = false;
      memoryDatabaseRuntime.ftsLastError = error instanceof Error ? error.message : String(error);
    }
  }

  const queryGrams = cjkBigrams(query);
  if (queryGrams.size) {
    const memories = memoriesSnapshot
      ? memoriesSnapshot.filter((memory) => (
        scope === 'archived' ? memory.type === 'archived' : scope === 'all' || memory.type !== 'archived'
      ))
      : await loadMemories(scope === 'archived'
        ? { archivedOnly: true }
        : scope === 'all' ? { includeArchived: true } : {}, readContext);
    memories.forEach((memory) => {
      const searchable = `${memory.title} ${memory.content} ${memory.domain} ${memory.tags.join(' ')} ${memory.recallCues.join(' ')}`;
      const overlap = countCjkBigramMatches(searchable, queryGrams);
      const cjk = overlap / queryGrams.size;
      if (cjk >= 0.18) {
        const current = scores.get(memory.id) ?? { fts: 0, cjk: 0 };
        scores.set(memory.id, { ...current, cjk });
      }
    });
  }

  return new Map(
    Array.from(scores.entries())
      .filter(([id]) => currentIds.has(id))
      .sort((left, right) => Math.max(right[1].fts, right[1].cjk) - Math.max(left[1].fts, left[1].cjk))
      .slice(0, limit),
  );
}

export async function getMemoryRetrievalDiagnostics() {
  const database = await getMemoryDatabase();
  const { hasCurrentEmbedding, isEmbeddingEligible, loadEmbeddingSettingsSnapshot } = await import('../memoryEmbedding');
  const [settings, memories] = await Promise.all([loadEmbeddingSettingsSnapshot(), loadMemories({ currentOnly: true })]);
  const rows = await database.getAllAsync<{ memory_id: string; model: string; content_hash: string; embedding_json: string }>(
    "SELECT memory_id, model, content_hash, embedding_json FROM memory_embeddings WHERE target_kind = 'memory' AND model = ?", settings.model,
  );
  const indexed = new Map(rows.map(row => [row.memory_id, row]));
  const eligible = memories.filter(isEmbeddingEligible);
  return {
    ftsAvailable: memoryDatabaseRuntime.ftsAvailable,
    ftsError: memoryDatabaseRuntime.ftsLastError,
    memoryCount: eligible.length,
    vectorIndexedCount: eligible.filter(memory => hasCurrentEmbedding(memory, indexed.get(memory.id), settings)).length,
    candidatePoolSize: 30,
  };
}
const CORE_TEXT_EVIDENCE_THRESHOLD = 0.12;
const STRONG_RELATED_EDGE_TYPES: MemoryRelationType[] = ['promises', 'contradicts', 'updates', 'causes', 'blocks'];

function recallReasonsForItem(item: Pick<MemoryRecallItem, 'memory' | 'reason' | 'sources'>) {
  const reasons = new Set<string>();
  if (item.reason === 'quiet_context') reasons.add('quiet_context');
  if (item.reason === 'suggested_mention') reasons.add('suggested_mention');
  if (item.reason === 'related') reasons.add('related_edge');
  if (item.reason === 'pinned' || item.memory.pinned || item.memory.protected) reasons.add('pinned');
  if (item.memory.anchor) reasons.add('anchor_coordinate');
  item.sources?.forEach((source) => {
    if (source === 'vector') reasons.add('vector_match');
    if (source === 'fts' || source === 'cjk') reasons.add('keyword_match');
    if (source === 'bridge') reasons.add('bridge_match');
    if (source === 'related') reasons.add('related_edge');
  });
  if (item.memory.arousal >= 0.7) reasons.add('high_arousal');
  if (item.memory.activationCount > 0 && item.memory.lastActiveAt > 0
    && Date.now() - item.memory.lastActiveAt > 14 * 86400000) reasons.add('stale_but_important');
  if (item.memory.surfaceMutedAt) reasons.add('surface_muted');
  return Array.from(reasons);
}

export async function searchMemoryScreenEntries(
  query: string,
  options: { semanticScores: Map<string, number>; textScores?: Map<string, MemoryTextCandidateScore>; archivedOnly?: boolean },
) {
  const memories = await loadMemories({ currentOnly: true,
    archivedOnly: options.archivedOnly, includeArchived: options.archivedOnly });
  return rankMemoryEntriesForSearch(memories.filter(memory => memory.type !== 'feel'
    && !isWhisperMemory(memory) && !isBaiyunPostMemory(memory)), query, options);
}

export async function searchMemories(
  query: string,
  options: {
    materialPreparation?: MemoryMaterialPreparation;
    feedbackBoosts?: Map<string, number>;
    feedbackPenalties?: Map<string, number>;
    limit?: number;
    includeArchived?: boolean;
    archivedOnly?: boolean;
    semanticScores?: Map<string, number>;
    textScores?: Map<string, MemoryTextCandidateScore>;
    memories?: readonly MemoryEntry[];
  } = {},
) {
  const memories = options.memories
    ? options.memories.filter((memory) => (
      options.archivedOnly ? memory.type === 'archived' : options.includeArchived || memory.type !== 'archived'
    ))
    : await loadMemories({
      archivedOnly: options.archivedOnly,
      includeArchived: options.includeArchived,
    });
  const scored = rankMemoryEntriesForRecall(
    (options.materialPreparation ? await options.materialPreparation.filterCandidateSnapshots(memories)
      : await filterCurrentMemories(await getMemoryDatabase(), memories)).filter((memory) => memory.type !== 'feel'),
    query,
    {
      feedbackBoosts: options.feedbackBoosts,
      feedbackPenalties: options.feedbackPenalties,
      limit: options.limit ?? 30,
      semanticScores: options.semanticScores,
      textScores: options.textScores,
    },
  );

  return scored.map((item) => ({
    memory: item.memory,
    reason: item.tier === 'direct'
      ? 'direct' as const
      : item.tier === 'context'
        ? 'context' as const
        : item.tier === 'semantic'
          ? 'semantic' as const
          : 'text' as const,
    score: item.score,
    baseRankScore: item.baseRankScore,
    relevanceTier: item.tier,
    sources: item.sources,
  }));
}

async function withLatestComments(items: MemoryRecallItem[]) {
  return Promise.all(
    items.map(async (item) => {
      const comments = currentMemoryComments(item.memory, await loadMemoryComments(item.memory.id));
      const latestComment = comments.find((comment) => comment.kind === 'dehydration') ?? comments[0];
      return { ...item, latestComment, commentsChecked: true };
    }),
  );
}

function formatMemoryRecallContent(memory: MemoryEntry, latestComment?: MemoryComment) {
  if (latestComment?.kind !== 'dehydration') {
    return memory.content;
  }
  return `压缩年轮（旧记忆核心，不是新事件）：${latestComment.content}\n  原始记忆仍保留，以上摘要只用于帮助回想重点。`;
}

function formatMemoryRecallComment(latestComment?: MemoryComment) {
  if (!latestComment || latestComment.kind === 'dehydration') return '';
  return `\n  后来补记：${latestComment.content}`;
}

export function formatMemoryRecallItemsContext(items: readonly MemoryRecallItem[]) {
  return items.map(({ memory, latestComment, reason }) => (
    `- [${reason}] ${formatMemoryRecallContent(memory, latestComment)}${memory.tags.length ? ` [标签: ${memory.tags.join('、')}]` : ''}`
    + formatMemoryRecallComment(latestComment)
  )).join('\n');
}

function memoryDiversitySimilarity(leftTerms: ReadonlySet<string>, rightTerms: ReadonlySet<string>) {
  if (!leftTerms.size || !rightTerms.size) return 0;
  let overlap = 0;
  leftTerms.forEach((term) => {
    if (rightTerms.has(term)) overlap += 1;
  });
  return overlap / Math.min(leftTerms.size, rightTerms.size);
}

function diversifyRecall(items: MemoryRecallItem[], limit: number) {
  const terms = new Map<MemoryEntry, Set<string>>();
  const termsFor = (memory: MemoryEntry) => {
    let value = terms.get(memory);
    if (!value) {
      value = cjkBigrams(`${memory.title}${memory.content}${memory.tags.join('')}${memory.recallCues.join('')}`);
      terms.set(memory, value);
    }
    return value;
  };
  const selected: MemoryRecallItem[] = [];
  const deferred: MemoryRecallItem[] = [];
  items.forEach((item) => {
    const duplicate = selected.some((existing) => memoryDiversitySimilarity(termsFor(existing.memory), termsFor(item.memory)) >= 0.82);
    (duplicate ? deferred : selected).push(item);
  });
  return [...selected, ...deferred].slice(0, limit);
}

export function isMemoryRecallEligible(memory: MemoryEntry) {
  return memory.type !== 'archived' && memory.type !== 'feel';
}

export async function refreshMemoryRecallItems(items: readonly MemoryRecallItem[], query: string,
  preparation: MemoryMaterialPreparation) {
  const current = await preparation.refresh(items.map(item => item.memory), isMemoryRecallEligible);
  return selectRefreshedMemoryRecallItems(items, query, preparation, current);
}

/** Score the batch just read by the caller without starting a second storage pass. */
export function selectRefreshedMemoryRecallItems(items: readonly MemoryRecallItem[], query: string,
  preparation: MemoryMaterialPreparation, current: readonly MemoryEntry[], options: { requireRelevant?: boolean } = {}) {
  const originals = new Map(items.map(item => [item.memory.id, item]));
  const result = current.flatMap(memory => {
    const old = originals.get(memory.id);
    if (!old) return [];
    // A mute-only change doesn't invalidate already-admitted text/vector evidence.
    // Empty/background-only admission still passes the local mute gate.
    const keepEvidence = preparation.wasOnlySurfaceMuteRefreshed?.(memory.id)
      && !!query.trim() && old.relevanceTier !== undefined && old.relevanceTier !== 'weak';
    const local = preparation.wasRefreshed(memory.id) && !keepEvidence ? scoreMemoryForRecall(memory, query, {}, Date.now()) : undefined;
    if (local && !local.admitted) return [];
    if (options.requireRelevant && (local ? local.tier === 'weak' : old.relevanceTier === undefined || old.relevanceTier === 'weak')) return [];
    const comments = preparation.commentsFor(memory.id);
    return [{ ...old, memory, commentsChecked: true,
      latestComment: comments.find(comment => comment.kind === 'dehydration') ?? comments[0],
      ...(local ? { score: local.score, baseRankScore: local.baseRankScore, relevanceTier: local.tier, sources: local.sources, reason: 'text' as const,
        recallReasons: undefined } : {}),
    }];
  });
  return !items.some(item => item.modelRanked) && result.some(item => preparation.wasRefreshed(item.memory.id))
    ? result.sort(compareMemoryRecallRanks) : result;
}

export async function buildMemoryRecall(
  currentMessage: string,
  options: {
    allowRerank?: boolean;
    diagnosticParentToken?: number;
    semanticScores?: Map<string, number>;
    textScores?: Map<string, MemoryTextCandidateScore>;
    maxResults?: number;
    touch?: boolean;
    memories?: readonly MemoryEntry[];
    signal?: AbortSignal;
    materialPreparation?: MemoryMaterialPreparation;
    collectBackgroundCandidates?: boolean;
  } = {},
): Promise<MemoryRecallResult> {
  const preparation = options.materialPreparation ?? createMemoryMaterialPreparation({ signal: options.signal });
  const readContext = { signal: options.signal };
  preparation.assertCurrent(options.signal);
  const sourceMemories = options.memories
    ? options.memories.filter((memory) => memory.type !== 'archived')
    : await loadMemories({}, readContext);
  const memories = await preparation.filterCandidateSnapshots(sourceMemories);
  preparation.assertCurrent(options.signal);
  const selectedIds = new Set<string>();
  const now = Date.now();
  const qualityAdjustments = await getRecallQualityAdjustmentMap(currentMessage, { now }, readContext);
  preparation.assertCurrent(options.signal);
  const pinned = memories
    .filter((memory) => memory.pinned || memory.protected)
    .map((memory) => scoreMemoryForRecall(memory, currentMessage, {
      ...options,
      feedbackBoosts: qualityAdjustments.boosts,
      feedbackPenalties: qualityAdjustments.penalties,
    }, now))
    .filter((item) => item.admitted)
    .sort(compareMemoryRecallRanks)
    .slice(0, 2)
    .map(({ memory, score, baseRankScore, tier, sources }) => ({
      memory,
      reason: 'pinned' as const,
      score,
      baseRankScore,
      relevanceTier: tier,
      sources: sources.includes('pinned') ? sources : [...sources, 'pinned' as const],
    }));
  pinned.forEach(({ memory }) => selectedIds.add(memory.id));

  const searched = await searchMemories(currentMessage, {
    materialPreparation: preparation,
    feedbackBoosts: qualityAdjustments.boosts,
    feedbackPenalties: qualityAdjustments.penalties,
    limit: 30,
    semanticScores: options.semanticScores,
    textScores: options.textScores,
    memories,
  });
  const dynamic = searched
    .filter(({ memory }) => !selectedIds.has(memory.id))
    .slice(0, 20);
  dynamic.forEach(({ memory }) => selectedIds.add(memory.id));

  preparation.assertCurrent(options.signal);
  const related = (await loadRelatedMemoryMatches(dynamic.slice(0, 10).map(({ memory }) => memory.id), { minConfidence: 0.58, limitPerSource: 1 }, readContext))
    .filter(({ memory }) => !selectedIds.has(memory.id))
    .map(({ edge, memory }) => ({
      edge,
      scored: scoreMemoryForRecall(memory, currentMessage, {
        ...options,
        feedbackBoosts: qualityAdjustments.boosts,
        feedbackPenalties: qualityAdjustments.penalties,
        related: true,
      }, now),
    }))
    .filter(({ edge, scored }) => {
      const strongEdge = STRONG_RELATED_EDGE_TYPES.includes(edge.relationType) && edge.confidence >= 0.65;
      return scored.admitted && (strongEdge || scored.evidenceScore >= CORE_TEXT_EVIDENCE_THRESHOLD);
    })
    .sort((left, right) => compareMemoryRecallRanks(left.scored, right.scored))
    .slice(0, 3)
    .map(({ scored: { memory, score, baseRankScore, tier, sources } }) => ({
      memory,
      reason: 'related' as const,
      score,
      baseRankScore,
      relevanceTier: tier,
      sources: sources.includes('related') ? sources : [...sources, 'related' as const],
    }));
  related.forEach(({ memory }) => selectedIds.add(memory.id));
  preparation.assertCurrent(options.signal);

  const maxResults = Math.max(4, Math.min(8, options.maxResults ?? 6));
  const candidateLimit = Math.max(maxResults, 12);
  const rerankerSettings = options.allowRerank === false ? undefined : await loadMemoryRerankerSettings();
  if (options.signal?.aborted) throw Object.assign(new Error('memory-recall-cancelled'), { name: 'AbortError' });
  const localCandidates = await refreshMemoryRecallItems(diversifyRecall([...pinned, ...dynamic, ...related].sort(compareMemoryRecallRanks), candidateLimit), currentMessage, preparation);
  if (options.signal?.aborted) throw Object.assign(new Error('memory-recall-cancelled'), { name: 'AbortError' });
  const synchronousSkip = options.allowRerank === false || skipMemoryReranking(rerankerSettings!, localCandidates.length);
  const reranked = synchronousSkip
    ? { items: localCandidates, used: false }
    : await rerankMemoryCandidates(currentMessage, localCandidates, maxResults, options.signal, rerankerSettings);
  if (reranked.used) reranked.items = reranked.items.map(item => ({ ...item, modelRanked: true }));
  if (options.signal?.aborted) throw Object.assign(new Error('memory-recall-cancelled'), { name: 'AbortError' });
  // Read settings before the candidate check, so a skipped rerank stays synchronous.
  // An awaited rerank still needs a reread after it returns (including fallback).
  const reuseCandidates = preparation.hasCandidateSnapshot();
  if (!synchronousSkip || !reuseCandidates) {
    reranked.items = await refreshMemoryRecallItems(reranked.items, currentMessage, preparation);
  }
  const selected = reranked.used ? reranked.items : diversifyRecall(reranked.items, maxResults);
  const recalled = (reuseCandidates ? selected
    : await refreshMemoryRecallItems(selected, currentMessage, preparation)).map((item) => ({
    ...item,
    recallReasons: Array.from(new Set([
      ...(item.recallReasons ?? recallReasonsForItem(item)),
      ...(qualityAdjustments.tags.get(item.memory.id) ?? []),
    ])),
  }));
  if (options.signal?.aborted) throw Object.assign(new Error('memory-recall-cancelled'), { name: 'AbortError' });
  if (options.touch !== false) {
    if (Date.now() - memoryDatabaseRuntime.lastMaintenanceAt > 24 * 60 * 60 * 1000) {
      memoryDatabaseRuntime.lastMaintenanceAt = Date.now();
      void runMemoryMaintenance(options.diagnosticParentToken).catch(() => {
        memoryDatabaseRuntime.lastMaintenanceAt = 0;
      });
    }
  }

  return {
    context: formatMemoryRecallItemsContext(recalled),
    items: recalled,
    ...(options.collectBackgroundCandidates ? { backgroundCandidates: localCandidates.filter(item => item.relevanceTier !== undefined && item.relevanceTier !== 'weak') } : {}),
  };
}

export async function buildMemoryContext(currentMessage: string) {
  return (await buildMemoryRecall(currentMessage)).context;
}

export async function buildMemoryIntrospection() {
  const memories = await loadMemories({ currentOnly: true });
  const recent = memories
    .filter((memory) => isTimelineEligibleMemory(memory))
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, 10);
  const undigested = recent.filter((memory) => !memory.digested).slice(0, 5);
  const oldEcho = memories
    .filter((memory) => isTimelineEligibleMemory(memory) && !memory.surfaceMutedAt)
    .sort((left, right) => left.lastActiveAt - right.lastActiveAt)[0];
  return {
    recent,
    undigested,
    oldEcho,
    prompt: [
      '最近可以回看的记忆：',
      ...recent.map((memory) => `- ${memory.title}: ${memory.content}`),
      undigested.length ? '\n还没有消化的记忆：' : '',
      ...undigested.map((memory) => `- ${memory.title}`),
      oldEcho ? `\n旧回声：${oldEcho.title}: ${oldEcho.content}` : '',
    ].filter(Boolean).join('\n'),
  };
}

export async function createWhisperMemory(
  {
    content,
    source = 'assistant-life',
    valence = 0.5,
    arousal = 0.3,
  }: {
    content: string;
    source?: string;
    valence?: number;
    arousal?: number;
  },
  options: Pick<MemoryCreateOptions, 'dataEpoch'> = {},
) {
  const trimmed = content.trim();
  if (!trimmed) return null;
  return createMemory({
    title: deriveMemoryTitle(trimmed),
    content: trimmed,
    domain: '相处',
    tags: ['whisper', '碎碎念', '白云动态'],
    recallCues: ['小仓鼠', '近况', '白云小姐想起'],
    importance: 5,
    valence,
    arousal,
    pinned: false,
    anchor: false,
    type: 'feel',
    resolved: false,
    digested: true,
    protected: false,
    sourceType: 'automatic',
    source,
    period: 'whisper',
  }, options);
}

export async function loadWhisperMemories(limit = 8) {
  const memories = await loadMemories({ includeArchived: false, type: 'feel' });
  return memories
    .filter(isWhisperMemory)
    .sort((left, right) => right.createdAt - left.createdAt)
    .slice(0, limit);
}
