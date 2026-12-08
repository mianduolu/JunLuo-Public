// Database handle, schema initialization and backup/import lifecycle.
import * as SQLite from 'expo-sqlite';
import { serializeMemoryDatabaseWrites } from '../memoryDatabaseWrites';
import { openDatabaseImportSource, type DatabaseImportSource } from '../../backup/sqliteBackupFiles';
import { initializeMemoryDatabase } from '../memoryDatabaseSchema';
import { isRuntimeWorkloadStageEnabled, runtimeWorkloadDiagnosticsEnabled } from '../../runtime/runtimeWorkloadDiagnostics';
import { observeDatabaseWorkload, observeSlowDatabaseWorkload, type DatabaseWorkloadStage } from '../../runtime/databaseWorkloadDiagnostics';
import { memoryDatabaseRuntime } from './shared';

let databasePromise: Promise<SQLite.SQLiteDatabase> | undefined;

export const MEMORY_DATABASE_DIAGNOSTIC_SOURCES = [
  'store',
  'worker',
  'ingestion',
  'sync_capture',
  'continuity',
  'embedding',
  'current_state',
  'style',
  'continuation',
  'topic_profile',
  'voice',
] as const;
export type MemoryDatabaseDiagnosticSource =
  typeof MEMORY_DATABASE_DIAGNOSTIC_SOURCES[number];

const MEMORY_DATABASE_DIAGNOSTIC_STAGES: Record<
  MemoryDatabaseDiagnosticSource,
  DatabaseWorkloadStage
> = {
  store: 'database.memory.store_write',
  worker: 'database.memory.worker_write',
  ingestion: 'database.memory.ingestion_write',
  sync_capture: 'database.memory.sync_capture_write',
  continuity: 'database.memory.continuity_write',
  embedding: 'database.memory.embedding_write',
  current_state: 'database.memory.current_state_write',
  style: 'database.memory.style_write',
  continuation: 'database.memory.continuation_write',
  topic_profile: 'database.memory.topic_profile_write',
  voice: 'database.memory.voice_write',
};
const MEMORY_DATABASE_WRITE_METHODS = new Set<PropertyKey>([
  'execAsync',
  'runAsync',
  'withExclusiveTransactionAsync',
  'withTransactionAsync',
]);
const MEMORY_DATABASE_SLOW_OPERATION_METHODS = new Set<PropertyKey>([
  'execAsync',
  'getAllAsync',
  'getFirstAsync',
  'runAsync',
]);
const MEMORY_DATABASE_SLOW_TRANSACTION_METHODS = new Set<PropertyKey>([
  'withExclusiveTransactionAsync',
  'withTransactionAsync',
]);
const MEMORY_DATABASE_SLOW_STAGES = Object.fromEntries(
  MEMORY_DATABASE_DIAGNOSTIC_SOURCES.map((source) => [source, {
    operation: `database.memory.${source}_operation_slow` as DatabaseWorkloadStage,
    transaction: `database.memory.${source}_transaction_slow` as DatabaseWorkloadStage,
  }]),
) as Record<MemoryDatabaseDiagnosticSource, {
  operation: DatabaseWorkloadStage;
  transaction: DatabaseWorkloadStage;
}>;
const memoryDatabaseDiagnosticViews = new WeakMap<
  SQLite.SQLiteDatabase,
  Map<MemoryDatabaseDiagnosticSource, SQLite.SQLiteDatabase>
>();

function memoryDatabaseDiagnosticView(
  database: SQLite.SQLiteDatabase,
  source: MemoryDatabaseDiagnosticSource,
) {
  if (
    !runtimeWorkloadDiagnosticsEnabled
    || (
      !isRuntimeWorkloadStageEnabled(MEMORY_DATABASE_DIAGNOSTIC_STAGES[source])
      && !isRuntimeWorkloadStageEnabled(MEMORY_DATABASE_SLOW_STAGES[source].operation)
      && !isRuntimeWorkloadStageEnabled(MEMORY_DATABASE_SLOW_STAGES[source].transaction)
    )
  ) return database;
  let views = memoryDatabaseDiagnosticViews.get(database);
  if (!views) {
    views = new Map();
    memoryDatabaseDiagnosticViews.set(database, views);
  }
  const existing = views.get(source);
  if (existing) return existing;
  const methodCache = new Map<PropertyKey, unknown>();
  const view = new Proxy(database, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      const cached = methodCache.get(property);
      if (cached) return cached;
      const writeStageEnabled = MEMORY_DATABASE_WRITE_METHODS.has(property)
        && isRuntimeWorkloadStageEnabled(MEMORY_DATABASE_DIAGNOSTIC_STAGES[source]);
      const slowStage = MEMORY_DATABASE_SLOW_TRANSACTION_METHODS.has(property)
        ? MEMORY_DATABASE_SLOW_STAGES[source].transaction
        : MEMORY_DATABASE_SLOW_OPERATION_METHODS.has(property)
          ? MEMORY_DATABASE_SLOW_STAGES[source].operation
          : null;
      const bound = writeStageEnabled || slowStage
        ? (...args: unknown[]) => {
          const operation = () => value.apply(target, args);
          const observedWrite = () => writeStageEnabled
            ? observeDatabaseWorkload(MEMORY_DATABASE_DIAGNOSTIC_STAGES[source], operation)
            : operation();
          return slowStage && isRuntimeWorkloadStageEnabled(slowStage)
            ? observeSlowDatabaseWorkload(slowStage, observedWrite)
            : observedWrite();
        }
        : value.bind(target);
      methodCache.set(property, bound);
      return bound;
    },
  });
  views.set(source, view);
  return view;
}

export async function getMemoryDatabase(
  diagnosticSource: MemoryDatabaseDiagnosticSource = 'store',
) {
  if (!databasePromise) {
    let openedDatabase: SQLite.SQLiteDatabase | undefined;
    const openingDatabasePromise = observeDatabaseWorkload(
      'database.memory.open',
      () => SQLite.openDatabaseAsync('junluo-memory.db', {
        // Every statement owned by this store is finalized explicitly. Avoid
        // expo-sqlite 16.0.x's native close-time statement sweep, which can
        // crash when the database contains FTS tables.
        finalizeUnusedStatementsBeforeClosing: false,
      }).then(async (database) => {
      openedDatabase = database;
      await initializeMemoryDatabase(database, (state) => {
        memoryDatabaseRuntime.ftsAvailable = state.available;
        memoryDatabaseRuntime.ftsLastError = state.error;
      });
      return serializeMemoryDatabaseWrites(database);
      }),
    );
    const retryableDatabasePromise = openingDatabasePromise.catch(async (error) => {
      if (openedDatabase) {
        await openedDatabase.closeAsync().catch(() => undefined);
      }
      if (databasePromise === retryableDatabasePromise) {
        databasePromise = undefined;
      }
      throw error;
    });
    databasePromise = retryableDatabasePromise;
  }
  const database = await databasePromise;
  return memoryDatabaseDiagnosticView(database, diagnosticSource);
}

export async function exportMemoryDatabase() {
  const database = await getMemoryDatabase();
  return database.serializeAsync();
}

export async function importMemoryDatabase(source: DatabaseImportSource) {
  if (databasePromise) {
    const currentDatabase = await databasePromise;
    await currentDatabase.closeAsync();
    databasePromise = undefined;
  }

  const sourceDatabase = await openDatabaseImportSource(source);
  const destinationDatabase = await SQLite.openDatabaseAsync('junluo-memory.db');
  try {
    await SQLite.backupDatabaseAsync({ sourceDatabase, destDatabase: destinationDatabase });
  } finally {
    await sourceDatabase.closeAsync();
    await destinationDatabase.closeAsync();
  }
  databasePromise = undefined;
  await getMemoryDatabase();
}

export async function closeMemoryDatabaseForMaintenance() {
  if (!databasePromise) return;
  const currentDatabase = await databasePromise;
  await currentDatabase.closeAsync();
  databasePromise = undefined;
}

export async function compactMemoryDatabaseForMaintenance() {
  await closeMemoryDatabaseForMaintenance();
  const database = await SQLite.openDatabaseAsync(
    'junluo-memory.db',
    {
      useNewConnection: true,
      finalizeUnusedStatementsBeforeClosing: false,
    },
  );
  try {
    await database.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');
    await database.execAsync('VACUUM;');
    const check = await database.getFirstAsync<{ quick_check?: string }>(
      'PRAGMA quick_check;',
    );
    if (check?.quick_check !== 'ok') {
      throw new Error('记忆数据库 quick_check 未通过。');
    }
  } finally {
    await database.closeAsync();
  }
  databasePromise = undefined;
  await getMemoryDatabase();
}
