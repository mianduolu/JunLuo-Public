/**
 * Repository layer entry point.
 *
 * Only repositories in this directory own storage keys / database handles.
 * Domain stores import from here instead of the platform storage modules.
 */

export * from './storageKeys';
export * from './codec';
export * as expenseRepo from './expenseRepo';
export * as readingRepo from './readingRepo';
export { settingsRepo } from './settingsRepo';
export type { SettingsChangeListener, SettingsMigrationReport } from './settingsRepo';
export type {
  ReadingChange,
  ReadingChangeDomain,
  ReadingResultActionMap,
  ReadingStorageVersion,
} from './readingRepo';
