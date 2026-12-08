import {
  loadReadingResultActions,
  saveReadingResultActions,
} from '../data/readingRepo';

export type { ReadingResultActionMap } from '../data/readingRepo';
export { loadReadingResultActions, saveReadingResultActions } from '../data/readingRepo';

export async function markReadingResultNotebookSaved(bookId: string, resultId: string, notebookEntryId: string) {
  const actions = await loadReadingResultActions(bookId);
  const now = Date.now();
  return saveReadingResultActions(bookId, {
    ...actions,
    [resultId]: {
      ...actions[resultId],
      resultId,
      notebookEntryId,
      notebookSavedAt: actions[resultId]?.notebookSavedAt ?? now,
      updatedAt: now,
    },
  });
}

export async function markReadingResultMemorySaved(bookId: string, resultId: string, memoryId: string) {
  const actions = await loadReadingResultActions(bookId);
  const now = Date.now();
  return saveReadingResultActions(bookId, {
    ...actions,
    [resultId]: {
      ...actions[resultId],
      resultId,
      memoryId,
      memorySavedAt: actions[resultId]?.memorySavedAt ?? now,
      updatedAt: now,
    },
  });
}
