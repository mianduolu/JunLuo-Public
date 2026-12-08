/**
 * Settings / tools-preference repository.
 *
 * Owns the preference keys for the migrated stores
 * (`tools/browserStore`, `tools/workflowStore`, `tools/toolPermissionStore`).
 * Callers address a logical domain, never a raw key. Reads/writes go through
 * the shared codecs, and every write emits a change signal for subscribers.
 *
 * Public surface (four groups):
 *   read    readJson / readRaw / readString / readNumber
 *   write   writeJson / remove
 *   subscribe  subscribe / subscribeAll
 *   migrate migrate (canonicalise JSON, never drops unreadable data)
 */

import { toolsWorkspaceStorageBridge as storage } from '../sync/syncToolsWorkspaceStorageBridge';
import { readJson, readNumber, readRaw, remove, writeJson } from './codec';
import {
  SETTINGS_STORAGE_DOMAINS,
  SETTINGS_STORAGE_KEYS,
  type SettingsStorageDomain,
} from './storageKeys';

export type SettingsChangeListener = (domain: SettingsStorageDomain) => void;

export type SettingsMigrationReport = {
  scanned: number;
  rewritten: number;
  invalid: SettingsStorageDomain[];
};

const listeners = new Set<SettingsChangeListener>();

function notify(domain: SettingsStorageDomain) {
  for (const listener of [...listeners]) {
    try {
      listener(domain);
    } catch {
      // A subscriber must never break the writer.
    }
  }
}

function keyOf(domain: SettingsStorageDomain) {
  return SETTINGS_STORAGE_KEYS[domain];
}

export const settingsRepo = {
  async readJson<T>(
    domain: SettingsStorageDomain,
    fallback: T,
    options: { strict?: boolean } = {},
  ): Promise<T> {
    return readJson(storage, keyOf(domain), fallback, options);
  },

  async readRaw(domain: SettingsStorageDomain): Promise<string | null> {
    return readRaw(storage, keyOf(domain));
  },

  async readString(domain: SettingsStorageDomain, fallback = ''): Promise<string> {
    return (await readRaw(storage, keyOf(domain))) ?? fallback;
  },

  async readNumber(
    domain: SettingsStorageDomain,
    fallback: number | null = null,
  ): Promise<number | null> {
    return readNumber(storage, keyOf(domain), fallback);
  },

  async writeJson<T>(domain: SettingsStorageDomain, value: T): Promise<void> {
    await writeJson(storage, keyOf(domain), value);
    notify(domain);
  },

  async remove(domain: SettingsStorageDomain): Promise<void> {
    await remove(storage, keyOf(domain));
    notify(domain);
  },

  /** Subscribe to one domain's writes; returns an unsubscribe function. */
  subscribe(domain: SettingsStorageDomain, listener: SettingsChangeListener) {
    const filtered: SettingsChangeListener = (changed) => {
      if (changed === domain) listener(changed);
    };
    listeners.add(filtered);
    return () => { listeners.delete(filtered); };
  },

  /** Subscribe to every migrated settings domain. */
  subscribeAll(listener: SettingsChangeListener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },

  /**
   * Canonicalise the JSON payload of every known key. Unreadable payloads are
   * reported and left untouched so a migration can never destroy user data.
   */
  async migrate(): Promise<SettingsMigrationReport> {
    const report: SettingsMigrationReport = { scanned: 0, rewritten: 0, invalid: [] };
    for (const domain of SETTINGS_STORAGE_DOMAINS) {
      const raw = await readRaw(storage, keyOf(domain));
      if (raw === null) continue;
      report.scanned += 1;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        report.invalid.push(domain);
        continue;
      }
      const canonical = JSON.stringify(parsed);
      if (canonical !== raw) {
        await writeJson(storage, keyOf(domain), parsed);
        report.rewritten += 1;
      }
    }
    return report;
  },
};
