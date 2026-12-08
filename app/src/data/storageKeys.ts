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
} as const;

export type SettingsStorageDomain = keyof typeof SETTINGS_STORAGE_KEYS;

export const SETTINGS_STORAGE_DOMAINS = Object.keys(
  SETTINGS_STORAGE_KEYS,
) as SettingsStorageDomain[];
