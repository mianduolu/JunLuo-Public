// 小金库 · 数据刷新（估值、观察池、复盘、每日提醒）。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import {
  canCommitBackupRestoreDataEpoch,
  captureBackupRestoreDataEpoch,
  runBackupRestoreDataEpochCommit,
} from '../../../backup/backupRestoreCoordinator';
import { refreshWalletDecisionReviews } from '../../../expense/walletDecisionReviewService';
import { refreshWalletValuations } from '../../../expense/walletValuationService';
import { walletWatchlistCopy } from '../../../expense/walletWatchlistCopy';
import { refreshWalletWatchlist } from '../../../expense/walletWatchlistService';
import {
  loadOrCreateDefaultWallet,
  loadOrCreateWalletPreferences,
  loadWalletDecisionReviews,
  loadWalletDecisions,
  loadWalletHoldings,
  loadWalletSnapshots,
  loadWalletTransactions,
} from '../../../expense/walletStore';
import { queueWalletPageNotice } from './notices';
import type { WalletStore } from './useWalletStore';
import { createWalletPreferenceForm } from '../walletFormatters';

export function useWalletData(store: WalletStore) {
  const {
    wallet,
    setWallet,
    setWalletPreferences,
    walletPreferenceFormOpen,
    setWalletPreferenceForm,
    setWalletDecisions,
    walletHoldings,
    setWalletHoldings,
    setWalletTransactions,
    setWalletSnapshots,
    setWalletLoading,
    setWalletError,
    setWalletReview,
    setWalletWatchlist,
    setWalletDecisionReviews,
    walletObservationLoading,
    setWalletObservationLoading,
    setWalletObservationMessage,
    setLastWalletAutoRefreshAt,
    walletObservationReport,
  } = store;

  const refreshWalletState = async (
    dataEpoch = captureBackupRestoreDataEpoch(),
  ) => {
    setWalletLoading(true);
    try {
      const loaded = await runBackupRestoreDataEpochCommit(dataEpoch, async () => {
        const nextWallet = await loadOrCreateDefaultWallet({ initialBudget: 100 });
        const [
          nextDecisions,
          nextHoldings,
          nextTransactions,
          nextSnapshots,
          nextDecisionReviews,
          nextPreferences,
        ] = await Promise.all([
          loadWalletDecisions(nextWallet.id),
          loadWalletHoldings(nextWallet.id),
          loadWalletTransactions(nextWallet.id),
          loadWalletSnapshots(nextWallet.id),
          loadWalletDecisionReviews(nextWallet.id),
          loadOrCreateWalletPreferences(nextWallet.id),
        ]);
        return {
          nextDecisionReviews,
          nextDecisions,
          nextHoldings,
          nextPreferences,
          nextSnapshots,
          nextTransactions,
          nextWallet,
        };
      });
      if (!loaded.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return null;
      const {
        nextDecisionReviews,
        nextDecisions,
        nextHoldings,
        nextPreferences,
        nextSnapshots,
        nextTransactions,
        nextWallet,
      } = loaded.value;
      setWalletError('');
      setWallet(nextWallet);
      setWalletPreferences(nextPreferences);
      if (!walletPreferenceFormOpen) {
        setWalletPreferenceForm(createWalletPreferenceForm(nextWallet, nextPreferences));
      }
      setWalletDecisions(nextDecisions);
      setWalletHoldings(nextHoldings);
      setWalletTransactions(nextTransactions);
      setWalletSnapshots(nextSnapshots);
      setWalletDecisionReviews(nextDecisionReviews);
      return true;
    } catch {
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return null;
      setWalletError('小金库账本刚刚没翻开，白云小姐等会儿再试一次><');
      return false;
    } finally {
      setWalletLoading(false);
    }
  };

  const refreshWalletValuationState = async () => {
    const dataEpoch = captureBackupRestoreDataEpoch();
    setWalletLoading(true);
    try {
      const initial = await runBackupRestoreDataEpochCommit(dataEpoch, async () => {
        const currentWallet = wallet ?? await loadOrCreateDefaultWallet({ initialBudget: 100 });
        const currentHoldings = walletHoldings.length ? walletHoldings : await loadWalletHoldings(currentWallet.id);
        return { currentHoldings, currentWallet };
      });
      if (!initial.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return null;
      setWalletError('');
      const { currentHoldings, currentWallet } = initial.value;
      const result = await refreshWalletValuations({ dataEpoch, holdings: currentHoldings, wallet: currentWallet });
      if (!result.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return null;
      const refreshed = await refreshWalletState(dataEpoch);
      if (refreshed !== true) return refreshed;
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return null;
      setWalletReview(result.review);
      if (!result.ok && currentHoldings.length) {
        setWalletError('今天数据没拿稳，白云小姐先保留旧估值><');
      }
      return true;
    } catch {
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return null;
      setWalletError('今天数据没拿稳，白云小姐先保留旧估值><');
      return false;
    } finally {
      setWalletLoading(false);
    }
  };

  const refreshWalletWatchlistState = async () => {
    setWalletLoading(true);
    setWalletError('');
    try {
      const result = await refreshWalletWatchlist();
      setWalletWatchlist(result);
      if (!result.ok) {
        setWalletError(walletWatchlistCopy.error);
      }
    } catch {
      setWalletWatchlist({
        groups: [],
        ok: false,
        stale: false,
        updatedAt: Date.now(),
        warnings: [walletWatchlistCopy.error],
      });
      setWalletError(walletWatchlistCopy.error);
    } finally {
      setWalletLoading(false);
    }
  };

  const refreshWalletDecisionReviewState = async () => {
    const dataEpoch = captureBackupRestoreDataEpoch();
    setWalletLoading(true);
    try {
      const initial = await runBackupRestoreDataEpochCommit(dataEpoch, async () => {
        const currentWallet = await loadOrCreateDefaultWallet({ initialBudget: 100 });
        return { currentWallet };
      });
      if (!initial.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return null;
      setWalletError('');
      const { currentWallet } = initial.value;
      const result = await refreshWalletDecisionReviews(currentWallet.id, { dataEpoch });
      if (!result.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return null;
      const refreshed = await refreshWalletState(dataEpoch);
      if (refreshed !== true) return refreshed;
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return null;
      setWalletDecisionReviews(result.reviews);
      if (!result.ok && result.warnings.length) {
        setWalletError(result.warnings[0]);
      }
      return true;
    } catch {
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return null;
      setWalletError('复盘数据没拿稳，白云小姐先不乱算收益><');
      return false;
    } finally {
      setWalletLoading(false);
    }
  };

  const runWalletObservationCheck = async (automatic = false) => {
    if (walletObservationLoading) return;
    if (automatic && !walletObservationReport.shouldAutoRefresh) return;
    setWalletObservationLoading(true);
    setWalletObservationMessage('');
    const warnings: string[] = [];
    let refreshedCount = 0;
    try {
      if (!walletObservationReport.isLegalWorkday) {
        setWalletObservationMessage('\u4eca\u5929\u4e0d\u662f\u9002\u5408\u770b\u57fa\u91d1\u7684\u4ea4\u6613\u65e5\uff0c\u767d\u4e91\u5c0f\u59d0\u53ea\u770b\u72b6\u6001\u5c31\u597d\u3002');
        return;
      }
      const actions = walletObservationReport.items.map((item) => item.action);
      const attemptedRefresh = actions.some((action) => action === 'refresh_watchlist' || action === 'refresh_valuation' || action === 'refresh_reviews');
      if (actions.includes('refresh_watchlist')) {
        try {
          await refreshWalletWatchlistState();
          refreshedCount += 1;
        } catch {
          warnings.push('\u89c2\u5bdf\u6c60\u8fd8\u6ca1\u5237\u65b0\u7a33\u3002');
        }
      }
      if (actions.includes('refresh_valuation')) {
        try {
          const valuationRefreshed = await refreshWalletValuationState();
          if (valuationRefreshed === null) return;
          if (valuationRefreshed) {
            refreshedCount += 1;
          }
        } catch {
          warnings.push('\u6301\u4ed3\u4f30\u503c\u8fd8\u6ca1\u5237\u65b0\u7a33\u3002');
        }
      }
      if (actions.includes('refresh_reviews')) {
        try {
          const reviewsRefreshed = await refreshWalletDecisionReviewState();
          if (reviewsRefreshed === null) return;
          if (reviewsRefreshed) {
            refreshedCount += 1;
          }
        } catch {
          warnings.push('\u51b3\u5b9a\u590d\u76d8\u8fd8\u6ca1\u5237\u65b0\u7a33\u3002');
        }
      }
      const message = refreshedCount
        ? "\u767d\u4e91\u5c0f\u59d0\u8f7b\u8f7b\u770b\u8fc7 " + refreshedCount + " \u9879\u5566\u3002" + (warnings.length ? "\u6709\u4e00\u70b9\u6570\u636e\u6ca1\u62ff\u7a33\u3002" : "")
        : "\u767d\u4e91\u5c0f\u59d0\u770b\u4e86\u4e00\u773c\uff0c\u4eca\u5929\u6682\u65f6\u6ca1\u6709\u5fc5\u987b\u5237\u65b0\u7684\u9879\u76ee\u3002";
      setWalletObservationMessage(message);
      if (attemptedRefresh) {
        setLastWalletAutoRefreshAt(Date.now());
      }
      if (refreshedCount > 0 && !automatic) {
        queueWalletPageNotice('\u767d\u4e91\u5c0f\u59d0\u521a\u521a\u8f7b\u8f7b\u770b\u4e86\u4e00\u773c\u5c0f\u91d1\u5e93\uff0c\u9875\u9762\u91cc\u5df2\u7ecf\u66f4\u65b0\u5566\u3002');
      }
    } finally {
      setWalletObservationLoading(false);
    }
  };

  return {
    refreshWalletState,
    refreshWalletValuationState,
    refreshWalletWatchlistState,
    refreshWalletDecisionReviewState,
    runWalletObservationCheck,
  };
}

export type WalletData = ReturnType<typeof useWalletData>;
