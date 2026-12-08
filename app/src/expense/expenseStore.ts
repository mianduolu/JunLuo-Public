/**
 * Compatibility shim.
 *
 * Expense + wallet storage moved to `src/data/expenseRepo.ts`. This module keeps
 * the historical import path (`expense/expenseStore`) and its full public API so
 * screens, sync and backup do not change.
 */
export * from '../data/expenseRepo';
