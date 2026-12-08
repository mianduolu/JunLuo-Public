/**
 * Compatibility shim.
 *
 * The AI wallet shares `junluo-expense.db` with the ledger; both live in
 * `src/data/expenseRepo.ts` now. This module keeps the historical import path
 * (`expense/walletStore`) and its full public API.
 */
export * from '../data/expenseRepo';
