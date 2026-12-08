// Read paths: memory loading, current-basis checks and lifecycle history.
import * as SQLite from 'expo-sqlite';
import { withMemoryDatabaseReadContext, type MemoryDatabaseReadContext } from '../memoryDatabaseWrites';
import { type PostMemoryReadOptions } from '../../posts/baiyunPostMemorySource';
import { filterCurrentWeeklyMemories, getWeeklyContextStatus, weeklyTargetHash } from '../memoryWeeklyBasis';
import { getUnderstandingStatus, isUnderstandingMemory } from '../memoryUnderstanding';
import { loadMemoryLifecycleEventsWithDatabase } from '../memoryLifecycle';
import { resolveTogetherWalkedMemoryLink, togetherWalkedMemorySource, type TogetherWalkedMemoryLink, type TogetherWalkedMemoryTarget } from '../togetherWalkedMemory';
import { type MemorySourceRef, type MemorySourceRefInput } from '../memorySourceRefs';
import { type MemoryEntry, type MemoryComment, type MemoryQuery, type MemoryRow, type SourceRefRow, type CommentRow } from './types';
import { memoryFromRow, sourceRefFromRow, commentFromRow } from './shared';
import { getMemoryDatabase } from './database';

export async function loadMemories(query: MemoryQuery = {}, readContext?: MemoryDatabaseReadContext) {
  const database = withMemoryDatabaseReadContext(await getMemoryDatabase(), readContext);
  const rows = await database.getAllAsync<MemoryRow>(
    'SELECT * FROM memories ORDER BY pinned DESC, anchor DESC, importance DESC, updated_at DESC',
  );
  const search = query.search?.trim().toLowerCase();
  const dateStart = query.date ? new Date(query.date.getFullYear(), query.date.getMonth(), query.date.getDate()).getTime() : 0;
  const dateEnd = query.date ? new Date(query.date.getFullYear(), query.date.getMonth(), query.date.getDate() + 1).getTime() : 0;
  const memories = rows.map(memoryFromRow).filter((memory) => {
    if (!query.includeArchived && !query.archivedOnly && memory.type === 'archived') return false;
    if (query.archivedOnly && memory.type !== 'archived') return false;
    if (query.type && memory.type !== query.type) return false;
    if (query.undigestedOnly && memory.digested) return false;
    if (query.anchorOnly && !memory.pinned && !memory.anchor) return false;
    if (query.domain && memory.domain !== query.domain) return false;
    if (query.date && (memory.createdAt < dateStart || memory.createdAt >= dateEnd)) return false;
    if (search) {
      const searchable = `${memory.title} ${memory.content} ${memory.domain} ${memory.tags.join(' ')} ${memory.recallCues.join(' ')}`.toLowerCase();
      if (!searchable.includes(search)) return false;
    }
    return true;
  });
  if (!query.currentOnly) return memories;
  const finish = readContext?.reporter?.start('basis_check');
  try { return await filterCurrentMemories(database, memories, { signal: readContext?.signal }); }
  finally { finish?.(); }
}

export async function filterCurrentMemories(database: Pick<SQLite.SQLiteDatabase, 'getFirstAsync' | 'getAllAsync'>, memories: readonly MemoryEntry[],
  postOptions: PostMemoryReadOptions = {}) {
  const { inspectPostDerivedTargets } = await import('../../posts/baiyunPostMemoryBasis');
  const postStatuses = await inspectPostDerivedTargets(database, memories.map(memory => ({ kind: 'memory' as const, id: memory.id })), postOptions);
  const weekly = await filterCurrentWeeklyMemories(database, memories.filter((_, index) => postStatuses[index].status === 'current'), postOptions);
  const reading = await (await import('../../reading/readingMemoryOrganizationSource')).currentReadingOrganizationMemoryIds(database, weekly);
  const statuses = await Promise.all(weekly.map(memory => isCurrentUnderstandingSnapshot(database, memory, postOptions)));
  return weekly.filter((memory, index) => statuses[index] && reading.has(memory.id));
}

async function isCurrentUnderstandingSnapshot(database: Pick<SQLite.SQLiteDatabase, 'getFirstAsync' | 'getAllAsync'>, memory: MemoryEntry,
  postOptions: PostMemoryReadOptions = {}) {
  if (!isUnderstandingMemory(memory)) return true;
  if (await getUnderstandingStatus(database, memory, postOptions) !== 'current') return false;
  const row = await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', memory.id);
  return !!row && weeklyTargetHash(memoryFromRow(row)) === weeklyTargetHash(memory);
}

export async function isCurrentMemory(memory: MemoryEntry, reader?: Pick<SQLite.SQLiteDatabase, 'getFirstAsync' | 'getAllAsync'>,
  postOptions: import('../../posts/baiyunPostMemorySource').PostMemoryReadOptions = {}) {
  const database = reader ?? await getMemoryDatabase();
  const row = await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', memory.id);
  if (!row) return false;
  const current = memoryFromRow(row);
  return weeklyTargetHash(current) === weeklyTargetHash(memory)
    && await (await import('../../reading/readingMemoryOrganizationSource')).isReadingOrganizationMemoryCurrent(database, current.id)
    && (await (await import('../../posts/baiyunPostMemoryBasis')).getPostDerivedStatus(database, 'memory', current.id, undefined, postOptions)).status === 'current'
    && await getWeeklyContextStatus(database, current, postOptions) === 'current'
    && await getUnderstandingStatus(database, current, postOptions) === 'current';
}

export async function loadMemory(id: string, readContext?: MemoryDatabaseReadContext) {
  const database = withMemoryDatabaseReadContext(await getMemoryDatabase(), readContext);
  const row = await database.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', id);
  return row ? memoryFromRow(row) : null;
}

/** Fresh selected material reads, not a persistent cache or a cross-store transaction. */
export async function loadMemoryMaterialBatch(memoryIds: readonly string[], readContext?: MemoryDatabaseReadContext) {
  const database = withMemoryDatabaseReadContext(await getMemoryDatabase(), readContext);
  const ids = [...new Set(memoryIds)];
  const result = new Map<string, { memory: MemoryEntry; comments: MemoryComment[]; refs: MemorySourceRef[] }>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const group = ids.slice(offset, offset + 100);
    const parameters = group.map(() => '?').join(',');
    const rows = await database.getAllAsync<MemoryRow>(`SELECT * FROM memories WHERE id IN (${parameters})`, ...group);
    const comments = await database.getAllAsync<CommentRow>(
      `SELECT * FROM memory_comments WHERE memory_id IN (${parameters}) ORDER BY created_at DESC`, ...group);
    const refs = await database.getAllAsync<SourceRefRow>(
      `SELECT * FROM memory_source_refs WHERE memory_id IN (${parameters}) ORDER BY message_created_at ASC, message_id ASC`, ...group);
    for (const row of rows) result.set(row.id, { memory: memoryFromRow(row), comments: [], refs: [] });
    for (const row of comments) result.get(row.memory_id)?.comments.push(commentFromRow(row));
    for (const row of refs) result.get(row.memory_id)?.refs.push(sourceRefFromRow(row));
  }
  return result;
}

export async function loadMemoryBySource(source: string) {
  const normalized = source.trim();
  if (!normalized) return null;
  const database = await getMemoryDatabase();
  const row = await database.getFirstAsync<MemoryRow>(
    'SELECT * FROM memories WHERE source = ? ORDER BY created_at ASC LIMIT 1',
    normalized,
  );
  return row ? memoryFromRow(row) : null;
}

export async function loadTogetherWalkedMemoryLinks(
  entries: readonly TogetherWalkedMemoryTarget[],
  reader?: Pick<SQLite.SQLiteDatabase, 'getAllAsync'>,
): Promise<Map<string, TogetherWalkedMemoryLink>> {
  const result = new Map<string, TogetherWalkedMemoryLink>();
  if (!entries.length) return result;
  const database = reader ?? await getMemoryDatabase();
  for (let start = 0; start < entries.length; start += 200) {
    const group = entries.slice(start, start + 200);
    const sources = [...new Set(group.map(entry => togetherWalkedMemorySource(entry.id)))];
    const ids = [...new Set(group.flatMap(entry => entry.memoryId ? [entry.memoryId] : []))];
    const rows = await database.getAllAsync<MemoryRow>(
      `SELECT * FROM memories WHERE source IN (${sources.map(() => '?').join(',')})${ids.length ? ` OR id IN (${ids.map(() => '?').join(',')})` : ''}`,
      ...sources, ...ids,
    );
    const records = rows.map(memoryFromRow);
    for (const entry of group) result.set(entry.id, resolveTogetherWalkedMemoryLink(entry, records));
  }
  return result;
}

export async function loadMemorySourceRefs(memoryId: string, reader?: Pick<SQLite.SQLiteDatabase, 'getAllAsync'>) {
  const database = reader ?? await getMemoryDatabase();
  const rows = await database.getAllAsync<SourceRefRow>(
    `SELECT * FROM memory_source_refs
     WHERE memory_id = ?
     ORDER BY message_created_at ASC, message_id ASC`,
    memoryId,
  );
  return rows.map(sourceRefFromRow);
}

export async function loadMemorySourcePage(source: string, activatedAt: number,
  after?: { id: string; createdAt: number }, limit = 30) {
  const database = await getMemoryDatabase();
  const rows = await database.getAllAsync<MemoryRow>(
    `SELECT * FROM memories WHERE source = ? AND created_at > ?
     AND (created_at > ? OR (created_at = ? AND id > ?))
     ORDER BY created_at ASC, id ASC LIMIT ?`,
    source, activatedAt, after?.createdAt ?? activatedAt, after?.createdAt ?? activatedAt,
    after?.id ?? '', Math.max(1, Math.min(100, Math.floor(limit))),
  );
  return rows.map(memoryFromRow);
}

export async function loadActiveMemoriesCoveringDirectSourceRefs(
  sourceRefs: MemorySourceRefInput[], database?: SQLite.SQLiteDatabase,
) {
  // A whole letter can contain separate events and multiple independently reviewed ranges.
  // Its fixed part ID alone is not proof that a candidate is already covered.
  if (sourceRefs.some(ref => ref.relation === 'direct' && ref.sessionId.startsWith('letter:'))) return [];
  const refs = Array.from(new Map(
    sourceRefs
      .filter((ref) => ref.relation === 'direct' && ref.sessionId.trim() && ref.messageId.trim())
      .map((ref) => [`${ref.sessionId}\u0000${ref.messageId}`, ref]),
  ).values()).slice(0, 80);
  if (!refs.length) return [];
  database ??= await getMemoryDatabase();
  const clauses = refs.map(() => '(memory_source_refs.session_id = ? AND memory_source_refs.message_id = ?)').join(' OR ');
  const rows = await database.getAllAsync<MemoryRow>(
    `SELECT memories.*
     FROM memories
     INNER JOIN memory_source_refs ON memory_source_refs.memory_id = memories.id
     WHERE memories.type != 'archived'
       AND memory_source_refs.relation = 'direct'
       AND (${clauses})
     GROUP BY memories.id
     HAVING COUNT(*) = ?`,
    ...refs.flatMap((ref) => [ref.sessionId, ref.messageId]),
    refs.length,
  );
  return rows.map(memoryFromRow);
}

export async function loadDerivedMemorySourceRefs(memoryIds: string[]) {
  const uniqueIds = Array.from(new Set(memoryIds.filter(Boolean))).slice(0, 80);
  if (!uniqueIds.length) return [];
  const database = await getMemoryDatabase();
  const placeholders = uniqueIds.map(() => '?').join(',');
  const rows = await database.getAllAsync<SourceRefRow>(
    `SELECT * FROM memory_source_refs
     WHERE memory_id IN (${placeholders})
     ORDER BY message_created_at ASC`,
    ...uniqueIds,
  );
  const deduped = new Map<string, MemorySourceRefInput>();
  for (const row of rows) {
    const ref = sourceRefFromRow(row);
    const key = `${ref.sessionId}\u0000${ref.messageId}`;
    if (!deduped.has(key)) {
      deduped.set(key, {
        sessionId: ref.sessionId,
        messageId: ref.messageId,
        role: ref.role,
        messageCreatedAt: ref.messageCreatedAt,
        relation: 'derived',
      });
    }
    if (deduped.size >= 80) break;
  }
  return Array.from(deduped.values());
}
export async function loadMemoryLifecycleEvents(memoryId: string, limit = 100) {
  const database = await getMemoryDatabase();
  return loadMemoryLifecycleEventsWithDatabase(database, memoryId, limit);
}


