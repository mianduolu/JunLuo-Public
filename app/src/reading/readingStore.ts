import * as FileSystem from 'expo-file-system/legacy';

import {
  captureBackupRestoreDataEpoch,
  runBackupRestoreDataEpochCommit,
} from '../backup/backupRestoreCoordinator';
import {
  getLibraryStorageVersion,
  isSafeReadingBookId,
  loadReadingAnnotations,
  loadReadingChapter,
  loadReadingLibrary,
  loadReadingLibraryStrict,
  loadReadingNotes,
  loadReadingSessions,
  readingRepo,
  saveReadingAnnotations,
  saveReadingLibrary,
  saveReadingNotes,
  saveReadingSessions,
  scanReadingBookKeys,
} from '../data/readingRepo';
import type {
  ReadingAnnotation,
  ReadingBook,
  ReadingBookFileStatus,
  ReadingChapter,
  ReadingNote,
  ReadingPosition,
  ReadingSegmentStatus,
  ReadingSession,
  ReadingStorageDiagnostics,
} from './readingTypes';
import { createReadingProgress, readingSegmentSourceVersion } from './readingDailyPolicy';

export {
  READING_AI_LEGACY_DEBUG_KEY,
  READING_LIBRARY_KEY,
  READING_SESSIONS_KEY,
  computeReadingSegments,
  getReadingAnnotationsKey,
  getReadingChapterKey,
  getReadingNotesKey,
  getReadingResultActionsKey,
  loadReadingAnnotations,
  loadReadingChapter,
  loadReadingLibrary,
  loadReadingLibraryStrict,
  loadReadingNotes,
  loadReadingSessions,
  migrateReadingStorageIfNeeded,
  saveReadingAnnotations,
  saveReadingLibrary,
  saveReadingNotes,
  saveReadingSessions,
  scanReadingBookKeys,
} from '../data/readingRepo';

// Reading book sources, covers and exports are file-system media (STORAGE_MAP
// §6) and stay in this module. Library / chapter / annotation / note / session
// keys live in `data/readingRepo`; nothing below touches key-value storage.

let readingWriteTail: Promise<unknown> = Promise.resolve();
export function runReadingStoreExclusive<T>(work: () => Promise<T>): Promise<T> {
  const result = readingWriteTail.then(work, work);
  readingWriteTail = result.then(() => undefined, () => undefined);
  return result;
}

export const READING_FILES_FOLDER = 'reading/books';

const STALE_ANNOTATING_MS = 10 * 60 * 1000;

export function makeReadingId(prefix: string, now = Date.now()) {
  return `${prefix}-${now}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getReadingBookDirectory(bookId: string) {
  if (!FileSystem.documentDirectory) {
    throw new Error('当前设备无法访问应用文件目录。');
  }
  if (!isSafeReadingBookId(bookId)) throw new Error('共读书籍 ID 无效。');
  return `${FileSystem.documentDirectory}${READING_FILES_FOLDER}/${bookId}/`;
}

function getReadingSourceCandidates(book: ReadingBook) {
  const directory = getReadingBookDirectory(book.id);
  const candidates = [
    book.fileUri,
    book.fileType === 'txt' ? `${directory}source.txt` : undefined,
    book.fileType === 'epub' ? `${directory}source.epub` : undefined,
    `${directory}source.${book.fileType}`,
  ].filter((uri): uri is string => !!uri);
  return Array.from(new Set(candidates));
}

async function fileExists(uri?: string) {
  if (!uri) return false;
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists && !info.isDirectory;
  } catch {
    return false;
  }
}

async function directoryExists(uri: string) {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists && info.isDirectory;
  } catch {
    return false;
  }
}

async function firstExistingFile(uris: string[]) {
  for (const uri of uris) {
    if (await fileExists(uri)) return uri;
  }
  return undefined;
}

async function findCoverFile(bookId: string) {
  const directory = getReadingBookDirectory(bookId);
  if (!await directoryExists(directory)) return undefined;
  try {
    const names = await FileSystem.readDirectoryAsync(directory);
    const coverName = names.find((name) => /^cover\.[a-z0-9]+$/i.test(name));
    return coverName ? `${directory}${coverName}` : undefined;
  } catch {
    return undefined;
  }
}

function clampText(value: unknown, maxLength: number) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

export function buildAnnotateText(paragraphs: string[], startP: number, endP: number) {
  const safeStart = Math.max(0, Math.round(startP));
  const safeEnd = Math.min(paragraphs.length - 1, Math.max(safeStart, Math.round(endP)));
  if (safeEnd < safeStart) return '';
  return paragraphs
    .slice(safeStart, safeEnd + 1)
    .map((paragraph, offset) => ({ p: safeStart + offset, text: paragraph.trim() }))
    .filter((paragraph) => paragraph.text)
    .map((paragraph) => `【P${paragraph.p}】${paragraph.text}`)
    .join('\n\n');
}

export async function getReadingBookFileStatus(book: ReadingBook): Promise<ReadingBookFileStatus> {
  if (book.programme) {
    const chapter = await loadReadingChapter(book.id, 0);
    const sourceExists = !!chapter?.paragraphs.length;
    return { bookId: book.id, status: sourceExists ? 'ok' : 'missing-source', sourceExists, coverExists: true };
  }
  const sourceUri = await firstExistingFile(getReadingSourceCandidates(book));
  const coverUri = await firstExistingFile([book.coverUri].filter((uri): uri is string => !!uri)) ?? await findCoverFile(book.id);
  const sourceExists = !!sourceUri;
  const coverExists = !book.coverUri || !!coverUri;
  const status = sourceExists && coverExists
    ? 'ok'
    : sourceExists
      ? 'missing-cover'
      : coverExists
        ? 'missing-source'
        : 'missing-all';
  return {
    bookId: book.id,
    status,
    sourceExists,
    coverExists,
    sourceUri,
    coverUri,
  };
}

export async function repairReadingBookFiles() {
  const library = await loadReadingLibrary();
  const repairedBookIds: string[] = [];
  const nextLibrary: ReadingBook[] = [];

  for (const book of library) {
    const status = await getReadingBookFileStatus(book);
    const nextBook = {
      ...book,
      fileUri: status.sourceUri ?? book.fileUri,
      coverUri: status.coverUri ?? book.coverUri,
    };
    const repaired = nextBook.fileUri !== book.fileUri || nextBook.coverUri !== book.coverUri;
    if (repaired) repairedBookIds.push(book.id);
    nextLibrary.push(nextBook);
  }

  if (repairedBookIds.length) {
    await saveReadingLibrary(nextLibrary);
  }

  return { books: repairedBookIds.length ? nextLibrary : library, repairedBookIds };
}

export async function getReadingStorageDiagnostics(repairedBookIds: string[] = []): Promise<ReadingStorageDiagnostics> {
  const version = await getLibraryStorageVersion();
  const books = await loadReadingLibrary();
  const bookIds = new Set(books.map((book) => book.id));
  const keyIndex = await scanReadingBookKeys();
  const sessions = await loadReadingSessions();
  const orphanKeys = keyIndex
    .filter((entry) => !bookIds.has(entry.bookId))
    .flatMap((entry) => [...entry.chapterKeys, ...entry.annotationKeys, entry.notesKey].filter((key): key is string => !!key));
  const missingChapterBookIds = books
    .filter((book) => {
      const entry = keyIndex.find((item) => item.bookId === book.id);
      return !entry || entry.chapterIndexes.length < book.totalChapters;
    })
    .map((book) => book.id);
  const fileStatuses = await Promise.all(books.map(getReadingBookFileStatus));

  return {
    version,
    bookCount: books.length,
    chapterKeyCount: keyIndex.reduce((sum, entry) => sum + entry.chapterKeys.length, 0),
    annotationKeyCount: keyIndex.reduce((sum, entry) => sum + entry.annotationKeys.length, 0),
    noteKeyCount: keyIndex.filter((entry) => !!entry.notesKey).length,
    sessionCount: sessions.length,
    orphanKeys,
    missingChapterBookIds,
    missingSourceBookIds: fileStatuses.filter((item) => !item.sourceExists).map((item) => item.bookId),
    missingCoverBookIds: fileStatuses.filter((item) => !item.coverExists).map((item) => item.bookId),
    repairedBookIds,
  };
}

export async function upsertReadingBook(book: ReadingBook) {
  return runReadingStoreExclusive(async () => {
    const library = await loadReadingLibrary();
    const previous = library.find(item => item.id === book.id);
    const iReading = previous?.iReading && (!book.iReading || previous.iReading.updatedAt > book.iReading.updatedAt)
      ? previous.iReading : book.iReading ?? (!previous ? createReadingProgress(Date.now()) : undefined);
    const next = [{ ...book, iReading }, ...library.filter((item) => item.id !== book.id)];
    return saveReadingLibrary(next);
  });
}

export async function deleteReadingBookRecord(bookId: string, options?: { unpublishedImportEpoch: number | null }) {
  return runReadingStoreExclusive(async () => {
    if (!isSafeReadingBookId(bookId)) return false;
    const dataEpoch = options ? options.unpublishedImportEpoch : captureBackupRestoreDataEpoch();
    if (dataEpoch === null) return false;
    const committed = await runBackupRestoreDataEpochCommit(dataEpoch, async () => {
      const library = options ? await loadReadingLibraryStrict() : await loadReadingLibrary();
      if (options && library.some(book => book.id === bookId)) return false;
      await readingRepo.removeBookData(bookId);
      if (!options) {
        const sessions = await loadReadingSessions();
        await saveReadingSessions(sessions.filter((session) => session.bookId !== bookId));
        await saveReadingLibrary(library.filter((book) => book.id !== bookId));
      }
      try {
        await FileSystem.deleteAsync(getReadingBookDirectory(bookId), { idempotent: true });
      } catch (error) {
        if (options) throw error;
        // File cleanup should not block removing the library record.
      }
      return true;
    });
    return committed.committed ? committed.value : false;
  });
}

export async function saveReadingChapter(chapter: ReadingChapter) {
  return runReadingStoreExclusive(() => saveReadingChapterWithinWrite(chapter));
}

/** Caller must already hold runReadingStoreExclusive; no network may run inside it. */
export async function saveReadingChapterWithinWrite(chapter: ReadingChapter) {
  return readingRepo.saveReadingChapterWithinWrite(chapter);
}

export async function updateReadingSegmentStatus(
  bookId: string,
  chapterIndex: number,
  segmentIndex: number,
  status: ReadingSegmentStatus,
  errorMessage?: string,
) {
  return runReadingStoreExclusive(async () => {
    const chapter = await loadReadingChapter(bookId, chapterIndex);
    if (!chapter) return null;
    const updatedAt = Date.now();
    const nextChapter = {
      ...chapter,
      segmentsMeta: chapter.segmentsMeta.map((segment) =>
        segment.segmentIndex === segmentIndex
          ? {
            ...segment,
            errorMessage: errorMessage ? clampText(errorMessage, 160) : undefined,
            status,
            updatedAt,
          }
          : segment,
      ),
    };
    return saveReadingChapterWithinWrite(nextChapter);
  });
}

export async function markStaleReadingSegments(bookId: string, chapterIndex: number) {
  return runReadingStoreExclusive(async () => {
    const chapter = await loadReadingChapter(bookId, chapterIndex);
    if (!chapter) return null;
    const now = Date.now();
    let changed = false;
    const nextChapter = {
      ...chapter,
      segmentsMeta: chapter.segmentsMeta.map((segment) => {
        if (segment.status !== 'annotating' || segment.request?.transportStartedAt
          || (segment.request?.save && segment.request.save.attempts > 0)) return segment;
        if (segment.updatedAt && now - segment.updatedAt < STALE_ANNOTATING_MS) return segment;
        changed = true;
        return {
          ...segment,
          errorMessage: '上次共读中断了，可以重新邀请白云读这一段。',
          status: 'stale' as ReadingSegmentStatus,
          updatedAt: now,
        };
      }),
    };
    return changed ? saveReadingChapterWithinWrite(nextChapter) : chapter;
  });
}

export async function resetReadingSegment(bookId: string, chapterIndex: number, segmentIndex: number) {
  return runReadingStoreExclusive(() => resetReadingSegmentWithinWrite(bookId, chapterIndex, segmentIndex));
}

/** Caller holds the reading lock. A fixed identity permits read-back after a lost write acknowledgement. */
export async function resetReadingSegmentWithinWrite(bookId: string, chapterIndex: number, segmentIndex: number,
  operationId = makeReadingId('reading-result')) {
  const chapter = await loadReadingChapter(bookId, chapterIndex, true);
  if (!chapter) return null;
  const now = Date.now();
  return saveReadingChapterWithinWrite({ ...chapter, segmentsMeta: chapter.segmentsMeta.map(segment => {
    if (segment.segmentIndex !== segmentIndex) return segment;
    const id = operationId;
    return { ...segment, status: 'pending', errorMessage: undefined, sourceVersion: undefined, resultOperationId: undefined, resultActivityId: undefined, memoryIngestionVersion: undefined,
      updatedAt: now, request: { id, runtimeId: id, sourceVersion: readingSegmentSourceVersion(chapter, segment),
        kind: 'manual', startedAt: now, save: { attempts: 0, phase: 'result', outcome: 'pending', resultRetained: false } } };
  }) });
}

export async function saveReadingProgress(bookId: string, chapterIndex: number, paragraphIndex: number) {
  const library = await loadReadingLibrary();
  const book = library.find((item) => item.id === bookId);
  if (!book) return null;
  const progressFraction = book.totalChapters > 0
    ? Math.min(1, Math.max(0, (chapterIndex + 1) / book.totalChapters))
    : 0;
  const nextBook = {
    ...book,
    currentChapter: Math.max(0, chapterIndex),
    currentParagraph: Math.max(0, paragraphIndex),
    progressFraction,
    lastOpenedAt: Date.now(),
  };
  await upsertReadingBook(nextBook);
  return nextBook;
}

export async function upsertReadingAnnotations(
  bookId: string,
  chapterIndex: number,
  segmentIndex: number,
  annotations: Array<Omit<ReadingAnnotation, 'id' | 'bookId' | 'chapterIndex' | 'segmentIndex' | 'createdAt' | 'type'>>,
  summary: string,
  identity?: { operationId: string; sourceVersion: string; createdAt: number; resultActivityId?: string | null; memoryIngestionVersion?: 1 },
) {
  const current = await loadReadingAnnotations(bookId, chapterIndex, !!identity);
  const now = identity?.createdAt ?? Date.now();
  if (identity && annotations.every((item, index) => current.annotations.some(saved => saved.id === `${identity.operationId}:annotation:${index}`
    && saved.sourceVersion === identity.sourceVersion && saved.p === item.p && saved.text === item.text.trim()
    && (identity.memoryIngestionVersion !== 1 || saved.memoryIngestionVersion === 1 && saved.resultActivityId === identity.resultActivityId)))
    && current.annotations.filter(item => item.resultOperationId === identity.operationId).length === annotations.length
    && (!summary.trim() || current.summaries.some(saved => saved.resultOperationId === identity.operationId
      && saved.sourceVersion === identity.sourceVersion && saved.summary === summary.trim()
      && (identity.memoryIngestionVersion !== 1 || saved.memoryIngestionVersion === 1 && saved.resultActivityId === identity.resultActivityId)))) return current;
  // createdAt 保留真实时间；复用 updatedAt 作为本章单调保存版本，避免同毫秒回落到随机 ID 排序。
  const updatedAt = [...current.annotations, ...current.summaries].reduce((latest, item) => {
    const previous = item.updatedAt ?? item.createdAt;
    return Number.isFinite(previous) ? Math.max(latest, previous + 1) : latest;
  }, now);
  const nextAnnotations = current.annotations.filter((item) => item.segmentIndex !== segmentIndex);
  annotations.forEach((item, index) => {
    nextAnnotations.push({
      ...item,
      // ponytail: 仅兼容既有同步必填字段，不再分类或展示标签。
      type: '共读',
      id: identity ? `${identity.operationId}:annotation:${index}` : makeReadingId('reading-anno', now),
      bookId,
      chapterIndex,
      segmentIndex,
      createdAt: now,
      updatedAt,
      ...(identity ? { sourceVersion: identity.sourceVersion, resultOperationId: identity.operationId,
        ...(identity.resultActivityId !== undefined ? { resultActivityId: identity.resultActivityId } : {}),
        ...(identity.memoryIngestionVersion === 1 && identity.resultActivityId ? { memoryIngestionVersion: 1 as const } : {}) } : {}),
    });
  });
  const nextSummaries = current.summaries.filter((item) => item.segmentIndex !== segmentIndex);
  if (summary.trim()) {
    nextSummaries.push({
      bookId,
      chapterIndex,
      segmentIndex,
      summary: summary.trim(),
      createdAt: now,
      updatedAt,
      ...(identity ? { sourceVersion: identity.sourceVersion, resultOperationId: identity.operationId,
        ...(identity.resultActivityId !== undefined ? { resultActivityId: identity.resultActivityId } : {}),
        ...(identity.memoryIngestionVersion === 1 && identity.resultActivityId ? { memoryIngestionVersion: 1 as const } : {}) } : {}),
    });
  }
  return saveReadingAnnotations(bookId, chapterIndex, {
    annotations: nextAnnotations.sort((left, right) => left.p - right.p),
    summaries: nextSummaries.sort((left, right) => left.segmentIndex - right.segmentIndex),
  });
}

export async function upsertReadingNote(note: Omit<ReadingNote, 'id' | 'createdAt'> & { id?: string; createdAt?: number }) {
  const current = await loadReadingNotes(note.bookId);
  const entry: ReadingNote = {
    ...note,
    id: note.id ?? makeReadingId('reading-note'),
    createdAt: note.createdAt ?? Date.now(),
  };
  return saveReadingNotes(note.bookId, [entry, ...current.filter((item) => item.id !== entry.id)]);
}

export async function deleteReadingNote(bookId: string, noteId: string) {
  const current = await loadReadingNotes(bookId);
  return saveReadingNotes(bookId, current.filter((note) => note.id !== noteId));
}

export async function startReadingSession(bookId: string, startPosition: ReadingPosition) {
  const sessions = await loadReadingSessions();
  const session: ReadingSession = {
    id: makeReadingId('reading-session'),
    bookId,
    startedAt: Date.now(),
    startPosition,
    activeSeconds: 0,
  };
  await saveReadingSessions([...sessions, session]);
  return session;
}

export async function finishReadingSession(sessionId: string, endPosition: ReadingPosition, activeSeconds?: number) {
  const sessions = await loadReadingSessions();
  const now = Date.now();
  return saveReadingSessions(sessions.map((session) => {
    if (session.id !== sessionId) return session;
    const sessionSeconds = typeof activeSeconds === 'number'
      ? Math.max(0, Math.round(activeSeconds))
      : Math.max(0, Math.round((now - session.startedAt) / 1000));
    return {
      ...session,
      endedAt: now,
      endPosition,
      activeSeconds: sessionSeconds,
    };
  }));
}
