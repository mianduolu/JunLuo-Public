import * as SQLite from 'expo-sqlite';
import { initializeScheduleDatabase } from './scheduleDatabaseSchema';

import {
  SCHEDULE_SEMANTIC_DATABASE_NAME,
} from '../sync/syncScheduleSemanticSql';

let scheduleDatabasePromise: Promise<SQLite.SQLiteDatabase> | undefined;

export async function getScheduleDatabase() {
  if (!scheduleDatabasePromise) {
    let openedDatabase: SQLite.SQLiteDatabase | undefined;
    const openingDatabasePromise = SQLite.openDatabaseAsync(
      SCHEDULE_SEMANTIC_DATABASE_NAME,
    ).then(async (database) => {
      openedDatabase = database;
      await initializeScheduleDatabase(database);
      return database;
    });
    const retryableDatabasePromise = openingDatabasePromise.catch(async (error: unknown) => {
      try {
        await openedDatabase?.closeAsync();
      } catch {
        // Keep the original open or initialization error if closing fails too.
      }
      if (scheduleDatabasePromise === retryableDatabasePromise) scheduleDatabasePromise = undefined;
      throw error;
    });
    scheduleDatabasePromise = retryableDatabasePromise;
  }
  return scheduleDatabasePromise;
}

export async function closeScheduleDatabase() {
  if (!scheduleDatabasePromise) return;
  const database = await scheduleDatabasePromise;
  scheduleDatabasePromise = undefined;
  await database.closeAsync();
}
