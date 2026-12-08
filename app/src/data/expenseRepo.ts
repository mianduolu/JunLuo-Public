import * as SQLite from 'expo-sqlite';
import { openDatabaseImportSource, type DatabaseImportSource } from '../backup/sqliteBackupFiles';
import {
  EXPENSE_LEDGER_FULL_CAPTURE_SCHEMA_SQL,
  EXPENSE_LEDGER_RESET_TECHNICAL_STATE_SQL,
} from '../sync/misc/expense/syncExpenseLedgerSql';
import {
  WALLET_LEDGER_FULL_CAPTURE_SCHEMA_SQL,
  WALLET_LEDGER_RESET_TECHNICAL_STATE_SQL,
} from '../sync/misc/wallet/syncWalletLedgerSql';
import { applyExpenseLedgerRecordToSqlite } from '../sync/misc/expense/syncExpenseLedgerSqliteApply';
import { EXPENSE_DATABASE_NAME } from './storageKeys';

// Expense + wallet repository.
//
// Owns the single `junluo-expense.db` connection (ledger + wallet live in the
// same file). Both legacy stores (`expense/expenseStore`, `expense/walletStore`)
// are now thin re-exports of this module, so screens, sync and backup keep the
// exact same imports while the storage boundary lives here.
//
// Public surface:
//   read    loadExpenseEntries / loadExpenseEntriesBetween / loadExpenseEntryById /
//           queryExpenseLedger / loadWallet* / loadMcp... (see exported functions)
//   write   createExpenseEntry / updateExpenseEntry / deleteExpenseEntry /
//           applyExpenseMutation / approveWallet* / createWalletSnapshot
//   migrate migrateExpenseDatabase / migrateWalletDatabase / importExpenseDatabase /
//           clearExpenseDatabase / resetWalletSyncAfterExpenseDatabaseImport / exportExpenseDatabase
//   subscribe  getExpenseLedgerRevision / notifyExpenseLedgerChanged /
//           subscribeExpenseLedgerChanged (in-process change signal used by the UI)

export type ExpenseEntryType = 'expense' | 'income' | 'refund';
export type ExpenseEntrySource = 'manual' | 'chat';

export type ExpenseEntry = {
  amount: number;
  category: string;
  createdAt: number;
  id: string;
  note: string;
  occurredAt: number;
  source: ExpenseEntrySource;
  type: ExpenseEntryType;
  updatedAt: number;
  originalExpenseId?: string | null;
};

export type ExpenseDraft = Omit<ExpenseEntry, 'createdAt' | 'id' | 'updatedAt'>;

type ExpenseRow = {
  amount: number;
  category: string;
  created_at: number;
  id: string;
  note: string;
  occurred_at: number;
  source: ExpenseEntrySource;
  type: ExpenseEntryType;
  updated_at: number;
  original_expense_id?: string | null;
};

let expenseDatabasePromise: Promise<SQLite.SQLiteDatabase> | undefined;
let expenseLedgerRevision = 0;
const expenseLedgerListeners = new Set<() => void>();

export function getExpenseLedgerRevision() { return expenseLedgerRevision; }

/** In-process change signal: UI/sync consumers subscribe instead of polling. */
export function subscribeExpenseLedgerChanged(listener: () => void) {
  expenseLedgerListeners.add(listener);
  return () => { expenseLedgerListeners.delete(listener); };
}

export function notifyExpenseLedgerChanged() {
  expenseLedgerRevision += 1;
  for (const listener of [...expenseLedgerListeners]) {
    try { listener(); } catch { /* a subscriber must not break the writer */ }
  }
}

function makeId() {
  return `expense-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function fromRow(row: ExpenseRow): ExpenseEntry {
  return {
    amount: row.amount,
    category: row.category,
    createdAt: row.created_at,
    id: row.id,
    note: row.note,
    occurredAt: row.occurred_at,
    source: row.source,
    type: row.type,
    updatedAt: row.updated_at,
    originalExpenseId: row.original_expense_id ?? null,
  };
}

async function getExpenseDatabaseInstance() {
  if (!expenseDatabasePromise) {
    expenseDatabasePromise = SQLite.openDatabaseAsync(EXPENSE_DATABASE_NAME).then(async (database) => {
      try {
        await migrateExpenseDatabase(database);
        return database;
      } catch (error) {
        await database.closeAsync().catch(() => undefined);
        throw error;
      }
    }).catch((error: unknown) => {
      expenseDatabasePromise = undefined;
      throw error;
    });
  }
  return expenseDatabasePromise;
}

export async function migrateExpenseDatabase(database: SQLite.SQLiteDatabase) {
  await database.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.execAsync(`
        CREATE TABLE IF NOT EXISTS expense_entries (
          id TEXT PRIMARY KEY NOT NULL,
          type TEXT NOT NULL DEFAULT 'expense',
          amount REAL NOT NULL,
          category TEXT NOT NULL DEFAULT '其他',
          note TEXT NOT NULL DEFAULT '',
          occurred_at INTEGER NOT NULL,
          source TEXT NOT NULL DEFAULT 'manual',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          original_expense_id TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_expense_occurred_at
          ON expense_entries(occurred_at DESC);
      `);
      const columns = await transaction.getAllAsync<{ name: string }>(
        'PRAGMA table_info(expense_entries)',
      );
      if (!columns.some((column) => column.name === 'original_expense_id')) {
        await transaction.execAsync('ALTER TABLE expense_entries ADD COLUMN original_expense_id TEXT');
      }
      const hasMetadata = await transaction.getFirstAsync<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'expense_sync_schema_meta'",
      );
      if (hasMetadata) {
        const metadata = await transaction.getFirstAsync<{
          storage_schema_version: number; capture_schema_version: number;
        }>('SELECT storage_schema_version, capture_schema_version FROM expense_sync_schema_meta WHERE singleton_id = 1');
        if ((metadata?.storage_schema_version ?? 0) > 2 || (metadata?.capture_schema_version ?? 0) > 2) {
          throw new Error('expense.ledger schema is newer than this application');
        }
      }
      await transaction.execAsync(EXPENSE_LEDGER_FULL_CAPTURE_SCHEMA_SQL);
      await transaction.execAsync('CREATE INDEX IF NOT EXISTS idx_expense_original ON expense_entries(original_expense_id)');
  });
}

export async function getExpenseDatabase() {
  return getExpenseDatabaseInstance();
}

export async function exportExpenseDatabase() {
  const database = await getExpenseDatabaseInstance();
  return database.serializeAsync();
}

export async function importExpenseDatabase(sourceFile: DatabaseImportSource) {
  if (expenseDatabasePromise) {
    const openDatabase = await expenseDatabasePromise;
    await openDatabase.closeAsync();
    expenseDatabasePromise = undefined;
  }
  const source = await openDatabaseImportSource(sourceFile);
  const destination = await SQLite.openDatabaseAsync(EXPENSE_DATABASE_NAME);
  try {
    await SQLite.backupDatabaseAsync({ sourceDatabase: source, destDatabase: destination });
  } finally {
    await source.closeAsync();
    await destination.closeAsync();
  }
  expenseDatabasePromise = undefined;
  const importedDatabase = await getExpenseDatabaseInstance();
  await importedDatabase.execAsync(EXPENSE_LEDGER_RESET_TECHNICAL_STATE_SQL);
  await resetWalletSyncAfterExpenseDatabaseImport();
  notifyExpenseLedgerChanged();
}

export async function clearExpenseDatabase() {
  const database = await getWalletDatabaseInstance();
  await database.withExclusiveTransactionAsync(async (transaction) => {
    await transaction.execAsync(`
      UPDATE expense_sync_runtime
      SET capture_enabled = 0, suppress_capture = 0;
      UPDATE wallet_sync_runtime
      SET capture_enabled = 0, suppress_capture = 0;
      DELETE FROM wallet_decision_reviews;
      DELETE FROM wallet_snapshots;
      DELETE FROM wallet_transactions;
      DELETE FROM wallet_holdings;
      DELETE FROM wallet_decisions;
      DELETE FROM wallet_preferences;
      DELETE FROM ai_wallets;
      DELETE FROM expense_entries;
      ${EXPENSE_LEDGER_RESET_TECHNICAL_STATE_SQL}
      ${WALLET_LEDGER_RESET_TECHNICAL_STATE_SQL}
    `);
  });
  notifyExpenseLedgerChanged();
}

export async function createExpenseEntry(draft: ExpenseDraft) {
  const result = await applyExpenseMutation({
    action: draft.type === 'refund' ? 'refund' : 'create',
    id: makeId(), draft, executionAt: Date.now(),
    originalExpected: draft.originalExpenseId
      ? await loadExpenseEntryById(draft.originalExpenseId) ?? undefined : undefined,
  });
  if (result.status !== 'saved' || !result.entry) throw new Error(result.code);
  return result.entry;
}

export async function deleteExpenseEntry(entryId: string) {
  const expected = await loadExpenseEntryById(entryId);
  const result = await applyExpenseMutation({
    action: 'delete', id: entryId, expected: expected ?? undefined, executionAt: Date.now(),
  });
  if (result.status !== 'saved') throw new Error(result.code);
}

export async function updateExpenseEntry(entryId: string, draft: ExpenseDraft) {
  const expected = await loadExpenseEntryById(entryId);
  const result = await applyExpenseMutation({
    action: 'update', id: entryId, draft, expected: expected ?? undefined, executionAt: Date.now(),
    originalExpected: draft.originalExpenseId
      ? await loadExpenseEntryById(draft.originalExpenseId) ?? undefined : undefined,
  });
  if (result.status !== 'saved') throw new Error(result.code);
}

export async function loadExpenseEntries(limit = 100) {
  const database = await getExpenseDatabaseInstance();
  const rows = await database.getAllAsync<ExpenseRow>(
    'SELECT * FROM expense_entries ORDER BY occurred_at DESC, id DESC LIMIT ?',
    limit,
  );
  return rows.map(fromRow);
}

export async function loadExpenseEntriesBetween(startAt: number, endAt: number) {
  const database = await getExpenseDatabaseInstance();
  const rows = await database.getAllAsync<ExpenseRow>(
    'SELECT * FROM expense_entries WHERE occurred_at >= ? AND occurred_at < ? ORDER BY occurred_at DESC, id DESC',
    startAt,
    endAt,
  );
  return rows.map(fromRow);
}

type ExpenseSql = Pick<SQLite.SQLiteDatabase, 'getFirstAsync' | 'getAllAsync' | 'runAsync'>;

async function entryFromDatabase(database: ExpenseSql, id: string) {
  const row = await database.getFirstAsync<ExpenseRow>('SELECT * FROM expense_entries WHERE id = ?', id);
  return row ? fromRow(row) : null;
}

export async function loadExpenseEntryById(id: string) {
  return entryFromDatabase(await getExpenseDatabaseInstance(), id);
}

export type ExpenseLedgerCursor = { occurredAt: number; id: string };
export type ExpenseLedgerTotals = { income: number; expense: number; refund: number; netExpense: number };

export async function queryExpenseLedger(input: {
  startAt: number; endAt: number; category?: string;
  cursor?: ExpenseLedgerCursor; limit?: number;
}) {
  if (!Number.isSafeInteger(input.startAt) || !Number.isSafeInteger(input.endAt)
    || input.startAt < 0 || input.endAt < input.startAt) throw new Error('INVALID_RANGE');
  const limit = Math.max(1, Math.min(100, Math.trunc(input.limit ?? 50)));
  if (!Number.isFinite(limit)) throw new Error('INVALID_LIMIT');
  if (input.cursor && (!Number.isSafeInteger(input.cursor.occurredAt)
    || input.cursor.occurredAt < 0 || !input.cursor.id)) throw new Error('INVALID_CURSOR');
  const where = 'occurred_at >= ? AND occurred_at < ?'
    + (input.category !== undefined ? ' AND category = ?' : '');
  const parameters: (number | string)[] = [input.startAt, input.endAt];
  if (input.category !== undefined) parameters.push(input.category);
  const pageWhere = input.cursor
    ? where + ' AND (occurred_at < ? OR (occurred_at = ? AND id < ?))' : where;
  const pageParameters = input.cursor
    ? [...parameters, input.cursor.occurredAt, input.cursor.occurredAt, input.cursor.id, limit + 1]
    : [...parameters, limit + 1];
  const database = await getExpenseDatabaseInstance();
  let result!: {
    entries: ExpenseEntry[]; totals: ExpenseLedgerTotals;
    hasMore: boolean; nextCursor: ExpenseLedgerCursor | null; revision: number;
  };
  await database.withExclusiveTransactionAsync(async (transaction) => {
    const revision = getExpenseLedgerRevision();
    const sums = await transaction.getFirstAsync<{ income: number; expense: number; refund: number }>(
      `SELECT COALESCE(SUM(CASE WHEN type = 'income' THEN ROUND(amount * 100) ELSE 0 END), 0) AS income,
       COALESCE(SUM(CASE WHEN type = 'expense' THEN ROUND(amount * 100) ELSE 0 END), 0) AS expense,
       COALESCE(SUM(CASE WHEN type = 'refund' THEN ROUND(amount * 100) ELSE 0 END), 0) AS refund
       FROM expense_entries WHERE ${where}`, ...parameters,
    );
    const rows = await transaction.getAllAsync<ExpenseRow>(
      `SELECT * FROM expense_entries WHERE ${pageWhere} ORDER BY occurred_at DESC, id DESC LIMIT ?`,
      ...pageParameters,
    );
    const entries = rows.slice(0, limit).map(fromRow);
    const last = entries.at(-1);
    const hasMore = rows.length > limit;
    result = { entries, hasMore, revision,
      nextCursor: hasMore && last ? { occurredAt: last.occurredAt, id: last.id } : null,
      totals: { income: (sums?.income ?? 0) / 100, expense: (sums?.expense ?? 0) / 100,
        refund: (sums?.refund ?? 0) / 100,
        netExpense: ((sums?.expense ?? 0) - (sums?.refund ?? 0)) / 100 },
    };
  });
  return result;
}

export type ExpenseMutationInput = {
  action: 'create' | 'update' | 'delete' | 'refund';
  id: string; draft?: ExpenseDraft; expected?: ExpenseEntry; originalExpected?: ExpenseEntry;
  executionAt: number; reconcileOnly?: boolean;
};
export type ExpenseMutationResult = {
  status: 'saved' | 'conflict' | 'unknown' | 'failed'; entry?: ExpenseEntry; code?: string;
};

function sameEntry(left: ExpenseEntry | null, right: ExpenseEntry | undefined) {
  return Boolean(left && right && left.id === right.id && left.type === right.type
    && left.amount === right.amount && left.category === right.category && left.note === right.note
    && left.source === right.source && left.occurredAt === right.occurredAt
    && left.createdAt === right.createdAt && left.updatedAt === right.updatedAt
    && (left.originalExpenseId ?? null) === (right.originalExpenseId ?? null));
}

function mutationEntry(input: ExpenseMutationInput): ExpenseEntry | null {
  if (input.action === 'delete') return null;
  const draft = input.draft;
  const unchangedAmount = input.action === 'update' && draft?.amount === input.expected?.amount;
  if (!draft || !Number.isFinite(draft.amount) || (!unchangedAmount && !Number.isSafeInteger(Math.round(draft.amount * 100)))
    || draft.amount < 0 || (Math.round(draft.amount * 100) <= 0
      && !(input.action === 'update' && input.expected?.amount === 0 && draft.amount === 0))
    || !Number.isSafeInteger(draft.occurredAt) || draft.occurredAt < 0
    || !['expense', 'income', 'refund'].includes(draft.type)
    || !['manual', 'chat'].includes(draft.source)
    || typeof draft.note !== 'string' || typeof draft.category !== 'string'
    || (input.action === 'refund' && draft.type !== 'refund')
    || (input.action === 'create' && draft.type === 'refund')
    || (draft.originalExpenseId != null && (draft.type !== 'refund'
      || typeof draft.originalExpenseId !== 'string' || !draft.originalExpenseId
      || draft.originalExpenseId === input.id))) throw new Error('INVALID_DRAFT');
  return { ...draft, id: input.id, amount: unchangedAmount ? draft.amount : Math.round(draft.amount * 100) / 100,
    category: draft.category, note: draft.note,
    originalExpenseId: draft.originalExpenseId ?? null,
    createdAt: input.action === 'update' ? input.expected!.createdAt : input.executionAt,
    updatedAt: input.action === 'update'
      ? Math.max(input.executionAt, input.expected!.updatedAt + 1) : input.executionAt };
}

async function reconcileMutation(database: ExpenseSql, input: ExpenseMutationInput, entry: ExpenseEntry | null): Promise<ExpenseMutationResult> {
  const current = await entryFromDatabase(database, input.id);
  if (entry && sameEntry(current, entry)) return { status: 'saved', entry: current!, code: 'ALREADY_SAVED' };
  if (current && !sameEntry(current, input.expected)) return { status: 'conflict', code: 'VERSION_CHANGED' };
  return { status: 'unknown', code: input.action === 'delete' && !current
    ? 'DELETE_UNVERIFIABLE' : 'NO_EXECUTION_EVIDENCE' };
}

async function validateRefundLimit(database: ExpenseSql, input: ExpenseMutationInput, entry: ExpenseEntry) {
  if (!entry.originalExpenseId) return null;
  const original = await entryFromDatabase(database, entry.originalExpenseId);
  if (!original) return 'ORIGINAL_MISSING';
  if (original.type !== 'expense') return 'ORIGINAL_NOT_EXPENSE';
  if (!sameEntry(original, input.originalExpected)) return 'ORIGINAL_VERSION_CHANGED';
  const total = await database.getFirstAsync<{ cents: number }>(
    "SELECT COALESCE(SUM(ROUND(amount * 100)), 0) AS cents FROM expense_entries WHERE type = 'refund' AND original_expense_id = ? AND id <> ?",
    entry.originalExpenseId, entry.id,
  );
  return (total?.cents ?? 0) + Math.round(entry.amount * 100) > Math.round(original.amount * 100)
    ? 'REFUND_LIMIT' : null;
}

export async function applyExpenseMutation(input: ExpenseMutationInput): Promise<ExpenseMutationResult> {
  if (!input.id || input.id.length > 220 || /[\r\n\0]/u.test(input.id)
    || !Number.isSafeInteger(input.executionAt) || input.executionAt < 0
    || !['create', 'update', 'delete', 'refund'].includes(input.action)) return { status: 'failed', code: 'INVALID_INPUT' };
  if ((input.action === 'update' || input.action === 'delete') && (!input.expected || input.expected.id !== input.id)) {
    return { status: 'conflict', code: 'EXPECTED_REQUIRED' };
  }
  let entry: ExpenseEntry | null;
  try { entry = mutationEntry(input); } catch { return { status: 'failed', code: 'INVALID_DRAFT' }; }
  let database: SQLite.SQLiteDatabase;
  try { database = await getExpenseDatabaseInstance(); } catch { return { status: 'failed', code: 'DATABASE_UNAVAILABLE' }; }
  if (input.reconcileOnly) {
    try { return await reconcileMutation(database, input, entry); }
    catch { return { status: 'unknown', code: 'READ_UNAVAILABLE' }; }
  }
  let wrote = false;
  let result: ExpenseMutationResult = { status: 'failed', code: 'NOT_APPLIED' };
  try {
    await database.withExclusiveTransactionAsync(async (transaction) => {
      const current = await entryFromDatabase(transaction, input.id);
      if (entry && sameEntry(current, entry)) { result = { status: 'saved', entry: current!, code: 'ALREADY_SAVED' }; return; }
      if (input.action === 'create' || input.action === 'refund') {
        if (current) { result = { status: 'conflict', code: 'ID_COLLISION' }; return; }
      } else if (!sameEntry(current, input.expected)) {
        result = { status: 'conflict', code: current ? 'VERSION_CHANGED' : 'TARGET_MISSING' }; return;
      }
      if (entry) {
        if (current && (current.type === 'refund') !== (entry.type === 'refund')) {
          result = { status: 'conflict', code: 'REFUND_TYPE_CHANGED' }; return;
        }
        if (input.action === 'update' && current?.type === 'refund'
          && (current.originalExpenseId ?? null) !== (entry.originalExpenseId ?? null)) {
          result = { status: 'conflict', code: 'REFUND_LINK_CHANGED' }; return;
        }
        const limitError = await validateRefundLimit(transaction, input, entry);
        if (limitError) { result = { status: 'conflict', code: limitError }; return; }
        const linked = await transaction.getFirstAsync<{ cents: number; count: number }>(
          "SELECT COALESCE(SUM(ROUND(amount * 100)), 0) AS cents, COUNT(*) AS count FROM expense_entries WHERE type = 'refund' AND original_expense_id = ?",
          entry.id,
        );
        if (linked?.count && (entry.type !== 'expense' || linked.cents > Math.round(entry.amount * 100))) {
          result = { status: 'conflict', code: 'LINKED_REFUNDS_CONFLICT' }; return;
        }
        wrote = true;
        await applyExpenseLedgerRecordToSqlite({ transaction, entityId: `expense-entry:${entry.id}`, record: entry });
      } else {
        wrote = true;
        await transaction.runAsync('DELETE FROM expense_entries WHERE id = ?', input.id);
      }
      await reconcileExpenseRefundRelations(transaction, {
        originalIds: [input.id, entry?.originalExpenseId ?? current?.originalExpenseId].filter((id): id is string => Boolean(id)),
        deletedOriginalId: input.action === 'delete' && current?.type === 'expense' ? current.id : undefined,
        revisionId: `local:${input.id}:${input.executionAt}`,
        payload: entry ?? { id: input.id, deletedAt: input.executionAt }, now: input.executionAt,
      });
      result = entry ? { status: 'saved', entry } : { status: 'saved' };
    });
    if (wrote && result.status === 'saved') notifyExpenseLedgerChanged();
    return result;
  } catch {
    if (!wrote) return { status: 'failed', code: 'SQLITE_WRITE_FAILED' };
    try {
      const verified = await reconcileMutation(database, input, entry);
      if (verified.status === 'saved') { notifyExpenseLedgerChanged(); return verified; }
    } catch { /* An uncertain write is never replayed here. */ }
    return { status: 'unknown', code: 'SQLITE_WRITE_UNCERTAIN' };
  }
}

// Relationship evidence stays in the existing conflict ledger; it is not a
// model-visible expense record and does not rewrite any incoming record.
async function missingRefundOriginalKind(originalId: string, hasDeletedEvidence: boolean) {
  const { loadSyncEntityHeadOperations } = await import('../sync/misc/mutation/syncMutationStateStore');
  const operations = await loadSyncEntityHeadOperations({
    domain: 'expense', type: 'expense-entry', id: `expense-entry:${originalId}`,
  });
  if (operations.includes('delete') && operations.some((operation) => operation !== 'delete')) {
    return 'refund-original-invalid';
  }
  return hasDeletedEvidence || (operations.length > 0 && operations.every((operation) => operation === 'delete'))
    ? 'refund-original-deleted' : 'refund-original-missing';
}

export async function reconcileExpenseRefundRelations(database: ExpenseSql, input: {
  originalIds: string[]; deletedOriginalId?: string; revisionId: string; payload: unknown; now: number;
}) {
  for (const originalId of new Set(input.originalIds)) {
    const refunds = await database.getAllAsync<ExpenseRow>(
      "SELECT * FROM expense_entries WHERE type = 'refund' AND original_expense_id = ?", originalId,
    );
    const conflictId = `refund-relation:${originalId}`;
    const previous = await database.getFirstAsync<{ kind: string }>(
      'SELECT kind FROM expense_sync_conflicts WHERE conflict_id = ?', conflictId,
    );
    if (!refunds.length) {
      if (previous) await database.runAsync("UPDATE expense_sync_conflicts SET state = 'resolved', resolved_at = ? WHERE conflict_id = ?", input.now, conflictId);
      continue;
    }
    const original = await entryFromDatabase(database, originalId);
    const totalCents = refunds.reduce((total, refund) => total + Math.round(refund.amount * 100), 0);
    let kind: string | null = null;
    if (!original) {
      if (input.deletedOriginalId === originalId) {
        kind = 'refund-original-deleted';
      } else {
        kind = await missingRefundOriginalKind(originalId, previous?.kind === 'refund-original-deleted');
      }
    }
    else if (original.type !== 'expense') kind = 'refund-original-invalid';
    else if (totalCents > Math.round(original.amount * 100)) kind = 'refund-limit';
    if (!kind) {
      if (previous) await database.runAsync("UPDATE expense_sync_conflicts SET kind = 'refund-original-resolved', state = 'resolved', resolved_at = ? WHERE conflict_id = ?", input.now, conflictId);
      continue;
    }
    const resolved = kind === 'refund-original-deleted';
    await database.runAsync(
      `INSERT INTO expense_sync_conflicts (
        conflict_id, entity_type, entity_id, local_revision_id, incoming_revision_id,
        kind, local_payload_json, incoming_payload_json, state, created_at, resolved_at
       ) VALUES (?, 'expense-entry', ?, NULL, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(conflict_id) DO UPDATE SET incoming_revision_id = excluded.incoming_revision_id,
       kind = excluded.kind, local_payload_json = excluded.local_payload_json,
       incoming_payload_json = excluded.incoming_payload_json, state = excluded.state, resolved_at = excluded.resolved_at`,
      conflictId, `expense-entry:${originalId}`, input.revisionId, kind,
      JSON.stringify({ original, refunds: refunds.map(fromRow) }), JSON.stringify(input.payload),
      resolved ? 'resolved' : 'pending', input.now, resolved ? input.now : null,
    );
  }
}

export async function loadExpenseRefundOriginalState(entry: ExpenseEntry): Promise<'unlinked' | 'available' | 'missing' | 'deleted' | 'inconsistent'> {
  if (!entry.originalExpenseId) return 'unlinked';
  const database = await getExpenseDatabaseInstance();
  const original = await entryFromDatabase(database, entry.originalExpenseId);
  const evidence = await database.getFirstAsync<{ kind: string }>(
    'SELECT kind FROM expense_sync_conflicts WHERE conflict_id = ?', `refund-relation:${entry.originalExpenseId}`,
  );
  if (original) return original.type === 'expense' && evidence?.kind !== 'refund-limit'
    ? 'available' : 'inconsistent';
  const kind = await missingRefundOriginalKind(entry.originalExpenseId, evidence?.kind === 'refund-original-deleted');
  return kind === 'refund-original-invalid' ? 'inconsistent'
    : kind === 'refund-original-deleted' ? 'deleted' : 'missing';
}


// ---------------------------------------------------------------------------
// Wallet domain (same database file)
// ---------------------------------------------------------------------------

export type WalletRiskProfile = 'cash_like' | 'low' | 'medium' | 'high';
export type WalletDecisionAction = 'buy' | 'observe' | 'hold' | 'pause';
export type WalletDecisionStatus = 'proposed' | 'approved' | 'rejected' | 'deferred' | 'executed' | 'expired' | 'blocked';
export type WalletDecisionSource = 'manual' | 'chat' | 'baiyun';
export type WalletDecisionNavSource = 'candidate_latest_value' | 'cash_like_unit_nav' | 'nav_history' | 'manual';
export type WalletPreferredPool = 'cash_parking' | 'stable' | 'broad_index';
export type WalletAvoidType = 'watchlist' | 'etf' | 'qdii' | 'commodity' | 'industry';

export type WalletPreferenceConfig = {
  avoidTypes: WalletAvoidType[];
  comfortSingleAmount: number | null;
  enabled: boolean;
  preferredPools: WalletPreferredPool[];
  tendency: string;
  updatedAt: number;
  walletId: string;
};

export type AiWallet = {
  cashBalance: number;
  createdAt: number;
  id: string;
  investedAmount: number;
  name: string;
  owner: string;
  riskProfile: WalletRiskProfile;
  totalBudget: number;
  updatedAt: number;
};

export type WalletDecision = {
  action: WalletDecisionAction;
  amount: number;
  approvedAt: number | null;
  confidence: number;
  createdAt: number;
  executedAt: number | null;
  fundCode: string;
  fundName: string;
  fundType: string;
  id: string;
  rejectedAt: number | null;
  reasoning: string;
  riskWarning: string;
  source: WalletDecisionSource;
  status: WalletDecisionStatus;
  suggestedNav: number | null;
  suggestedNavAt: number | null;
  suggestedNavSource: WalletDecisionNavSource | null;
  walletId: string;
  whyNotMore: string;
};

export type WalletHolding = {
  avgCostNav: number;
  floatingProfit: number;
  floatingProfitPct: number;
  fundCode: string;
  fundName: string;
  fundType: string;
  id: string;
  latestNav: number;
  marketValue: number;
  shares: number;
  totalCost: number;
  updatedAt: number;
  walletId: string;
  warnDownPct: number | null;
  warnUpPct: number | null;
};

export type WalletTransaction = {
  action: WalletDecisionAction;
  amount: number;
  createdAt: number;
  decisionId: string | null;
  fee: number;
  fundCode: string;
  fundName: string;
  id: string;
  nav: number;
  shares: number;
  walletId: string;
};

export type WalletSnapshot = {
  cashBalance: number;
  floatingProfit: number;
  floatingProfitPct: number;
  id: string;
  investedAmount: number;
  marketValue: number;
  snapshotAt: number;
  walletId: string;
};

export type WalletDecisionReviewStatus = 'pending' | 'ready' | 'data_missing';

export type WalletDecisionReview = {
  decisionId: string;
  decisionNav: number | null;
  fundCode: string;
  fundName: string;
  id: string;
  maxDrawdownPct: number | null;
  nav7d: number | null;
  nav30d: number | null;
  reasonStillValid: boolean | null;
  return7dPct: number | null;
  return30dPct: number | null;
  reviewedAt: number | null;
  status: WalletDecisionReviewStatus;
  updatedAt: number;
  userFeedback: string | null;
  walletId: string;
  warningTriggered: boolean;
};

export type WalletDecisionDraft = {
  action: WalletDecisionAction;
  amount?: number;
  confidence?: number;
  fundCode: string;
  fundName: string;
  fundType?: string;
  reasoning: string;
  riskWarning: string;
  source?: WalletDecisionSource;
  suggestedNav?: number | null;
  suggestedNavAt?: number | null;
  suggestedNavSource?: WalletDecisionNavSource | null;
  whyNotMore: string;
};

export type WalletBuyExecution = {
  decisionId: string;
  fee?: number;
  nav: number;
};

export type WalletDecisionApproval = {
  decisionId: string;
};

export type WalletHoldingValuationUpdate = {
  fundCode: string;
  latestNav: number;
  updatedAt?: number;
};

export type WalletManualHoldingImport = {
  avgCostNav?: number | null;
  fundCode: string;
  fundName: string;
  fundType?: string | null;
  latestNav: number;
  shares?: number | null;
  totalCost?: number | null;
  walletId: string;
  warnDownPct?: number | null;
  warnUpPct?: number | null;
};

export type WalletDecisionReviewWrite = Omit<WalletDecisionReview, 'id'> & { id?: string };

type WalletRow = {
  cash_balance: number;
  created_at: number;
  id: string;
  invested_amount: number;
  name: string;
  owner: string;
  risk_profile: WalletRiskProfile;
  total_budget: number;
  updated_at: number;
};

type DecisionRow = {
  action: WalletDecisionAction;
  amount: number;
  approved_at: number | null;
  confidence: number;
  created_at: number;
  executed_at: number | null;
  fund_code: string;
  fund_name: string;
  fund_type: string;
  id: string;
  rejected_at: number | null;
  reasoning: string;
  risk_warning: string;
  source: WalletDecisionSource;
  status: WalletDecisionStatus;
  suggested_nav: number | null;
  suggested_nav_at: number | null;
  suggested_nav_source: WalletDecisionNavSource | null;
  wallet_id: string;
  why_not_more: string;
};

type HoldingRow = {
  avg_cost_nav: number;
  floating_profit: number;
  floating_profit_pct: number;
  fund_code: string;
  fund_name: string;
  fund_type: string;
  id: string;
  latest_nav: number;
  market_value: number;
  shares: number;
  total_cost: number;
  updated_at: number;
  wallet_id: string;
  warn_down_pct: number | null;
  warn_up_pct: number | null;
};

type TransactionRow = {
  action: WalletDecisionAction;
  amount: number;
  created_at: number;
  decision_id: string | null;
  fee: number;
  fund_code: string;
  fund_name: string;
  id: string;
  nav: number;
  shares: number;
  wallet_id: string;
};

type SnapshotRow = {
  cash_balance: number;
  floating_profit: number;
  floating_profit_pct: number;
  id: string;
  invested_amount: number;
  market_value: number;
  snapshot_at: number;
  wallet_id: string;
};

type DecisionReviewRow = {
  decision_id: string;
  decision_nav: number | null;
  fund_code: string;
  fund_name: string;
  id: string;
  max_drawdown_pct: number | null;
  nav_7d: number | null;
  nav_30d: number | null;
  reason_still_valid: number | null;
  return_7d_pct: number | null;
  return_30d_pct: number | null;
  reviewed_at: number | null;
  status: WalletDecisionReviewStatus;
  updated_at: number;
  user_feedback: string | null;
  wallet_id: string;
  warning_triggered: number;
};

type WalletPreferenceRow = {
  avoid_types_json: string;
  comfort_single_amount: number | null;
  enabled: number;
  preferred_pools_json: string;
  tendency: string;
  updated_at: number;
  wallet_id: string;
};

let walletDatabasePromise: Promise<SQLite.SQLiteDatabase> | undefined;

function makeWalletId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function roundMoney(value: number) {
  return Math.round(Math.max(0, value) * 100) / 100;
}

function roundShares(value: number) {
  return Math.round(Math.max(0, value) * 10000) / 10000;
}

function roundNav(value: number) {
  return Math.round(Math.max(0, value) * 10000) / 10000;
}

const walletPreferredPools: WalletPreferredPool[] = ['cash_parking', 'stable', 'broad_index'];
const walletAvoidTypes: WalletAvoidType[] = ['watchlist', 'etf', 'qdii', 'commodity', 'industry'];

function defaultWalletPreferences(walletId: string, updatedAt = Date.now()): WalletPreferenceConfig {
  return {
    avoidTypes: [],
    comfortSingleAmount: null,
    enabled: true,
    preferredPools: [],
    tendency: '',
    updatedAt,
    walletId,
  };
}

function parseStringArray<T extends string>(value: string | null | undefined, allowed: readonly T[]) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is T => typeof item === 'string' && allowed.includes(item as T));
  } catch {
    return [];
  }
}

function normalizePercent(value: number) {
  return Math.round(value * 100) / 100;
}

function fromWalletRow(row: WalletRow): AiWallet {
  return {
    cashBalance: row.cash_balance,
    createdAt: row.created_at,
    id: row.id,
    investedAmount: row.invested_amount,
    name: row.name,
    owner: row.owner,
    riskProfile: row.risk_profile,
    totalBudget: row.total_budget,
    updatedAt: row.updated_at,
  };
}

function fromDecisionRow(row: DecisionRow): WalletDecision {
  return {
    action: row.action,
    amount: row.amount,
    approvedAt: row.approved_at,
    confidence: row.confidence,
    createdAt: row.created_at,
    executedAt: row.executed_at,
    fundCode: row.fund_code,
    fundName: row.fund_name,
    fundType: row.fund_type,
    id: row.id,
    rejectedAt: row.rejected_at,
    reasoning: row.reasoning,
    riskWarning: row.risk_warning,
    source: row.source,
    status: row.status,
    suggestedNav: row.suggested_nav,
    suggestedNavAt: row.suggested_nav_at,
    suggestedNavSource: row.suggested_nav_source,
    walletId: row.wallet_id,
    whyNotMore: row.why_not_more,
  };
}

async function addColumnIfMissing(database: SQLite.SQLiteDatabase, table: string, name: string, definition: string) {
  const columns = await database.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!columns.some((column) => column.name === name)) {
    await database.execAsync(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition};`);
  }
}

function fromHoldingRow(row: HoldingRow): WalletHolding {
  return {
    avgCostNav: row.avg_cost_nav,
    floatingProfit: row.floating_profit,
    floatingProfitPct: row.floating_profit_pct,
    fundCode: row.fund_code,
    fundName: row.fund_name,
    fundType: row.fund_type,
    id: row.id,
    latestNav: row.latest_nav,
    marketValue: row.market_value,
    shares: row.shares,
    totalCost: row.total_cost,
    updatedAt: row.updated_at,
    walletId: row.wallet_id,
    warnDownPct: row.warn_down_pct,
    warnUpPct: row.warn_up_pct,
  };
}

function fromTransactionRow(row: TransactionRow): WalletTransaction {
  return {
    action: row.action,
    amount: row.amount,
    createdAt: row.created_at,
    decisionId: row.decision_id,
    fee: row.fee,
    fundCode: row.fund_code,
    fundName: row.fund_name,
    id: row.id,
    nav: row.nav,
    shares: row.shares,
    walletId: row.wallet_id,
  };
}

function fromSnapshotRow(row: SnapshotRow): WalletSnapshot {
  return {
    cashBalance: row.cash_balance,
    floatingProfit: row.floating_profit,
    floatingProfitPct: row.floating_profit_pct,
    id: row.id,
    investedAmount: row.invested_amount,
    marketValue: row.market_value,
    snapshotAt: row.snapshot_at,
    walletId: row.wallet_id,
  };
}

function fromDecisionReviewRow(row: DecisionReviewRow): WalletDecisionReview {
  return {
    decisionId: row.decision_id,
    decisionNav: row.decision_nav,
    fundCode: row.fund_code,
    fundName: row.fund_name,
    id: row.id,
    maxDrawdownPct: row.max_drawdown_pct,
    nav7d: row.nav_7d,
    nav30d: row.nav_30d,
    reasonStillValid: row.reason_still_valid === null ? null : Boolean(row.reason_still_valid),
    return7dPct: row.return_7d_pct,
    return30dPct: row.return_30d_pct,
    reviewedAt: row.reviewed_at,
    status: row.status,
    updatedAt: row.updated_at,
    userFeedback: row.user_feedback,
    walletId: row.wallet_id,
    warningTriggered: Boolean(row.warning_triggered),
  };
}

function fromPreferenceRow(row: WalletPreferenceRow): WalletPreferenceConfig {
  return {
    avoidTypes: parseStringArray(row.avoid_types_json, walletAvoidTypes),
    comfortSingleAmount: row.comfort_single_amount !== null && Number.isFinite(row.comfort_single_amount) && row.comfort_single_amount > 0
      ? roundMoney(row.comfort_single_amount)
      : null,
    enabled: Boolean(row.enabled),
    preferredPools: parseStringArray(row.preferred_pools_json, walletPreferredPools),
    tendency: row.tendency || '',
    updatedAt: row.updated_at,
    walletId: row.wallet_id,
  };
}

async function getWalletDatabaseInstance() {
  if (!walletDatabasePromise) {
    walletDatabasePromise = getExpenseDatabaseInstance().then(async (database) => {
      await database.execAsync(`
        CREATE TABLE IF NOT EXISTS ai_wallets (
          id TEXT PRIMARY KEY NOT NULL,
          owner TEXT NOT NULL DEFAULT '小仓鼠',
          name TEXT NOT NULL DEFAULT '白云小金库',
          total_budget REAL NOT NULL DEFAULT 0,
          cash_balance REAL NOT NULL DEFAULT 0,
          invested_amount REAL NOT NULL DEFAULT 0,
          risk_profile TEXT NOT NULL DEFAULT 'low',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS wallet_decisions (
          id TEXT PRIMARY KEY NOT NULL,
          wallet_id TEXT NOT NULL,
          fund_code TEXT NOT NULL,
          fund_name TEXT NOT NULL DEFAULT '',
          fund_type TEXT NOT NULL DEFAULT '',
          action TEXT NOT NULL,
          amount REAL NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'proposed',
          confidence REAL NOT NULL DEFAULT 0,
          reasoning TEXT NOT NULL DEFAULT '',
          risk_warning TEXT NOT NULL DEFAULT '',
          why_not_more TEXT NOT NULL DEFAULT '',
          source TEXT NOT NULL DEFAULT 'manual',
          suggested_nav REAL,
          suggested_nav_source TEXT,
          suggested_nav_at INTEGER,
          created_at INTEGER NOT NULL,
          approved_at INTEGER,
          rejected_at INTEGER,
          executed_at INTEGER,
          is_debug INTEGER NOT NULL DEFAULT 0 CHECK (is_debug IN (0, 1))
        );

        CREATE TABLE IF NOT EXISTS wallet_holdings (
          id TEXT PRIMARY KEY NOT NULL,
          wallet_id TEXT NOT NULL,
          fund_code TEXT NOT NULL,
          fund_name TEXT NOT NULL DEFAULT '',
          fund_type TEXT NOT NULL DEFAULT '',
          shares REAL NOT NULL DEFAULT 0,
          avg_cost_nav REAL NOT NULL DEFAULT 0,
          total_cost REAL NOT NULL DEFAULT 0,
          latest_nav REAL NOT NULL DEFAULT 0,
          market_value REAL NOT NULL DEFAULT 0,
          floating_profit REAL NOT NULL DEFAULT 0,
          floating_profit_pct REAL NOT NULL DEFAULT 0,
          warn_down_pct REAL,
          warn_up_pct REAL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS wallet_transactions (
          id TEXT PRIMARY KEY NOT NULL,
          wallet_id TEXT NOT NULL,
          decision_id TEXT,
          fund_code TEXT NOT NULL,
          fund_name TEXT NOT NULL DEFAULT '',
          action TEXT NOT NULL,
          amount REAL NOT NULL DEFAULT 0,
          shares REAL NOT NULL DEFAULT 0,
          nav REAL NOT NULL DEFAULT 0,
          fee REAL NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS wallet_snapshots (
          id TEXT PRIMARY KEY NOT NULL,
          wallet_id TEXT NOT NULL,
          cash_balance REAL NOT NULL DEFAULT 0,
          invested_amount REAL NOT NULL DEFAULT 0,
          market_value REAL NOT NULL DEFAULT 0,
          floating_profit REAL NOT NULL DEFAULT 0,
          floating_profit_pct REAL NOT NULL DEFAULT 0,
          snapshot_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS wallet_decision_reviews (
          id TEXT PRIMARY KEY NOT NULL,
          wallet_id TEXT NOT NULL,
          decision_id TEXT NOT NULL,
          fund_code TEXT NOT NULL,
          fund_name TEXT NOT NULL DEFAULT '',
          decision_nav REAL,
          nav_7d REAL,
          nav_30d REAL,
          return_7d_pct REAL,
          return_30d_pct REAL,
          max_drawdown_pct REAL,
          warning_triggered INTEGER NOT NULL DEFAULT 0,
          user_feedback TEXT,
          reason_still_valid INTEGER,
          status TEXT NOT NULL DEFAULT 'pending',
          reviewed_at INTEGER,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS wallet_preferences (
          wallet_id TEXT PRIMARY KEY NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          tendency TEXT NOT NULL DEFAULT '',
          preferred_pools_json TEXT NOT NULL DEFAULT '[]',
          avoid_types_json TEXT NOT NULL DEFAULT '[]',
          comfort_single_amount REAL,
          updated_at INTEGER NOT NULL
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_wallets_owner ON ai_wallets(owner);
        CREATE INDEX IF NOT EXISTS idx_wallet_decisions_wallet_status ON wallet_decisions(wallet_id, status, created_at DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_holdings_wallet_fund ON wallet_holdings(wallet_id, fund_code);
        CREATE INDEX IF NOT EXISTS idx_wallet_transactions_wallet_created ON wallet_transactions(wallet_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_wallet_snapshots_wallet_time ON wallet_snapshots(wallet_id, snapshot_at DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_decision_reviews_decision ON wallet_decision_reviews(decision_id);
        CREATE INDEX IF NOT EXISTS idx_wallet_decision_reviews_wallet_status ON wallet_decision_reviews(wallet_id, status, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_wallet_preferences_updated ON wallet_preferences(updated_at DESC);
      `);
      await addColumnIfMissing(database, 'wallet_decisions', 'suggested_nav', 'REAL');
      await addColumnIfMissing(database, 'wallet_decisions', 'suggested_nav_source', 'TEXT');
      await addColumnIfMissing(database, 'wallet_decisions', 'suggested_nav_at', 'INTEGER');
      await addColumnIfMissing(database, 'wallet_decisions', 'is_debug', 'INTEGER NOT NULL DEFAULT 0');
      await database.execAsync(WALLET_LEDGER_FULL_CAPTURE_SCHEMA_SQL);
      return database;
    });
  }
  return walletDatabasePromise;
}

export async function getWalletDatabase() {
  return getWalletDatabaseInstance();
}

/** Explicit migration entry point (assembly code calls it once at startup). */
export async function migrateWalletDatabase() {
  await getWalletDatabaseInstance();
}

export async function resetWalletSyncAfterExpenseDatabaseImport() {
  walletDatabasePromise = undefined;
  const database = await getWalletDatabaseInstance();
  await database.execAsync(WALLET_LEDGER_RESET_TECHNICAL_STATE_SQL);
}

async function loadWalletById(walletId: string) {
  const database = await getWalletDatabaseInstance();
  const row = await database.getFirstAsync<WalletRow>('SELECT * FROM ai_wallets WHERE id = ?', walletId);
  return row ? fromWalletRow(row) : null;
}

async function createSnapshot(database: SQLite.SQLiteDatabase, walletId: string, snapshotAt = Date.now()) {
  const walletRow = await database.getFirstAsync<WalletRow>('SELECT * FROM ai_wallets WHERE id = ?', walletId);
  if (!walletRow) throw new Error('wallet-not-found');

  const summary = await database.getFirstAsync<{ market_value: number | null; floating_profit: number | null }>(
    'SELECT SUM(market_value) AS market_value, SUM(floating_profit) AS floating_profit FROM wallet_holdings WHERE wallet_id = ?',
    walletId,
  );
  const marketValue = roundMoney(summary?.market_value ?? 0);
  const floatingProfit = roundMoney(summary?.floating_profit ?? 0);
  const floatingProfitPct = walletRow.invested_amount > 0
    ? normalizePercent((floatingProfit / walletRow.invested_amount) * 100)
    : 0;
  const snapshot: WalletSnapshot = {
    cashBalance: roundMoney(walletRow.cash_balance),
    floatingProfit,
    floatingProfitPct,
    id: makeWalletId('wallet-snapshot'),
    investedAmount: roundMoney(walletRow.invested_amount),
    marketValue,
    snapshotAt,
    walletId,
  };
  await database.runAsync(
    `INSERT INTO wallet_snapshots
      (id, wallet_id, cash_balance, invested_amount, market_value, floating_profit, floating_profit_pct, snapshot_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    snapshot.id,
    snapshot.walletId,
    snapshot.cashBalance,
    snapshot.investedAmount,
    snapshot.marketValue,
    snapshot.floatingProfit,
    snapshot.floatingProfitPct,
    snapshot.snapshotAt,
  );
  return snapshot;
}

export async function loadOrCreateDefaultWallet({
  initialBudget = 100,
  owner = '小仓鼠',
  riskProfile = 'low',
}: {
  initialBudget?: number;
  owner?: string;
  riskProfile?: WalletRiskProfile;
} = {}) {
  const database = await getWalletDatabaseInstance();
  const existing = await database.getFirstAsync<WalletRow>('SELECT * FROM ai_wallets WHERE owner = ? LIMIT 1', owner);
  if (existing) return fromWalletRow(existing);

  const now = Date.now();
  const budget = roundMoney(initialBudget);
  const wallet: AiWallet = {
    cashBalance: budget,
    createdAt: now,
    id: makeWalletId('ai-wallet'),
    investedAmount: 0,
    name: '白云小金库',
    owner,
    riskProfile,
    totalBudget: budget,
    updatedAt: now,
  };
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `INSERT INTO ai_wallets
        (id, owner, name, total_budget, cash_balance, invested_amount, risk_profile, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      wallet.id,
      wallet.owner,
      wallet.name,
      wallet.totalBudget,
      wallet.cashBalance,
      wallet.investedAmount,
      wallet.riskProfile,
      wallet.createdAt,
      wallet.updatedAt,
    );
    await createSnapshot(database, wallet.id, now);
  });
  return wallet;
}

export async function updateWalletBudget(walletId: string, nextBudget: number) {
  const database = await getWalletDatabaseInstance();
  const wallet = await loadWalletById(walletId);
  if (!wallet) throw new Error('wallet-not-found');

  const budget = roundMoney(nextBudget);
  if (budget < wallet.investedAmount) throw new Error('wallet-budget-below-invested');
  const cashBalance = roundMoney(Math.max(0, budget - wallet.investedAmount));
  const now = Date.now();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      'UPDATE ai_wallets SET total_budget = ?, cash_balance = ?, updated_at = ? WHERE id = ?',
      budget,
      cashBalance,
      now,
      walletId,
    );
    await createSnapshot(database, walletId, now);
  });
  return loadWalletById(walletId);
}

export async function updateWalletRiskProfile(walletId: string, riskProfile: WalletRiskProfile) {
  const database = await getWalletDatabaseInstance();
  const wallet = await loadWalletById(walletId);
  if (!wallet) throw new Error('wallet-not-found');
  const now = Date.now();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      'UPDATE ai_wallets SET risk_profile = ?, updated_at = ? WHERE id = ?',
      riskProfile,
      now,
      walletId,
    );
    await createSnapshot(database, walletId, now);
  });
  return loadWalletById(walletId);
}

export async function loadWalletPreferences(walletId: string) {
  const database = await getWalletDatabaseInstance();
  const row = await database.getFirstAsync<WalletPreferenceRow>('SELECT * FROM wallet_preferences WHERE wallet_id = ?', walletId);
  return row ? fromPreferenceRow(row) : null;
}

export async function saveWalletPreferences(walletId: string, patch: Partial<Omit<WalletPreferenceConfig, 'walletId' | 'updatedAt'>>) {
  const database = await getWalletDatabaseInstance();
  const existing = await loadWalletPreferences(walletId);
  const now = Date.now();
  const next: WalletPreferenceConfig = {
    ...defaultWalletPreferences(walletId, now),
    ...existing,
    ...patch,
    avoidTypes: patch.avoidTypes ?? existing?.avoidTypes ?? [],
    comfortSingleAmount: typeof patch.comfortSingleAmount === 'number' && Number.isFinite(patch.comfortSingleAmount) && patch.comfortSingleAmount > 0
      ? roundMoney(patch.comfortSingleAmount)
      : patch.comfortSingleAmount === null
        ? null
        : existing?.comfortSingleAmount ?? null,
    preferredPools: patch.preferredPools ?? existing?.preferredPools ?? [],
    tendency: patch.tendency?.trim() ?? existing?.tendency ?? '',
    updatedAt: now,
    walletId,
  };
  await database.runAsync(
    `INSERT INTO wallet_preferences
      (wallet_id, enabled, tendency, preferred_pools_json, avoid_types_json, comfort_single_amount, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(wallet_id) DO UPDATE SET
       enabled = excluded.enabled,
       tendency = excluded.tendency,
       preferred_pools_json = excluded.preferred_pools_json,
       avoid_types_json = excluded.avoid_types_json,
       comfort_single_amount = excluded.comfort_single_amount,
       updated_at = excluded.updated_at`,
    next.walletId,
    next.enabled ? 1 : 0,
    next.tendency,
    JSON.stringify(next.preferredPools.filter((pool) => walletPreferredPools.includes(pool))),
    JSON.stringify(next.avoidTypes.filter((type) => walletAvoidTypes.includes(type))),
    next.comfortSingleAmount,
    next.updatedAt,
  );
  return loadWalletPreferences(walletId);
}

export async function loadOrCreateWalletPreferences(walletId: string) {
  const existing = await loadWalletPreferences(walletId);
  if (existing) return existing;
  return saveWalletPreferences(walletId, defaultWalletPreferences(walletId));
}

export async function createWalletDecision(walletId: string, draft: WalletDecisionDraft) {
  const database = await getWalletDatabaseInstance();
  const wallet = await loadWalletById(walletId);
  if (!wallet) throw new Error('wallet-not-found');

  const now = Date.now();
  const decision: WalletDecision = {
    action: draft.action,
    amount: roundMoney(draft.amount ?? 0),
    approvedAt: null,
    confidence: Math.min(100, Math.max(0, draft.confidence ?? 0)),
    createdAt: now,
    executedAt: null,
    fundCode: draft.fundCode.trim(),
    fundName: draft.fundName.trim(),
    fundType: draft.fundType?.trim() ?? '',
    id: makeWalletId('wallet-decision'),
    rejectedAt: null,
    reasoning: draft.reasoning.trim(),
    riskWarning: draft.riskWarning.trim(),
    source: draft.source ?? 'manual',
    status: 'proposed',
    suggestedNav: draft.suggestedNav && Number.isFinite(draft.suggestedNav) && draft.suggestedNav > 0
      ? roundNav(draft.suggestedNav)
      : null,
    suggestedNavAt: draft.suggestedNavAt ?? null,
    suggestedNavSource: draft.suggestedNavSource ?? null,
    walletId,
    whyNotMore: draft.whyNotMore.trim(),
  };
  if (!decision.fundCode || !decision.fundName) throw new Error('decision-fund-required');
  if (!decision.reasoning || !decision.riskWarning || !decision.whyNotMore) throw new Error('decision-safety-copy-required');
  const isDebug = (
    decision.fundCode === '000001'
    && decision.fundName === '白云测试稳稳基金'
    && decision.fundType === '测试基金'
  );

  const insert = async (
    target: Pick<SQLite.SQLiteDatabase, 'runAsync'>,
  ) => target.runAsync(
    `INSERT INTO wallet_decisions
      (id, wallet_id, fund_code, fund_name, fund_type, action, amount, status, confidence, reasoning, risk_warning, why_not_more, source, suggested_nav, suggested_nav_source, suggested_nav_at, created_at, approved_at, rejected_at, executed_at, is_debug)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    decision.id,
    decision.walletId,
    decision.fundCode,
    decision.fundName,
    decision.fundType,
    decision.action,
    decision.amount,
    decision.status,
    decision.confidence,
    decision.reasoning,
    decision.riskWarning,
    decision.whyNotMore,
    decision.source,
    decision.suggestedNav,
    decision.suggestedNavSource,
    decision.suggestedNavAt,
    decision.createdAt,
    decision.approvedAt,
    decision.rejectedAt,
    decision.executedAt,
    isDebug ? 1 : 0,
  );
  if (isDebug) {
    await database.withExclusiveTransactionAsync(
      async (transaction) => {
        const runtime = await transaction.getFirstAsync<{
          suppress_capture: number;
        }>(
          `SELECT suppress_capture
           FROM wallet_sync_runtime WHERE singleton_id = 1`,
        );
        if (!runtime || runtime.suppress_capture !== 0) {
          throw new Error('wallet-debug-create-capture-suppression-busy');
        }
        await transaction.runAsync(
          `UPDATE wallet_sync_runtime SET suppress_capture = 1
           WHERE singleton_id = 1 AND suppress_capture = 0`,
        );
        try {
          await insert(transaction);
        } finally {
          await transaction.runAsync(
            `UPDATE wallet_sync_runtime SET suppress_capture = 0
             WHERE singleton_id = 1`,
          );
        }
      },
    );
  } else {
    await insert(database);
  }
  return decision;
}

export async function updateWalletDecisionStatus(decisionId: string, status: Extract<WalletDecisionStatus, 'rejected' | 'deferred' | 'expired' | 'blocked'>) {
  const database = await getWalletDatabaseInstance();
  const now = Date.now();
  await database.runAsync(
    `UPDATE wallet_decisions
       SET status = ?, rejected_at = CASE WHEN ? = 'rejected' THEN ? ELSE rejected_at END
     WHERE id = ? AND status = 'proposed'`,
    status,
    status,
    now,
    decisionId,
  );
}

export async function deleteWalletDebugDecisions(walletId: string) {
  const database = await getWalletDatabaseInstance();
  let deletedCount = 0;
  await database.withExclusiveTransactionAsync(
    async (transaction) => {
      const runtime = await transaction.getFirstAsync<{
        suppress_capture: number;
      }>(
        `SELECT suppress_capture
         FROM wallet_sync_runtime WHERE singleton_id = 1`,
      );
      if (!runtime || runtime.suppress_capture !== 0) {
        throw new Error('wallet-debug-cleanup-capture-suppression-busy');
      }
      await transaction.runAsync(
        `UPDATE wallet_sync_runtime SET suppress_capture = 1
         WHERE singleton_id = 1 AND suppress_capture = 0`,
      );
      try {
        const rows = await transaction.getAllAsync<{ id: string }>(
          `SELECT id FROM wallet_decisions
           WHERE wallet_id = ?
             AND is_debug = 1
             AND fund_code = '000001'
             AND fund_name = '白云测试稳稳基金'
             AND fund_type = '测试基金'
             AND status IN ('proposed', 'rejected', 'deferred', 'expired', 'blocked')`,
          walletId,
        );
        if (!rows.length) return;
        const ids = rows.map((row) => row.id);
        const placeholders = ids.map(() => '?').join(', ');
        await transaction.runAsync(
          `DELETE FROM wallet_decision_reviews
           WHERE decision_id IN (${placeholders})`,
          ...ids,
        );
        await transaction.runAsync(
          `DELETE FROM wallet_decisions
           WHERE id IN (${placeholders})`,
          ...ids,
        );
        deletedCount = ids.length;
      } finally {
        await transaction.runAsync(
          `UPDATE wallet_sync_runtime SET suppress_capture = 0
           WHERE singleton_id = 1`,
        );
      }
    },
  );
  return deletedCount;
}

export async function approveWalletDecision({ decisionId }: WalletDecisionApproval) {
  const database = await getWalletDatabaseInstance();
  const now = Date.now();
  await database.withTransactionAsync(async () => {
    const decisionRow = await database.getFirstAsync<DecisionRow>('SELECT * FROM wallet_decisions WHERE id = ?', decisionId);
    if (!decisionRow) throw new Error('decision-not-found');
    const decision = fromDecisionRow(decisionRow);
    if (decision.status !== 'proposed') throw new Error('decision-not-proposed');
    if (decision.action === 'buy') throw new Error('decision-buy-needs-execution');
    await database.runAsync(
      `UPDATE wallet_decisions
         SET status = 'approved', approved_at = ?
       WHERE id = ?`,
      now,
      decision.id,
    );
    await createSnapshot(database, decision.walletId, now);
  });
  const row = await database.getFirstAsync<DecisionRow>('SELECT * FROM wallet_decisions WHERE id = ?', decisionId);
  if (!row) throw new Error('decision-not-found');
  return fromDecisionRow(row);
}

export async function approveWalletBuyDecision({ decisionId, fee = 0, nav }: WalletBuyExecution) {
  if (!Number.isFinite(nav) || nav <= 0) throw new Error('invalid-nav');
  const database = await getWalletDatabaseInstance();
  const now = Date.now();
  let transactionId = '';

  await database.withTransactionAsync(async () => {
    const decisionRow = await database.getFirstAsync<DecisionRow>('SELECT * FROM wallet_decisions WHERE id = ?', decisionId);
    if (!decisionRow) throw new Error('decision-not-found');
    const decision = fromDecisionRow(decisionRow);
    if (decision.status !== 'proposed' && decision.status !== 'approved') throw new Error('decision-not-proposed');
    if (decision.action !== 'buy') throw new Error('decision-not-buy');
    if (decision.amount <= 0) throw new Error('decision-amount-required');

    const walletRow = await database.getFirstAsync<WalletRow>('SELECT * FROM ai_wallets WHERE id = ?', decision.walletId);
    if (!walletRow) throw new Error('wallet-not-found');
    if (decision.amount > walletRow.cash_balance) throw new Error('wallet-cash-not-enough');

    const cleanNav = roundNav(nav);
    const cleanFee = roundMoney(fee);
    const shares = roundShares((decision.amount - cleanFee) / cleanNav);
    if (shares <= 0) throw new Error('wallet-shares-too-small');

    const existingHolding = await database.getFirstAsync<HoldingRow>(
      'SELECT * FROM wallet_holdings WHERE wallet_id = ? AND fund_code = ?',
      decision.walletId,
      decision.fundCode,
    );
    const newTotalCost = roundMoney((existingHolding?.total_cost ?? 0) + decision.amount);
    const newShares = roundShares((existingHolding?.shares ?? 0) + shares);
    const newAvgCostNav = newShares > 0 ? roundNav(newTotalCost / newShares) : cleanNav;
    const marketValue = roundMoney(newShares * cleanNav);
    const floatingProfit = roundMoney(marketValue - newTotalCost);
    const floatingProfitPct = newTotalCost > 0 ? normalizePercent((floatingProfit / newTotalCost) * 100) : 0;

    if (existingHolding) {
      await database.runAsync(
        `UPDATE wallet_holdings
           SET fund_name = ?, fund_type = ?, shares = ?, avg_cost_nav = ?, total_cost = ?,
               latest_nav = ?, market_value = ?, floating_profit = ?, floating_profit_pct = ?, updated_at = ?
         WHERE id = ?`,
        decision.fundName,
        decision.fundType,
        newShares,
        newAvgCostNav,
        newTotalCost,
        cleanNav,
        marketValue,
        floatingProfit,
        floatingProfitPct,
        now,
        existingHolding.id,
      );
    } else {
      await database.runAsync(
        `INSERT INTO wallet_holdings
          (id, wallet_id, fund_code, fund_name, fund_type, shares, avg_cost_nav, total_cost, latest_nav, market_value, floating_profit, floating_profit_pct, warn_down_pct, warn_up_pct, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        makeWalletId('wallet-holding'),
        decision.walletId,
        decision.fundCode,
        decision.fundName,
        decision.fundType,
        newShares,
        newAvgCostNav,
        newTotalCost,
        cleanNav,
        marketValue,
        floatingProfit,
        floatingProfitPct,
        -3,
        15,
        now,
      );
    }

    transactionId = makeWalletId('wallet-transaction');
    await database.runAsync(
      `INSERT INTO wallet_transactions
        (id, wallet_id, decision_id, fund_code, fund_name, action, amount, shares, nav, fee, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      transactionId,
      decision.walletId,
      decision.id,
      decision.fundCode,
      decision.fundName,
      'buy',
      decision.amount,
      shares,
      cleanNav,
      cleanFee,
      now,
    );

    await database.runAsync(
      `UPDATE ai_wallets
         SET cash_balance = ?, invested_amount = ?, updated_at = ?
       WHERE id = ?`,
      roundMoney(walletRow.cash_balance - decision.amount),
      roundMoney(walletRow.invested_amount + decision.amount),
      now,
      decision.walletId,
    );
    await database.runAsync(
      `UPDATE wallet_decisions
         SET status = 'executed', approved_at = COALESCE(approved_at, ?), executed_at = ?
       WHERE id = ?`,
      now,
      now,
      decision.id,
    );
    await createSnapshot(database, decision.walletId, now);
  });

  const row = await database.getFirstAsync<TransactionRow>('SELECT * FROM wallet_transactions WHERE id = ?', transactionId);
  if (!row) throw new Error('transaction-not-found');
  return fromTransactionRow(row);
}


export async function importManualWalletHolding(input: WalletManualHoldingImport) {
  const fundCode = input.fundCode.trim();
  const fundName = input.fundName.trim();
  if (!fundCode || !fundName) throw new Error('wallet-manual-fund-required');
  if (!Number.isFinite(input.latestNav) || input.latestNav <= 0) throw new Error('wallet-manual-nav-required');

  const cleanNav = roundNav(input.latestNav);
  const rawShares = input.shares ?? null;
  const rawAvgCostNav = input.avgCostNav ?? null;
  const rawTotalCost = input.totalCost ?? null;
  let shares = typeof rawShares === 'number' && Number.isFinite(rawShares) && rawShares > 0 ? roundShares(rawShares) : 0;
  let avgCostNav = typeof rawAvgCostNav === 'number' && Number.isFinite(rawAvgCostNav) && rawAvgCostNav > 0 ? roundNav(rawAvgCostNav) : 0;
  let totalCost = typeof rawTotalCost === 'number' && Number.isFinite(rawTotalCost) && rawTotalCost > 0 ? roundMoney(rawTotalCost) : 0;

  if (!totalCost && shares && avgCostNav) totalCost = roundMoney(shares * avgCostNav);
  if (!shares && totalCost && avgCostNav) shares = roundShares(totalCost / avgCostNav);
  if (!avgCostNav && totalCost && shares) avgCostNav = roundNav(totalCost / shares);
  if (!shares || !avgCostNav || !totalCost) throw new Error('wallet-manual-cost-required');

  const database = await getWalletDatabaseInstance();
  const now = Date.now();
  let transactionId = '';

  await database.withTransactionAsync(async () => {
    const walletRow = await database.getFirstAsync<WalletRow>('SELECT * FROM ai_wallets WHERE id = ?', input.walletId);
    if (!walletRow) throw new Error('wallet-not-found');
    if (totalCost > walletRow.cash_balance) throw new Error('wallet-cash-not-enough');

    const existingHolding = await database.getFirstAsync<HoldingRow>(
      'SELECT * FROM wallet_holdings WHERE wallet_id = ? AND fund_code = ?',
      input.walletId,
      fundCode,
    );
    const newShares = roundShares((existingHolding?.shares ?? 0) + shares);
    const newTotalCost = roundMoney((existingHolding?.total_cost ?? 0) + totalCost);
    const newAvgCostNav = newShares > 0 ? roundNav(newTotalCost / newShares) : avgCostNav;
    const marketValue = roundMoney(newShares * cleanNav);
    const floatingProfit = roundMoney(marketValue - newTotalCost);
    const floatingProfitPct = newTotalCost > 0 ? normalizePercent((floatingProfit / newTotalCost) * 100) : 0;
    const warnDownPct = input.warnDownPct ?? existingHolding?.warn_down_pct ?? -3;
    const warnUpPct = input.warnUpPct ?? existingHolding?.warn_up_pct ?? 15;
    const fundType = input.fundType?.trim() || existingHolding?.fund_type || '基金';

    if (existingHolding) {
      await database.runAsync(
        `UPDATE wallet_holdings
           SET fund_name = ?, fund_type = ?, shares = ?, avg_cost_nav = ?, total_cost = ?,
               latest_nav = ?, market_value = ?, floating_profit = ?, floating_profit_pct = ?,
               warn_down_pct = ?, warn_up_pct = ?, updated_at = ?
         WHERE id = ?`,
        fundName,
        fundType,
        newShares,
        newAvgCostNav,
        newTotalCost,
        cleanNav,
        marketValue,
        floatingProfit,
        floatingProfitPct,
        warnDownPct,
        warnUpPct,
        now,
        existingHolding.id,
      );
    } else {
      await database.runAsync(
        `INSERT INTO wallet_holdings
          (id, wallet_id, fund_code, fund_name, fund_type, shares, avg_cost_nav, total_cost, latest_nav, market_value, floating_profit, floating_profit_pct, warn_down_pct, warn_up_pct, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        makeWalletId('wallet-holding'),
        input.walletId,
        fundCode,
        fundName,
        fundType,
        newShares,
        newAvgCostNav,
        newTotalCost,
        cleanNav,
        marketValue,
        floatingProfit,
        floatingProfitPct,
        warnDownPct,
        warnUpPct,
        now,
      );
    }

    transactionId = makeWalletId('wallet-transaction');
    await database.runAsync(
      `INSERT INTO wallet_transactions
        (id, wallet_id, decision_id, fund_code, fund_name, action, amount, shares, nav, fee, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      transactionId,
      input.walletId,
      null,
      fundCode,
      fundName,
      'buy',
      totalCost,
      shares,
      cleanNav,
      0,
      now,
    );

    await database.runAsync(
      `UPDATE ai_wallets
         SET cash_balance = ?, invested_amount = ?, updated_at = ?
       WHERE id = ?`,
      roundMoney(walletRow.cash_balance - totalCost),
      roundMoney(walletRow.invested_amount + totalCost),
      now,
      input.walletId,
    );
    await createSnapshot(database, input.walletId, now);
  });

  const row = await database.getFirstAsync<TransactionRow>('SELECT * FROM wallet_transactions WHERE id = ?', transactionId);
  if (!row) throw new Error('transaction-not-found');
  return fromTransactionRow(row);
}

export async function loadWalletDecisions(walletId: string, limit = 50) {
  const database = await getWalletDatabaseInstance();
  const rows = await database.getAllAsync<DecisionRow>(
    'SELECT * FROM wallet_decisions WHERE wallet_id = ? ORDER BY created_at DESC LIMIT ?',
    walletId,
    limit,
  );
  return rows.map(fromDecisionRow);
}

export async function loadWalletDecisionById(decisionId: string) {
  const database = await getWalletDatabaseInstance();
  const row = await database.getFirstAsync<DecisionRow>(
    'SELECT * FROM wallet_decisions WHERE id = ?',
    decisionId,
  );
  return row ? fromDecisionRow(row) : null;
}

export async function loadWalletHoldings(walletId: string) {
  const database = await getWalletDatabaseInstance();
  const rows = await database.getAllAsync<HoldingRow>(
    'SELECT * FROM wallet_holdings WHERE wallet_id = ? ORDER BY fund_code ASC',
    walletId,
  );
  return rows.map(fromHoldingRow);
}

export async function loadWalletTransactions(walletId: string, limit = 50) {
  const database = await getWalletDatabaseInstance();
  const rows = await database.getAllAsync<TransactionRow>(
    'SELECT * FROM wallet_transactions WHERE wallet_id = ? ORDER BY created_at DESC LIMIT ?',
    walletId,
    limit,
  );
  return rows.map(fromTransactionRow);
}

export async function loadWalletTransactionByDecisionId(decisionId: string) {
  const database = await getWalletDatabaseInstance();
  const row = await database.getFirstAsync<TransactionRow>(
    'SELECT * FROM wallet_transactions WHERE decision_id = ? ORDER BY created_at ASC LIMIT 1',
    decisionId,
  );
  return row ? fromTransactionRow(row) : null;
}

export async function loadWalletDecisionReviews(walletId: string, limit = 100) {
  const database = await getWalletDatabaseInstance();
  const rows = await database.getAllAsync<DecisionReviewRow>(
    'SELECT * FROM wallet_decision_reviews WHERE wallet_id = ? ORDER BY updated_at DESC LIMIT ?',
    walletId,
    limit,
  );
  return rows.map(fromDecisionReviewRow);
}

export async function saveWalletDecisionReview(review: WalletDecisionReviewWrite) {
  const database = await getWalletDatabaseInstance();
  const now = Date.now();
  const id = review.id ?? makeWalletId('wallet-decision-review');
  const updatedAt = review.updatedAt || now;
  await database.runAsync(
    `INSERT INTO wallet_decision_reviews
      (id, wallet_id, decision_id, fund_code, fund_name, decision_nav, nav_7d, nav_30d, return_7d_pct, return_30d_pct,
       max_drawdown_pct, warning_triggered, user_feedback, reason_still_valid, status, reviewed_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO UPDATE SET
       fund_code = excluded.fund_code,
       fund_name = excluded.fund_name,
       decision_nav = excluded.decision_nav,
       nav_7d = excluded.nav_7d,
       nav_30d = excluded.nav_30d,
       return_7d_pct = excluded.return_7d_pct,
       return_30d_pct = excluded.return_30d_pct,
       max_drawdown_pct = excluded.max_drawdown_pct,
       warning_triggered = excluded.warning_triggered,
       user_feedback = excluded.user_feedback,
       reason_still_valid = excluded.reason_still_valid,
       status = excluded.status,
       reviewed_at = excluded.reviewed_at,
       updated_at = excluded.updated_at`,
    id,
    review.walletId,
    review.decisionId,
    review.fundCode,
    review.fundName,
    review.decisionNav,
    review.nav7d,
    review.nav30d,
    review.return7dPct,
    review.return30dPct,
    review.maxDrawdownPct,
    review.warningTriggered ? 1 : 0,
    review.userFeedback,
    review.reasonStillValid === null ? null : review.reasonStillValid ? 1 : 0,
    review.status,
    review.reviewedAt,
    updatedAt,
  );
  const row = await database.getFirstAsync<DecisionReviewRow>('SELECT * FROM wallet_decision_reviews WHERE id = ?', id);
  if (!row) throw new Error('wallet-review-not-found');
  return fromDecisionReviewRow(row);
}

export async function updateWalletHoldingValuations(walletId: string, updates: WalletHoldingValuationUpdate[]) {
  const database = await getWalletDatabaseInstance();
  const cleanUpdates = updates
    .map((update) => ({
      fundCode: update.fundCode.trim(),
      latestNav: roundNav(update.latestNav),
      updatedAt: update.updatedAt ?? Date.now(),
    }))
    .filter((update) => update.fundCode && Number.isFinite(update.latestNav) && update.latestNav > 0);
  if (!cleanUpdates.length) throw new Error('wallet-valuation-empty');

  let snapshot: WalletSnapshot | null = null;
  await database.withTransactionAsync(async () => {
    let changed = 0;
    for (const update of cleanUpdates) {
      const holding = await database.getFirstAsync<HoldingRow>(
        'SELECT * FROM wallet_holdings WHERE wallet_id = ? AND fund_code = ?',
        walletId,
        update.fundCode,
      );
      if (!holding) continue;
      const latestNav = roundNav(update.latestNav);
      const marketValue = roundMoney(holding.shares * latestNav);
      const floatingProfit = roundMoney(marketValue - holding.total_cost);
      const floatingProfitPct = holding.total_cost > 0 ? normalizePercent((floatingProfit / holding.total_cost) * 100) : 0;
      await database.runAsync(
        `UPDATE wallet_holdings
           SET latest_nav = ?, market_value = ?, floating_profit = ?, floating_profit_pct = ?, updated_at = ?
         WHERE id = ?`,
        latestNav,
        marketValue,
        floatingProfit,
        floatingProfitPct,
        update.updatedAt,
        holding.id,
      );
      changed += 1;
    }
    if (!changed) throw new Error('wallet-valuation-no-holdings');
    snapshot = await createSnapshot(database, walletId, Date.now());
  });

  if (!snapshot) throw new Error('wallet-valuation-no-snapshot');
  return snapshot;
}

export async function loadWalletSnapshots(walletId: string, limit = 30) {
  const database = await getWalletDatabaseInstance();
  const rows = await database.getAllAsync<SnapshotRow>(
    'SELECT * FROM wallet_snapshots WHERE wallet_id = ? ORDER BY snapshot_at DESC LIMIT ?',
    walletId,
    limit,
  );
  return rows.map(fromSnapshotRow);
}

export async function createWalletSnapshot(walletId: string) {
  const database = await getWalletDatabaseInstance();
  return createSnapshot(database, walletId);
}

