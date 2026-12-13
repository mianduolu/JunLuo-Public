import * as SQLite from 'expo-sqlite';

import { initializeTodoDatabase } from './todoDatabaseSchema';

export const TODO_DATABASE_NAME = 'junluo-todo.db' as const;

let todoDatabasePromise: Promise<SQLite.SQLiteDatabase> | undefined;

async function openTodoDatabase() {
  const database = await SQLite.openDatabaseAsync(TODO_DATABASE_NAME);
  try {
    await initializeTodoDatabase(database);
    return database;
  } catch (error) {
    try {
      await database.closeAsync();
    } catch {
      // Releasing the handle must not hide the initialization error.
    }
    throw error;
  }
}

export function getTodoDatabase() {
  if (!todoDatabasePromise) {
    const opening = openTodoDatabase().catch((error: unknown) => {
      if (todoDatabasePromise === opening) todoDatabasePromise = undefined;
      throw error;
    });
    todoDatabasePromise = opening;
  }
  return todoDatabasePromise;
}

export async function closeTodoDatabase() {
  const current = todoDatabasePromise;
  todoDatabasePromise = undefined;
  if (!current) return;
  const database = await current;
  await database.closeAsync();
}
