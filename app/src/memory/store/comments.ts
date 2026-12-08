// Memory comments: load, insert and delete.
import * as SQLite from 'expo-sqlite';
import { memoryDehydrationSource } from '../memoryCurrentMaterials';
import { getWeeklyContextStatus } from '../memoryWeeklyBasis';
import { getUnderstandingStatus } from '../memoryUnderstanding';
import { buildMemoryLifecycleOperationId, insertMemoryLifecycleEventWithDatabase, type MemoryLifecycleEventType } from '../memoryLifecycle';
import { notifyMemoryProcessingWorkAvailable } from '../memoryProcessingSignals';
import { runMemoryDuplicateCleanupBusinessWrite } from '../memoryDuplicateCleanupState';
import { type MemoryCommentSourceType, type MemoryComment, type MemoryRow, type CommentRow } from './types';
import { memoryFromRow, commentFromRow } from './shared';
import { getMemoryDatabase } from './database';

export async function loadMemoryComments(memoryId: string) {
  const database = await getMemoryDatabase();
  const rows = await database.getAllAsync<CommentRow>(
    'SELECT * FROM memory_comments WHERE memory_id = ? ORDER BY created_at DESC',
    memoryId,
  );
  return rows.map(commentFromRow);
}

export async function hasMemoryCommentSource(memoryId: string, source: string) {
  const database = await getMemoryDatabase();
  const row = await database.getFirstAsync<{ id: string }>(
    'SELECT id FROM memory_comments WHERE memory_id = ? AND source = ? LIMIT 1',
    memoryId,
    source,
  );
  return !!row;
}

export async function createMemoryComment(
  memoryId: string,
  content: string,
  sourceType: MemoryCommentSourceType = 'manual',
  options: Partial<Pick<MemoryComment, 'kind' | 'author' | 'valence' | 'arousal' | 'source'>> & {
    touch?: boolean; expectedDehydrationSource?: string;
  } = {},
) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
  const database = await getMemoryDatabase();
  const now = Date.now();
  const id = `comment-${now}-${Math.random().toString(36).slice(2, 10)}`;
  const kind = options.kind ?? 'comment';
  const postValidation = options.expectedDehydrationSource !== undefined
    ? await import('../../posts/baiyunPostMemoryBasis') : undefined;
  const postOptions = options.expectedDehydrationSource !== undefined
    ? await postValidation!.preloadPostDerivedReadOptions(database, [{ kind: 'memory', id: memoryId }]) : {};
  const lifecycleType: MemoryLifecycleEventType | null = kind === 'correction'
    ? 'corrected'
    : kind === 'update' ? 'edited' : kind === 'dehydration' ? 'organized' : null;
  const insertComment = async (transaction: SQLite.SQLiteDatabase) => {
    if (options.expectedDehydrationSource !== undefined) {
      const row = await transaction.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', memoryId);
      const comments = await transaction.getAllAsync<CommentRow>('SELECT * FROM memory_comments WHERE memory_id = ?', memoryId);
      if (!row || memoryDehydrationSource(memoryFromRow(row), comments.map(commentFromRow)) !== options.expectedDehydrationSource
        || (await postValidation!.getPostDerivedStatus(transaction, 'memory', memoryId, undefined, postOptions)).status !== 'current'
        || await getWeeklyContextStatus(transaction, memoryFromRow(row), postOptions) !== 'current'
        || await getUnderstandingStatus(transaction, memoryFromRow(row), postOptions) !== 'current') {
        throw new Error('MEMORY_DEHYDRATION_STALE');
      }
    }
    await transaction.runAsync(
      `INSERT INTO memory_comments (id, memory_id, content, source_type, kind, author, valence, arousal, source, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      memoryId,
      content.trim(),
      sourceType,
      kind,
      options.author ?? '白云小姐',
      options.valence ?? null,
      options.arousal ?? null,
      options.source ?? null,
      now,
    );
    if (lifecycleType) {
      const operationId = buildMemoryLifecycleOperationId(`memory-comment-${kind}`, now);
      await insertMemoryLifecycleEventWithDatabase(transaction, {
        actor: 'manual',
        changedFields: [],
        commentId: id,
        eventType: lifecycleType,
        memoryId,
        operationId,
        reasonCode: kind,
        createdAt: now,
      });
    }
  };
  await database.withExclusiveTransactionAsync(insertComment);
  notifyMemoryProcessingWorkAvailable('memory_changed');
  return id;
  });
}

export async function deleteMemoryComment(id: string) {
  return runMemoryDuplicateCleanupBusinessWrite(async () => {
    const database = await getMemoryDatabase();
    await database.runAsync('DELETE FROM memory_comments WHERE id = ?', id);
    notifyMemoryProcessingWorkAvailable('memory_changed');
  });
}
