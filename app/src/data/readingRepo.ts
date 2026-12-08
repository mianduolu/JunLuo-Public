/**
 * Reading repository.
 *
 * Owns every AsyncStorage key the reading domain writes:
 *   - the library snapshot             junluo.reading.library.v1
 *   - reading sessions                 junluo.reading.sessions.v1
 *   - per-chapter / annotation / note / result-action keys
 *   - the retired AI debug key removed at migration time
 *
 * `reading/readingStore` and `reading/readingResultActions` are now thin
 * callers: they keep their public functions and re-export the ones implemented
 * here, so screens, hooks, tools and sync keep the existing imports while the
 * storage boundary lives in `src/data/`.
 *
 * Book text, covers, EPUB sources and exported markdown live in the app file
 * system (`expo-file-system`). They are large media, listed as an exception in
 * STORAGE_MAP.md §6, and stay in `readingStore` / `epubImport` / `textImport`;
 * this repository never touches them.
 *
 * Reading SQL that targets `junluo-memory.db` from `reading/readingMemory*`
 * belongs to the memory domain (future `data/memoryRepo`) and is intentionally
 * left where it is.
 *
 * Public surface:
 *   read    loadReadingLibrary / loadReadingLibraryStrict / loadReadingChapter /
 *           loadReadingAnnotations / loadReadingNotes / loadReadingSessions /
 *           loadReadingResultActions / scanReadingBookKeys /
 *           getLibraryStorageVersion
 *   write   saveReadingLibrary / saveReadingChapterWithinWrite /
 *           saveReadingAnnotations / saveReadingNotes / saveReadingSessions /
 *           saveReadingResultActions / removeBookData
 *   subscribe  getReadingStorageRevision / subscribeReadingStorage
 *   migrate migrateReadingStorageIfNeeded
 */

import {
  nextReadingMaterialRevision,
  readingMaterialSource,
  retainLocalReadingMaterialRevision,
} from '../reading/readingMaterialSource';
import { createReadingProgress } from '../reading/readingDailyPolicy';
import {
  normalizeDailyReadingProgress,
  normalizeReadingSegmentRequest,
} from '../reading/readingDailyValidation';
import { normalizeReadingContent, validReadingRange } from '../reading/readingContent';
import { normalizeReadingProgramme, normalizeProgrammeCues } from '../reading/readingProgrammePolicy';
import { normalizeReadingSourceAnchor } from '../reading/readingSourceAnchor';
import {
  READING_STORAGE_VERSION,
  type ReadingAnnotation,
  type ReadingBook,
  type ReadingChapter,
  type ReadingChapterAnnotations,
  type ReadingLibrarySnapshot,
  type ReadingNote,
  type ReadingPosition,
  type ReadingResultActionMeta,
  type ReadingSegmentMeta,
  type ReadingSegmentStatus,
  type ReadingSegmentSummary,
  type ReadingSession,
  type ReadingStorageBookKeyIndex,
} from '../reading/readingTypes';
import { readingStorageBridge as readingObjectsStorage } from '../sync/reading/syncReadingObjectsStorageBridge';
import { readingWorkspaceStorageBridge as readingWorkspaceStorage } from '../sync/reading/syncReadingWorkspaceStorageBridge';
import { readRaw, writeJson } from './codec';

export const READING_LIBRARY_KEY = 'junluo.reading.library.v1';
export const READING_SESSIONS_KEY = 'junluo.reading.sessions.v1';
export const READING_AI_LEGACY_DEBUG_KEY = 'junluo.reading.ai.lastAnnotationDebug.v1';

const CHAPTER_PREFIX = 'junluo.reading.chapter.';
const ANNOTATIONS_PREFIX = 'junluo.reading.annotations.';
const NOTES_PREFIX = 'junluo.reading.notes.';
const RESULT_ACTIONS_PREFIX = 'junluo.reading.resultActions.';
const SEGMENT_MAX_CHARS = 5000;
const SEGMENT_TAIL_MERGE_CHARS = 500;

export type ReadingChangeDomain =
  | 'library'
  | 'sessions'
  | 'chapter'
  | 'annotations'
  | 'notes'
  | 'resultActions';

export type ReadingChange = {
  domain: ReadingChangeDomain;
  bookId?: string;
};

export type ReadingStorageVersion = number | 'legacy-array' | 'missing' | 'invalid';

export type ReadingResultActionMap = Record<string, ReadingResultActionMeta>;

let readingStorageRevision = 0;
const readingStorageListeners = new Set<(change: ReadingChange) => void>();

/** Monotonic change counter; consumers can memoise on it instead of polling. */
export function getReadingStorageRevision() {
  return readingStorageRevision;
}

/** Subscribe to every reading write; returns an unsubscribe function. */
export function subscribeReadingStorage(listener: (change: ReadingChange) => void) {
  readingStorageListeners.add(listener);
  return () => {
    readingStorageListeners.delete(listener);
  };
}

function notify(change: ReadingChange) {
  readingStorageRevision += 1;
  for (const listener of [...readingStorageListeners]) {
    try {
      listener(change);
    } catch {
      // A subscriber must never break the writer.
    }
  }
}

export function isSafeReadingBookId(bookId: unknown): bookId is string {
  return typeof bookId === 'string'
    && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(bookId);
}

export function getReadingChapterKey(bookId: string, chapterIndex: number) {
  return `${CHAPTER_PREFIX}${bookId}.${chapterIndex}.v1`;
}

export function getReadingAnnotationsKey(bookId: string, chapterIndex: number) {
  return `${ANNOTATIONS_PREFIX}${bookId}.${chapterIndex}.v1`;
}

export function getReadingNotesKey(bookId: string) {
  return `${NOTES_PREFIX}${bookId}.v1`;
}

export function getReadingResultActionsKey(bookId: string) {
  return `${RESULT_ACTIONS_PREFIX}${bookId}.v1`;
}

function parseIndexedReadingKey(key: string, prefix: string) {
  if (!key.startsWith(prefix) || !key.endsWith('.v1')) return null;
  const body = key.slice(prefix.length, -3);
  const lastDot = body.lastIndexOf('.');
  if (lastDot <= 0) return null;
  const bookId = body.slice(0, lastDot);
  const index = Number(body.slice(lastDot + 1));
  if (!bookId || !Number.isFinite(index)) return null;
  return { bookId, index: Math.max(0, Math.round(index)) };
}

function parseNotesKey(key: string) {
  if (!key.startsWith(NOTES_PREFIX) || !key.endsWith('.v1')) return null;
  const bookId = key.slice(NOTES_PREFIX.length, -3);
  return bookId || null;
}

function clampText(value: unknown, maxLength: number) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

function normalizeBook(value: unknown): ReadingBook | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<ReadingBook>;
  if (!isSafeReadingBookId(item.id) || typeof item.title !== 'string') return null;
  const totalChapters = Math.max(0, Math.round(Number(item.totalChapters ?? 0)));
  const currentChapter = Math.min(
    Math.max(0, Math.round(Number(item.currentChapter ?? 0))),
    Math.max(0, totalChapters - 1),
  );
  return {
    id: item.id,
    ...(typeof item.materialSourceRevision === 'string' ? { materialSourceRevision: item.materialSourceRevision } : {}),
    title: clampText(item.title, 160) || '未命名的书',
    author: clampText(item.author, 120) === '君落粘贴的文字' || clampText(item.author, 120) === '你粘贴的文字'
      ? '小仓鼠粘贴的文字'
      : clampText(item.author, 120) || '佚名',
    language: clampText(item.language, 24) || undefined,
    ...(item.contentType === 'programme' && normalizeReadingProgramme(item.programme)
      ? { contentType: 'programme' as const, programme: normalizeReadingProgramme(item.programme) } : {}),
    fileType: item.fileType === 'txt' || item.fileType === 'pdf' || item.fileType === 'url' ? item.fileType : 'epub',
    fileUri: typeof item.fileUri === 'string' ? item.fileUri : undefined,
    coverUri: typeof item.coverUri === 'string' ? item.coverUri : undefined,
    totalChapters,
    currentChapter,
    currentParagraph: Math.max(0, Math.round(Number(item.currentParagraph ?? 0))),
    progressFraction: Math.max(0, Math.min(1, Number(item.progressFraction ?? 0))),
    importedAt: typeof item.importedAt === 'number' ? item.importedAt : Date.now(),
    lastOpenedAt: typeof item.lastOpenedAt === 'number' ? item.lastOpenedAt : undefined,
    iReading: normalizeDailyReadingProgress(item.iReading),
  };
}

function normalizeSegment(value: unknown, fallbackIndex: number): ReadingSegmentMeta | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<ReadingSegmentMeta>;
  const status: ReadingSegmentStatus =
    item.status === 'annotating' ||
    item.status === 'done' ||
    item.status === 'failed' ||
    item.status === 'stale'
      ? item.status
      : 'pending';
  const startP = Math.max(0, Math.round(Number(item.startP ?? 0)));
  const endP = Math.max(startP, Math.round(Number(item.endP ?? startP)));
  return {
    segmentIndex: Math.max(0, Math.round(Number(item.segmentIndex ?? fallbackIndex))),
    startP,
    endP,
    charCount: Math.max(0, Math.round(Number(item.charCount ?? 0))),
    status,
    errorMessage: clampText(item.errorMessage, 160) || undefined,
    updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : undefined,
    sourceVersion: typeof item.sourceVersion === 'string' ? item.sourceVersion : undefined,
    resultOperationId: typeof item.resultOperationId === 'string' ? item.resultOperationId : undefined,
    request: normalizeReadingSegmentRequest(item.request),
    ...(item.resultActivityId === null || typeof item.resultActivityId === 'string' ? { resultActivityId: item.resultActivityId } : {}),
    ...(item.memoryIngestionVersion === 1 && item.resultActivityId && item.resultOperationId && item.sourceVersion ? { memoryIngestionVersion: 1 as const } : {}),
    contentRange: validReadingRange(item.contentRange),
    ...(item.programmeRange && Number.isFinite(item.programmeRange.startMs) && item.programmeRange.startMs >= 0
      && Number.isFinite(item.programmeRange.endMs) && item.programmeRange.endMs > item.programmeRange.startMs
      && typeof item.programmeRange.timed === 'boolean' ? { programmeRange: { ...item.programmeRange } } : {}),
  };
}

function normalizeChapter(value: unknown): ReadingChapter | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<ReadingChapter>;
  if (typeof item.bookId !== 'string' || typeof item.index !== 'number') return null;
  const paragraphs = Array.isArray(item.paragraphs)
    ? item.paragraphs.map((paragraph) => item.contentBlocks !== undefined && typeof paragraph === 'string'
      ? paragraph : clampText(paragraph, 4000)).filter(Boolean)
    : [];
  const textContent = clampText(item.textContent, 2_000_000) || paragraphs.join('\n\n');
  return {
    bookId: item.bookId,
    index: Math.max(0, Math.round(item.index)),
    title: clampText(item.title, 160) || `第 ${Math.max(0, Math.round(item.index)) + 1} 章`,
    htmlContent: typeof item.htmlContent === 'string' ? item.htmlContent.slice(0, 2_500_000) : undefined,
    textContent,
    paragraphs,
    sourceRevision: typeof item.sourceRevision === 'string' ? item.sourceRevision : undefined,
    charCount: Math.max(0, Math.round(Number(item.charCount ?? textContent.length))),
    segmentsMeta: Array.isArray(item.segmentsMeta)
      ? item.segmentsMeta.map(normalizeSegment).filter((segment): segment is ReadingSegmentMeta => !!segment)
      : computeReadingSegments(paragraphs),
    ...normalizeReadingContent(item, paragraphs),
    ...(item.programmeCues ? { programmeCues: normalizeProgrammeCues(item.programmeCues, paragraphs.length) } : {}),
  };
}

function normalizeAnnotation(value: unknown): ReadingAnnotation | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<ReadingAnnotation>;
  if (
    typeof item.id !== 'string' ||
    typeof item.bookId !== 'string' ||
    typeof item.chapterIndex !== 'number' ||
    typeof item.segmentIndex !== 'number' ||
    typeof item.p !== 'number'
  ) {
    return null;
  }
  const text = clampText(item.text, 900);
  if (!text) return null;
  return {
    sourceAnchor: normalizeReadingSourceAnchor(item.sourceAnchor),
    id: item.id,
    bookId: item.bookId,
    chapterIndex: item.chapterIndex,
    segmentIndex: item.segmentIndex,
    p: item.p,
    type: clampText(item.type, 24) || '共读',
    text,
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
    updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : undefined,
    sourceVersion: typeof item.sourceVersion === 'string' ? item.sourceVersion : undefined,
    resultOperationId: typeof item.resultOperationId === 'string' ? item.resultOperationId : undefined,
    ...(item.resultActivityId === null || typeof item.resultActivityId === 'string' ? { resultActivityId: item.resultActivityId } : {}),
    ...(item.memoryIngestionVersion === 1 && item.resultActivityId && item.resultOperationId && item.sourceVersion ? { memoryIngestionVersion: 1 as const } : {}),
  };
}

function normalizeSummary(value: unknown): ReadingSegmentSummary | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<ReadingSegmentSummary>;
  if (
    typeof item.bookId !== 'string' ||
    typeof item.chapterIndex !== 'number' ||
    typeof item.segmentIndex !== 'number'
  ) {
    return null;
  }
  const summary = clampText(item.summary, 900);
  if (!summary) return null;
  return {
    sourceAnchor: normalizeReadingSourceAnchor(item.sourceAnchor),
    bookId: item.bookId,
    chapterIndex: item.chapterIndex,
    segmentIndex: item.segmentIndex,
    summary,
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
    updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : undefined,
    sourceVersion: typeof item.sourceVersion === 'string' ? item.sourceVersion : undefined,
    resultOperationId: typeof item.resultOperationId === 'string' ? item.resultOperationId : undefined,
    ...(item.resultActivityId === null || typeof item.resultActivityId === 'string' ? { resultActivityId: item.resultActivityId } : {}),
    ...(item.memoryIngestionVersion === 1 && item.resultActivityId && item.resultOperationId && item.sourceVersion ? { memoryIngestionVersion: 1 as const } : {}),
  };
}

function normalizeNote(value: unknown): ReadingNote | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<ReadingNote>;
  if (
    typeof item.id !== 'string' ||
    typeof item.bookId !== 'string' ||
    typeof item.chapterIndex !== 'number' ||
    typeof item.startP !== 'number' ||
    typeof item.endP !== 'number'
  ) {
    return null;
  }
  const selectedText = clampText(item.selectedText, 1200);
  if (!selectedText) return null;
  return {
    sourceAnchor: normalizeReadingSourceAnchor(item.sourceAnchor),
    id: item.id,
    bookId: item.bookId,
    chapterIndex: item.chapterIndex,
    startP: item.startP,
    endP: Math.max(item.startP, item.endP),
    selectedText,
    kind: item.kind === 'question' ? 'question' : 'my-note',
    note: clampText(item.note, 1200) || undefined,
    question: clampText(item.question, 400) || undefined,
    answer: clampText(item.answer, 1600) || undefined,
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
  };
}

function normalizeSession(value: unknown): ReadingSession | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<ReadingSession>;
  if (typeof item.id !== 'string' || typeof item.bookId !== 'string' || typeof item.startedAt !== 'number') return null;
  const startPosition = normalizePosition(item.startPosition);
  return {
    id: item.id,
    bookId: item.bookId,
    startedAt: item.startedAt,
    endedAt: typeof item.endedAt === 'number' ? item.endedAt : undefined,
    startPosition,
    endPosition: item.endPosition ? normalizePosition(item.endPosition) : undefined,
    activeSeconds: typeof item.activeSeconds === 'number' ? Math.max(0, Math.round(item.activeSeconds)) : undefined,
  };
}

function normalizePosition(value: unknown): ReadingPosition {
  const item = value && typeof value === 'object' ? value as Partial<ReadingPosition> : {};
  return {
    chapterIndex: Math.max(0, Math.round(Number(item.chapterIndex ?? 0))),
    paragraphIndex: Math.max(0, Math.round(Number(item.paragraphIndex ?? 0))),
  };
}

function normalizeLibrarySnapshot(value: unknown): ReadingLibrarySnapshot {
  const rawBooks: unknown[] = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && Array.isArray((value as Partial<ReadingLibrarySnapshot>).books)
      ? (value as Partial<ReadingLibrarySnapshot>).books ?? []
      : [];
  const books = rawBooks
    .map(normalizeBook)
    .filter((book): book is ReadingBook => !!book)
    .sort((left, right) => (right.lastOpenedAt ?? right.importedAt) - (left.lastOpenedAt ?? left.importedAt));
  return {
    version: READING_STORAGE_VERSION,
    books,
    updatedAt: Date.now(),
  };
}

function getRawStorageVersion(value: unknown): ReadingStorageVersion {
  if (Array.isArray(value)) return 'legacy-array';
  if (!value || typeof value !== 'object') return 'invalid';
  const version = (value as Partial<ReadingLibrarySnapshot>).version;
  return typeof version === 'number' ? version : 'invalid';
}

function normalizeAction(value: unknown): ReadingResultActionMeta | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<ReadingResultActionMeta>;
  const resultId = clampText(item.resultId, 180);
  if (!resultId) return null;
  return {
    resultId,
    notebookEntryId: clampText(item.notebookEntryId, 160) || undefined,
    notebookSavedAt: typeof item.notebookSavedAt === 'number' ? item.notebookSavedAt : undefined,
    memoryId: clampText(item.memoryId, 160) || undefined,
    memorySavedAt: typeof item.memorySavedAt === 'number' ? item.memorySavedAt : undefined,
    updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
  };
}

function normalizeActionMap(value: unknown): ReadingResultActionMap {
  const rawItems = value && typeof value === 'object' ? Object.values(value as Record<string, unknown>) : [];
  return rawItems.reduce<ReadingResultActionMap>((map, raw) => {
    const action = normalizeAction(raw);
    if (action) map[action.resultId] = action;
    return map;
  }, {});
}

function emptyLibrarySnapshot(): ReadingLibrarySnapshot {
  return { version: READING_STORAGE_VERSION, books: [], updatedAt: Date.now() };
}

export function computeReadingSegments(paragraphs: string[], maxChars = SEGMENT_MAX_CHARS): ReadingSegmentMeta[] {
  const segments: ReadingSegmentMeta[] = [];
  let startP = 0;
  let charCount = 0;

  paragraphs.forEach((paragraph, index) => {
    const paragraphLength = paragraph.length;
    if (index > startP && charCount + paragraphLength > maxChars) {
      segments.push({
        segmentIndex: segments.length,
        startP,
        endP: index - 1,
        charCount,
        status: 'pending',
      });
      startP = index;
      charCount = 0;
    }
    charCount += paragraphLength;
  });

  if (paragraphs.length) {
    segments.push({
      segmentIndex: segments.length,
      startP,
      endP: paragraphs.length - 1,
      charCount,
      status: 'pending',
    });
  }

  if (segments.length > 1 && segments[segments.length - 1].charCount < SEGMENT_TAIL_MERGE_CHARS) {
    const tail = segments.pop()!;
    const previous = segments[segments.length - 1];
    segments[segments.length - 1] = {
      ...previous,
      endP: tail.endP,
      charCount: previous.charCount + tail.charCount,
    };
  }

  return segments.map((segment, index) => ({ ...segment, segmentIndex: index }));
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export async function loadReadingLibrary() {
  const raw = await readRaw(readingObjectsStorage, READING_LIBRARY_KEY);
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return normalizeLibrarySnapshot(parsed).books;
  } catch {
    return [];
  }
}

/** Runtime controls must distinguish unreadable storage from an empty library. */
export async function loadReadingLibraryStrict() {
  const raw = await readRaw(readingObjectsStorage, READING_LIBRARY_KEY);
  if (raw === null) return [];
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed) && (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as ReadingLibrarySnapshot).books))) {
    throw new Error('reading-library-invalid');
  }
  const rawBooks = Array.isArray(parsed) ? parsed : (parsed as ReadingLibrarySnapshot).books;
  if (rawBooks.some(book => book && typeof book === 'object' && (book as ReadingBook).iReading !== undefined
    && !normalizeDailyReadingProgress((book as ReadingBook).iReading))) throw new Error('reading-progress-invalid');
  return normalizeLibrarySnapshot(parsed).books;
}

export async function loadReadingChapter(bookId: string, chapterIndex: number, strict = false) {
  const raw = await readRaw(readingObjectsStorage, getReadingChapterKey(bookId, chapterIndex));
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw);
    const normalized = normalizeChapter(parsed as unknown);
    if (strict && (!normalized || (Array.isArray(parsed.segmentsMeta) && parsed.segmentsMeta.some((segment: ReadingSegmentMeta, index: number) =>
      segment.request && !normalized.segmentsMeta[index]?.request)))) throw new Error('reading-chapter-invalid');
    return normalized;
  } catch (error) {
    if (strict) throw error;
    return null;
  }
}

export async function loadReadingAnnotations(bookId: string, chapterIndex: number, strict = false): Promise<ReadingChapterAnnotations> {
  const raw = await readRaw(readingObjectsStorage, getReadingAnnotationsKey(bookId, chapterIndex));
  if (raw === null) return { annotations: [], summaries: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<ReadingChapterAnnotations>;
    const normalized = {
      annotations: Array.isArray(parsed.annotations)
        ? parsed.annotations.map(normalizeAnnotation).filter((item): item is ReadingAnnotation => !!item)
        : [],
      summaries: Array.isArray(parsed.summaries)
        ? parsed.summaries.map(normalizeSummary).filter((item): item is ReadingSegmentSummary => !!item)
        : [],
    };
    if (strict && (!Array.isArray(parsed.annotations) || !Array.isArray(parsed.summaries)
      || normalized.annotations.length !== parsed.annotations.length || normalized.summaries.length !== parsed.summaries.length)) {
      throw new Error('reading-results-invalid');
    }
    return normalized;
  } catch (error) {
    if (strict) throw error;
    return { annotations: [], summaries: [] };
  }
}

export async function loadReadingNotes(bookId: string, strict = false) {
  const raw = await readRaw(readingObjectsStorage, getReadingNotesKey(bookId));
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    const normalized = Array.isArray(parsed)
      ? parsed.map(normalizeNote).filter((item): item is ReadingNote => !!item)
        .sort((left, right) => right.createdAt - left.createdAt)
      : [];
    if (strict && (!Array.isArray(parsed) || normalized.length !== parsed.length)) throw new Error('reading-notes-invalid');
    return normalized;
  } catch (error) {
    if (strict) throw error;
    return [];
  }
}

export async function loadReadingSessions() {
  const raw = await readRaw(readingObjectsStorage, READING_SESSIONS_KEY);
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.map(normalizeSession).filter((item): item is ReadingSession => !!item)
      : [];
  } catch {
    return [];
  }
}

export async function loadReadingResultActions(bookId: string): Promise<ReadingResultActionMap> {
  const raw = await readRaw(readingWorkspaceStorage, getReadingResultActionsKey(bookId));
  if (raw === null) return {};
  try {
    return normalizeActionMap(JSON.parse(raw) as unknown);
  } catch {
    return {};
  }
}

export async function scanReadingBookKeys(): Promise<ReadingStorageBookKeyIndex[]> {
  const keys = await readingObjectsStorage.getAllKeys();
  const map = new Map<string, ReadingStorageBookKeyIndex>();
  const ensure = (bookId: string) => {
    const current = map.get(bookId);
    if (current) return current;
    const entry: ReadingStorageBookKeyIndex = {
      bookId,
      chapterKeys: [],
      annotationKeys: [],
      chapterIndexes: [],
      annotationChapterIndexes: [],
    };
    map.set(bookId, entry);
    return entry;
  };

  keys.forEach((key) => {
    const chapter = parseIndexedReadingKey(key, CHAPTER_PREFIX);
    if (chapter) {
      const entry = ensure(chapter.bookId);
      entry.chapterKeys.push(key);
      entry.chapterIndexes.push(chapter.index);
      return;
    }
    const annotations = parseIndexedReadingKey(key, ANNOTATIONS_PREFIX);
    if (annotations) {
      const entry = ensure(annotations.bookId);
      entry.annotationKeys.push(key);
      entry.annotationChapterIndexes.push(annotations.index);
      return;
    }
    const notesBookId = parseNotesKey(key);
    if (notesBookId) {
      ensure(notesBookId).notesKey = key;
    }
  });

  return Array.from(map.values()).map((entry) => ({
    ...entry,
    chapterKeys: entry.chapterKeys.sort(),
    annotationKeys: entry.annotationKeys.sort(),
    chapterIndexes: Array.from(new Set(entry.chapterIndexes)).sort((left, right) => left - right),
    annotationChapterIndexes: Array.from(new Set(entry.annotationChapterIndexes)).sort((left, right) => left - right),
  }));
}

/** Raw library version, used by the diagnostics view without exposing the key. */
export async function getLibraryStorageVersion(): Promise<ReadingStorageVersion> {
  const raw = await readRaw(readingObjectsStorage, READING_LIBRARY_KEY);
  if (raw === null) return 'missing';
  try {
    return getRawStorageVersion(JSON.parse(raw) as unknown);
  } catch {
    return 'invalid';
  }
}

// ---------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------

export async function saveReadingLibrary(books: ReadingBook[]) {
  const snapshot = normalizeLibrarySnapshot(retainLocalReadingMaterialRevision(books, await loadReadingLibraryStrict()));
  await writeJson(readingObjectsStorage, READING_LIBRARY_KEY, snapshot);
  notify({ domain: 'library' });
  return snapshot.books;
}

/** Caller must already hold runReadingStoreExclusive; no network may run inside it. */
export async function saveReadingChapterWithinWrite(chapter: ReadingChapter) {
  const normalized = normalizeChapter(chapter);
  if (!normalized) throw new Error('章节数据无效。');
  const previous = await loadReadingChapter(normalized.bookId, normalized.index, true);
  if (readingMaterialSource(previous) !== readingMaterialSource(normalized)) {
    const books = await loadReadingLibraryStrict();
    if (books.some(book => book.id === normalized.bookId)) {
      // Invalidate before writing: an uncertain/failed source write must not keep old cursors valid.
      const snapshot = normalizeLibrarySnapshot(books.map(book => book.id === normalized.bookId
        ? { ...book, materialSourceRevision: nextReadingMaterialRevision() } : book));
      await writeJson(readingObjectsStorage, READING_LIBRARY_KEY, snapshot);
      notify({ domain: 'library', bookId: normalized.bookId });
    }
  }
  await writeJson(readingObjectsStorage, getReadingChapterKey(normalized.bookId, normalized.index), normalized);
  notify({ domain: 'chapter', bookId: normalized.bookId });
  return normalized;
}

export async function saveReadingAnnotations(
  bookId: string,
  chapterIndex: number,
  value: ReadingChapterAnnotations,
) {
  const normalized: ReadingChapterAnnotations = {
    annotations: value.annotations.map(normalizeAnnotation).filter((item): item is ReadingAnnotation => !!item),
    summaries: value.summaries.map(normalizeSummary).filter((item): item is ReadingSegmentSummary => !!item),
  };
  await writeJson(readingObjectsStorage, getReadingAnnotationsKey(bookId, chapterIndex), normalized);
  notify({ domain: 'annotations', bookId });
  return normalized;
}

export async function saveReadingNotes(bookId: string, notes: ReadingNote[]) {
  const normalized = notes.map(normalizeNote).filter((item): item is ReadingNote => !!item);
  await writeJson(readingObjectsStorage, getReadingNotesKey(bookId), normalized);
  notify({ domain: 'notes', bookId });
  return normalized;
}

export async function saveReadingSessions(sessions: ReadingSession[]) {
  const normalized = sessions.map(normalizeSession).filter((item): item is ReadingSession => !!item).slice(-500);
  await writeJson(readingObjectsStorage, READING_SESSIONS_KEY, normalized);
  notify({ domain: 'sessions' });
  return normalized;
}

export async function saveReadingResultActions(bookId: string, actions: ReadingResultActionMap) {
  const normalized = normalizeActionMap(actions);
  await writeJson(readingWorkspaceStorage, getReadingResultActionsKey(bookId), normalized);
  notify({ domain: 'resultActions', bookId });
  return normalized;
}

/** Remove every per-book key (chapters, annotations, notes, result actions). */
export async function removeBookData(bookId: string) {
  const index = await scanReadingBookKeys();
  const target = index.find((entry) => entry.bookId === bookId);
  const keys = [
    ...(target?.chapterKeys ?? []),
    ...(target?.annotationKeys ?? []),
    target?.notesKey,
    getReadingResultActionsKey(bookId),
  ].filter((key): key is string => !!key);
  await readingObjectsStorage.multiRemove(keys);
  notify({ domain: 'chapter', bookId });
  notify({ domain: 'annotations', bookId });
  notify({ domain: 'notes', bookId });
  notify({ domain: 'resultActions', bookId });
}

// ---------------------------------------------------------------------------
// Migrate
// ---------------------------------------------------------------------------

export async function migrateReadingStorageIfNeeded() {
  await readingObjectsStorage.removeItem(READING_AI_LEGACY_DEBUG_KEY).catch(() => undefined);
  const raw = await readRaw(readingObjectsStorage, READING_LIBRARY_KEY);
  if (raw === null) {
    await writeJson(readingObjectsStorage, READING_LIBRARY_KEY, emptyLibrarySnapshot());
    notify({ domain: 'library' });
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    await writeJson(readingObjectsStorage, READING_LIBRARY_KEY, emptyLibrarySnapshot());
    notify({ domain: 'library' });
    return [];
  }
  const snapshot = normalizeLibrarySnapshot(parsed);
  const needsWrite =
    Array.isArray(parsed) ||
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as Partial<ReadingLibrarySnapshot>).version !== READING_STORAGE_VERSION ||
    JSON.stringify(snapshot.books) !== JSON.stringify((parsed as Partial<ReadingLibrarySnapshot>).books ?? parsed);
  if (needsWrite) {
    await writeJson(readingObjectsStorage, READING_LIBRARY_KEY, snapshot);
    notify({ domain: 'library' });
  }

  const keyIndex = await scanReadingBookKeys();
  await Promise.all(keyIndex.filter((entry) => !!entry.notesKey).map(async (entry) => {
    const notes = await loadReadingNotes(entry.bookId);
    await saveReadingNotes(entry.bookId, notes);
  }));

  return snapshot.books;
}

/** Grouped facade for callers that prefer one entry point over named imports. */
export const readingRepo = {
  // read
  loadReadingLibrary,
  loadReadingLibraryStrict,
  loadReadingChapter,
  loadReadingAnnotations,
  loadReadingNotes,
  loadReadingSessions,
  loadReadingResultActions,
  scanReadingBookKeys,
  getLibraryStorageVersion,
  // write
  saveReadingLibrary,
  saveReadingChapterWithinWrite,
  saveReadingAnnotations,
  saveReadingNotes,
  saveReadingSessions,
  saveReadingResultActions,
  removeBookData,
  // subscribe
  getReadingStorageRevision,
  subscribeReadingStorage,
  // migrate
  migrateReadingStorageIfNeeded,
};
