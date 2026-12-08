// 小金库 · 状态与小金库派生值。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { useEffect, useMemo, useState } from 'react';

import type { FundPoolCategory, FundProfile, FundSearchItem, FundCandidate } from '../../../backend/backendClient';
import type { WalletFundSelectionTrace } from '../../../expense/walletFundDecisionPipeline';
import type { WalletValuationReview } from '../../../expense/walletReviewCopy';
import type { WalletWatchlistItem, WalletWatchlistResult } from '../../../expense/walletWatchlistService';
import { buildWalletHealthReport } from '../../../expense/walletHealthCheck';
import { buildWalletLearningSummary } from '../../../expense/walletLearningSummary';
import { buildWalletObservationReminderReport } from '../../../expense/walletObservationReminderService';
import type { AiWallet, WalletDecision, WalletDecisionReview, WalletHolding, WalletPreferenceConfig, WalletSnapshot, WalletTransaction } from '../../../expense/walletStore';
import { buildWatchlistComparisonRows, createEmptyManualHoldingForm, createWalletPreferenceForm } from '../walletFormatters';
import { WALLET_HISTORY_PREVIEW_LIMIT, type WalletDecisionNavMeta, type WalletDecisionThoughtContext, type WalletManualHoldingForm, type WalletPreferenceForm } from '../types';

export function useWalletStore() {
  const [wallet, setWallet] = useState<AiWallet | null>(null);
  const [walletPreferences, setWalletPreferences] = useState<WalletPreferenceConfig | null>(null);
  const [walletPreferenceFormOpen, setWalletPreferenceFormOpen] = useState(false);
  const [walletPreferenceForm, setWalletPreferenceForm] = useState<WalletPreferenceForm>(() => createWalletPreferenceForm(null, null));
  const [walletPreferenceMessage, setWalletPreferenceMessage] = useState('');
  const [walletDecisions, setWalletDecisions] = useState<WalletDecision[]>([]);
  const [walletHoldings, setWalletHoldings] = useState<WalletHolding[]>([]);
  const [walletTransactions, setWalletTransactions] = useState<WalletTransaction[]>([]);
  const [walletSnapshots, setWalletSnapshots] = useState<WalletSnapshot[]>([]);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState('');
  const [walletReview, setWalletReview] = useState<WalletValuationReview | null>(null);
  const [walletWatchlist, setWalletWatchlist] = useState<WalletWatchlistResult | null>(null);
  const [expandedWatchlistGroups, setExpandedWatchlistGroups] = useState<FundPoolCategory[]>([]);
  const [expandedWatchlistItemCodes, setExpandedWatchlistItemCodes] = useState<string[]>([]);
  const [watchlistCompareCodes, setWatchlistCompareCodes] = useState<string[]>([]);
  const [watchlistProfileByCode, setWatchlistProfileByCode] = useState<Record<string, FundProfile | null>>({});
  const [watchlistProfileLoadingCode, setWatchlistProfileLoadingCode] = useState<string | null>(null);
  const [watchlistProfileMessages, setWatchlistProfileMessages] = useState<Record<string, string>>({});
  const [walletDecisionReviews, setWalletDecisionReviews] = useState<WalletDecisionReview[]>([]);
  const [walletDecisionNavInputs, setWalletDecisionNavInputs] = useState<Record<string, string>>({});
  const [walletDecisionNavMeta, setWalletDecisionNavMeta] = useState<Record<string, WalletDecisionNavMeta>>({});
  const [walletDecisionNavLoadingId, setWalletDecisionNavLoadingId] = useState<string | null>(null);
  const [fundSearchQuery, setFundSearchQuery] = useState('');
  const [fundSearchResults, setFundSearchResults] = useState<FundSearchItem[]>([]);
  const [fundSearchCandidate, setFundSearchCandidate] = useState<FundCandidate | null>(null);
  const [fundSearchProfile, setFundSearchProfile] = useState<FundProfile | null>(null);
  const [fundSearchLoading, setFundSearchLoading] = useState(false);
  const [fundProfileLoading, setFundProfileLoading] = useState(false);
  const [fundSearchMessage, setFundSearchMessage] = useState('');
  const [fundProfileMessage, setFundProfileMessage] = useState('');
  const [walletAutoPickTrace, setWalletAutoPickTrace] = useState<WalletFundSelectionTrace | null>(null);
  const [walletDecisionMessage, setWalletDecisionMessage] = useState('');
  const [walletFocusDecisionId, setWalletFocusDecisionId] = useState<string | null>(null);
  const [expandedWalletDecisionIds, setExpandedWalletDecisionIds] = useState<string[]>([]);
  const [walletDecisionThoughtContexts, setWalletDecisionThoughtContexts] = useState<Record<string, WalletDecisionThoughtContext>>({});
  const [walletDecisionThoughtLoadingId, setWalletDecisionThoughtLoadingId] = useState<string | null>(null);
  const [walletDecisionThoughtMessages, setWalletDecisionThoughtMessages] = useState<Record<string, string>>({});
  const [manualHoldingFormOpen, setManualHoldingFormOpen] = useState(false);
  const [manualHoldingForm, setManualHoldingForm] = useState<WalletManualHoldingForm>(() => createEmptyManualHoldingForm());
  const [manualHoldingMessage, setManualHoldingMessage] = useState('');
  const [walletObservationLoading, setWalletObservationLoading] = useState(false);
  const [walletObservationMessage, setWalletObservationMessage] = useState('');
  const [lastWalletAutoRefreshAt, setLastWalletAutoRefreshAt] = useState<number | null>(null);

  const pendingWalletDecisions = walletDecisions.filter((decision) => decision.status === 'proposed');
  const walletHistory = walletDecisions.filter((decision) => decision.status !== 'proposed');
  const visibleWalletHistory = walletHistory.slice(0, WALLET_HISTORY_PREVIEW_LIMIT);
  const hiddenWalletHistoryCount = Math.max(0, walletHistory.length - visibleWalletHistory.length);
  const walletMarketValue = walletHoldings.reduce((sum, holding) => sum + holding.marketValue, 0);
  const walletFloatingProfit = walletHoldings.reduce((sum, holding) => sum + holding.floatingProfit, 0);
  const walletFloatingProfitPct = wallet?.investedAmount ? (walletFloatingProfit / wallet.investedAmount) * 100 : 0;
  const latestWalletSnapshot = walletSnapshots[0];
  const walletLearningSummary = useMemo(
    () => buildWalletLearningSummary(walletDecisionReviews, walletDecisions),
    [walletDecisionReviews, walletDecisions],
  );
  const walletHealthReport = useMemo(
    () => buildWalletHealthReport({
      decisions: walletDecisions,
      holdings: walletHoldings,
      reviews: walletDecisionReviews,
      snapshots: walletSnapshots,
      transactions: walletTransactions,
      wallet,
    }),
    [wallet, walletDecisions, walletHoldings, walletTransactions, walletSnapshots, walletDecisionReviews],
  );
  const walletObservationReport = useMemo(
    () => buildWalletObservationReminderReport({
      decisions: walletDecisions,
      decisionReviews: walletDecisionReviews,
      holdings: walletHoldings,
      lastAutoRefreshAt: lastWalletAutoRefreshAt,
      snapshots: walletSnapshots,
      wallet,
      watchlist: walletWatchlist,
    }),
    [wallet, walletDecisions, walletDecisionReviews, walletHoldings, walletSnapshots, walletWatchlist, lastWalletAutoRefreshAt],
  );

  const watchlistItemsByCode = useMemo(() => {
    const next = new Map<string, WalletWatchlistItem>();
    walletWatchlist?.groups.forEach((group) => {
      group.items.forEach((item) => {
        if (!next.has(item.candidate.code)) next.set(item.candidate.code, item);
      });
    });
    return next;
  }, [walletWatchlist]);
  const watchlistCompareItems = useMemo(
    () => watchlistCompareCodes
      .map((code) => watchlistItemsByCode.get(code))
      .filter((item): item is WalletWatchlistItem => Boolean(item)),
    [watchlistCompareCodes, watchlistItemsByCode],
  );
  const watchlistComparisonRows = useMemo(
    () => buildWatchlistComparisonRows(watchlistCompareItems, watchlistProfileByCode),
    [watchlistCompareItems, watchlistProfileByCode],
  );

  useEffect(() => {
    setWatchlistCompareCodes((previous) => previous.filter((code) => watchlistItemsByCode.has(code)));
  }, [watchlistItemsByCode]);

  return {
    wallet,
    setWallet,
    walletPreferences,
    setWalletPreferences,
    walletPreferenceFormOpen,
    setWalletPreferenceFormOpen,
    walletPreferenceForm,
    setWalletPreferenceForm,
    walletPreferenceMessage,
    setWalletPreferenceMessage,
    walletDecisions,
    setWalletDecisions,
    walletHoldings,
    setWalletHoldings,
    walletTransactions,
    setWalletTransactions,
    walletSnapshots,
    setWalletSnapshots,
    walletLoading,
    setWalletLoading,
    walletError,
    setWalletError,
    walletReview,
    setWalletReview,
    walletWatchlist,
    setWalletWatchlist,
    expandedWatchlistGroups,
    setExpandedWatchlistGroups,
    expandedWatchlistItemCodes,
    setExpandedWatchlistItemCodes,
    watchlistCompareCodes,
    setWatchlistCompareCodes,
    watchlistProfileByCode,
    setWatchlistProfileByCode,
    watchlistProfileLoadingCode,
    setWatchlistProfileLoadingCode,
    watchlistProfileMessages,
    setWatchlistProfileMessages,
    walletDecisionReviews,
    setWalletDecisionReviews,
    walletDecisionNavInputs,
    setWalletDecisionNavInputs,
    walletDecisionNavMeta,
    setWalletDecisionNavMeta,
    walletDecisionNavLoadingId,
    setWalletDecisionNavLoadingId,
    fundSearchQuery,
    setFundSearchQuery,
    fundSearchResults,
    setFundSearchResults,
    fundSearchCandidate,
    setFundSearchCandidate,
    fundSearchProfile,
    setFundSearchProfile,
    fundSearchLoading,
    setFundSearchLoading,
    fundProfileLoading,
    setFundProfileLoading,
    fundSearchMessage,
    setFundSearchMessage,
    fundProfileMessage,
    setFundProfileMessage,
    walletAutoPickTrace,
    setWalletAutoPickTrace,
    walletDecisionMessage,
    setWalletDecisionMessage,
    walletFocusDecisionId,
    setWalletFocusDecisionId,
    expandedWalletDecisionIds,
    setExpandedWalletDecisionIds,
    walletDecisionThoughtContexts,
    setWalletDecisionThoughtContexts,
    walletDecisionThoughtLoadingId,
    setWalletDecisionThoughtLoadingId,
    walletDecisionThoughtMessages,
    setWalletDecisionThoughtMessages,
    manualHoldingFormOpen,
    setManualHoldingFormOpen,
    manualHoldingForm,
    setManualHoldingForm,
    manualHoldingMessage,
    setManualHoldingMessage,
    walletObservationLoading,
    setWalletObservationLoading,
    walletObservationMessage,
    setWalletObservationMessage,
    lastWalletAutoRefreshAt,
    setLastWalletAutoRefreshAt,
    pendingWalletDecisions,
    walletHistory,
    visibleWalletHistory,
    hiddenWalletHistoryCount,
    walletMarketValue,
    walletFloatingProfit,
    walletFloatingProfitPct,
    latestWalletSnapshot,
    walletLearningSummary,
    walletHealthReport,
    walletObservationReport,
    watchlistItemsByCode,
    watchlistCompareItems,
    watchlistComparisonRows,
  };
}

export type WalletStore = ReturnType<typeof useWalletStore>;
