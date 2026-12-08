/**
 * Shared JSON/string codecs for the repository layer.
 *
 * Every migrated store used to repeat `getItem` + `JSON.parse` +
 * `JSON.stringify` + `setItem` with slightly different fallbacks. The codecs
 * below fix one policy:
 *
 * - missing / empty value        → the caller's fallback
 * - malformed JSON, lenient mode → the caller's fallback
 * - malformed JSON, strict mode  → throw (the caller decides how loud to fail)
 *
 * Storage is passed in as a structural port so repositories own the concrete
 * storage import and tests can inject a fake.
 */

export type JsonStoragePort = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

export type CodecOptions = {
  /** Throw on malformed JSON instead of returning the fallback. */
  strict?: boolean;
};

export type CodecErrorCode = 'MALFORMED_JSON';

export class StorageCodecError extends Error {
  readonly code: CodecErrorCode;

  constructor(code: CodecErrorCode, key: string, cause?: unknown) {
    super(`storage codec: ${code} (${key})`);
    this.name = 'StorageCodecError';
    this.code = code;
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

export async function readRaw(
  storage: JsonStoragePort,
  key: string,
): Promise<string | null> {
  const raw = await storage.getItem(key);
  return raw === null || raw === '' ? null : raw;
}

export async function readJson<T>(
  storage: JsonStoragePort,
  key: string,
  fallback: T,
  options: CodecOptions = {},
): Promise<T> {
  const raw = await readRaw(storage, key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    if (options.strict) throw new StorageCodecError('MALFORMED_JSON', key, error);
    return fallback;
  }
}

export async function writeJson<T>(
  storage: JsonStoragePort,
  key: string,
  value: T,
): Promise<void> {
  await storage.setItem(key, JSON.stringify(value));
}

export async function readString(
  storage: JsonStoragePort,
  key: string,
  fallback = '',
): Promise<string> {
  return (await readRaw(storage, key)) ?? fallback;
}

export async function writeString(
  storage: JsonStoragePort,
  key: string,
  value: string,
): Promise<void> {
  await storage.setItem(key, value);
}

export async function readNumber(
  storage: JsonStoragePort,
  key: string,
  fallback: number | null = null,
  options: CodecOptions = {},
): Promise<number | null> {
  const raw = await readRaw(storage, key);
  if (raw === null) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    if (options.strict) throw new StorageCodecError('MALFORMED_JSON', key);
    return fallback;
  }
  return parsed;
}

export async function remove(
  storage: JsonStoragePort,
  key: string,
): Promise<void> {
  await storage.removeItem(key);
}
