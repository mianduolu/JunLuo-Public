/**
 * Single registry for storage keys owned by the first migrated domains
 * (expense + settings/tools preferences).
 *
 * Callers must not pass raw key strings around: repositories look keys up here
 * by logical domain name. New keys for these domains belong in this file.
 */

/** SQLite file shared by the expense ledger and the AI wallet. */
export const EXPENSE_DATABASE_NAME = 'junluo-expense.db';

/** Key-value storage keys for the settings / tools-preference domain. */
export const SETTINGS_STORAGE_KEYS = {
  /** Recently visited browser pages (`tools/browserStore`). */
  browserRecords: 'junluo.tools.browser.records.v1',
  /** Saved multi-step workflows (`tools/workflowStore`). */
  workflows: 'junluo.tool.workflows.v1',
  /** Global/package/tool permission settings (`tools/toolPermissionStore`). */
  toolPermissions: 'junluo.tools.permissions.v1',
  /** Home background mode, fixed period, image and overlay tones. */
  backgroundSettings: 'junluo.backgroundSettings',
  /** Display font choice (`fonts/FontPreferences`). */
  fontChoice: 'junluo.fontChoice',
  /** Whether decorative weather animation is enabled. */
  weatherAnimationEnabled: 'junluo.weatherAnimationEnabled',
  /** Last successful weather observation cache (`utils/weather`). */
  weatherObservation: 'junluo.weather.lastSuccessful',
} as const;

export type SettingsStorageDomain = keyof typeof SETTINGS_STORAGE_KEYS;

export const SETTINGS_STORAGE_DOMAINS = Object.keys(
  SETTINGS_STORAGE_KEYS,
) as SettingsStorageDomain[];

/**
 * Retired weather-cache keys. They are removed once at startup; kept here so
 * the cleanup lives next to the key that replaced them.
 */
export const LEGACY_WEATHER_CACHE_KEYS = [
  'junluo.weather.lastSuccessful.v2',
  'junluo.weather.lastSuccessful.v3',
  'junluo.weather.lastSuccessful.v4',
] as const;
