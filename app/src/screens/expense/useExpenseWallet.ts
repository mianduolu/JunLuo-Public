import { useWalletActions } from './wallet/useWalletActions';
import { useWalletData } from './wallet/useWalletData';
import { useWalletDecisions } from './wallet/useWalletDecisions';
import { useWalletStore } from './wallet/useWalletStore';
import type { Navigate } from '../../types/navigation';
import type { ExpenseTab } from './types';

type Options = {
  navigate: Navigate;
  setActiveExpenseTab: (tab: ExpenseTab) => void;
};

/** 小金库的全部状态与操作，按 状态 → 数据 → 决定 → 交互 组合。 */
export function useExpenseWallet(options: Options) {
  const store = useWalletStore();
  const data = useWalletData(store);
  const decisions = useWalletDecisions(store, data);
  const actions = useWalletActions(store, data, options);
  return { ...store, ...data, ...decisions, ...actions };
}

export type WalletController = ReturnType<typeof useExpenseWallet>;
