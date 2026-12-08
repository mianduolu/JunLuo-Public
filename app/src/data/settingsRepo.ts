/**
 * Settings / tools-preference repository.
 *
 * Owns the preference keys for the migrated stores
 * (`tools/browserStore`, `tools/workflowStore`, `tools/toolPermissionStore`)
 * and the appearance settings (`backgrounds/BackgroundPreferences`,
 * `fonts/FontPreferences`, `weather/WeatherAnimationPreferences`) plus the
 * weather observation cache.
 *
 * Callers address a logical domain, never a raw key. Each domain keeps the
 * storage port it was already synced through, so routing through the repo does
 * not change sync capture. Reads/writes go through the shared codecs, and every
 * write emits a change signal for subscribers.
 *
 * Public surface:
 *   read    readJson / readRaw / readString / readNumber
 *   write   writeJson / writeString / remove
 *   subscribe  subscribe / subscribeAll
 *   migrate migrate / clearLegacyWeatherCaches
 */

import { appearanceBackgroundStorageBridge as backgroundStorage } from '../sync/misc/appearance/syncAppearanceBackgroundStorageBridge';
import { appearanceFontStorageBridge as fontStorage } from '../sync/misc/appearance/syncAppearanceFontsStorageBridge';
import { appearanceWeatherStorageBridge as weatherStorage } from '../sync/misc/appearance/syncAppearanceWeatherStorageBridge';
import { toolsWorkspaceStorageBridge as toolsWorkspaceStorage } from '../sync/misc/tools/syncToolsWorkspaceStorageBridge';
import { readJson, readNumber, readRaw, remove, writeJson } from './codec';
import type { JsonStoragePort } from './codec';
import {
  LEGACY_WEATHER_CACHE_KEYS,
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

/** Port with the multi-key removal the legacy weather cleanup needs. */
type MultiRemovePort = {
  multiRemove(keys: readonly string[]): Promise<void>;
};

/**
 * Every domain keeps the bridge that already captured its writes for sync.
 * Never point a domain at another bridge: the capture rules are key-specific.
 */
const STORAGE_PORTS: Record<SettingsStorageDomain, JsonStoragePort> = {
  browserRecords: toolsWorkspaceStorage,
  workflows: toolsWorkspaceStorage,
  toolPermissions: toolsWorkspaceStorage,
  backgroundSettings: backgroundStorage,
  fontChoice: fontStorage,
  weatherAnimationEnabled: weatherStorage,
  weatherObservation: weatherStorage,
};

/** Domains stored as plain strings rather than JSON payloads. */
const STRING_DOMAINS: ReadonlySet<SettingsStorageDomain> = new Set([
  'fontChoice',
  'weatherAnimationEnabled',
]);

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

function portOf(domain: SettingsStorageDomain) {
  return STORAGE_PORTS[domain];
}

export const settingsRepo = {
  async readJson<T>(
    domain: SettingsStorageDomain,
    fallback: T,
    options: { strict?: boolean } = {},
  ): Promise<T> {
    return readJson(portOf(domain), keyOf(domain), fallback, options);
  },

  async readRaw(domain: SettingsStorageDomain): Promise<string | null> {
    return readRaw(portOf(domain), keyOf(domain));
  },

  async readString(domain: SettingsStorageDomain, fallback = ''): Promise<string> {
    return (await readRaw(portOf(domain), keyOf(domain))) ?? fallback;
  },

  async readNumber(
    domain: SettingsStorageDomain,
    fallback: number | null = null,
  ): Promise<number | null> {
    return readNumber(portOf(domain), keyOf(domain), fallback);
  },

  async writeJson<T>(domain: SettingsStorageDomain, value: T): Promise<void> {
    await writeJson(portOf(domain), keyOf(domain), value);
    notify(domain);
  },

  /** Write a plain string domain (font choice, on/off switches). */
  async writeString(domain: SettingsStorageDomain, value: string): Promise<void> {
    await portOf(domain).setItem(keyOf(domain), value);
    notify(domain);
  },

  async remove(domain: SettingsStorageDomain): Promise<void> {
    await remove(portOf(domain), keyOf(domain));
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
   * Remove the retired weather cache keys once. Part of the weather domain's
   * migration path, so the caller never touches the bridge.
   */
  async clearLegacyWeatherCaches(): Promise<void> {
    const port = weatherStorage as typeof weatherStorage & MultiRemovePort;
    await port.multiRemove(LEGACY_WEATHER_CACHE_KEYS);
  },

  /**
   * Canonicalise the JSON payload of every known key. Unreadable payloads are
   * reported and left untouched so a migration can never destroy user data.
   * Plain-string domains have no canonical form and are only scanned.
   */
  async migrate(): Promise<SettingsMigrationReport> {
    const report: SettingsMigrationReport = { scanned: 0, rewritten: 0, invalid: [] };
    for (const domain of SETTINGS_STORAGE_DOMAINS) {
      const raw = await readRaw(portOf(domain), keyOf(domain));
      if (raw === null) continue;
      report.scanned += 1;
      if (STRING_DOMAINS.has(domain)) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        report.invalid.push(domain);
        continue;
      }
      const canonical = JSON.stringify(parsed);
      if (canonical !== raw) {
        await writeJson(portOf(domain), keyOf(domain), parsed);
        report.rewritten += 1;
      }
    }
    return report;
  },
};
