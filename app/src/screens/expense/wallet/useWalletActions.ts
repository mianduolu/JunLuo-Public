// 小金库 · 观察池、计划、持仓、基金搜索与聊天联动。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { useEffect } from 'react';
import { Alert } from 'react-native';

import {
  canCommitBackupRestoreDataEpoch,
  captureBackupRestoreDataEpoch,
  runBackupRestoreDataEpochCommit,
} from '../../../backup/backupRestoreCoordinator';
import { fetchFundCandidate, fetchFundProfile, searchFunds, type FundCandidate, type FundPoolCategory, type FundSearchItem } from '../../../backend/backendClient';
import {
  importManualWalletHolding,
  loadOrCreateDefaultWallet,
  saveWalletPreferences,
  updateWalletBudget,
  updateWalletRiskProfile,
  type WalletPreferredPool,
  type WalletAvoidType,
} from '../../../expense/walletStore';
import { consumeWalletTabRequest, type WalletOpenRequest } from '../../../expense/walletNavigation';
import type { Navigate } from '../../../types/navigation';
import { formatFundDataWarning, formatMoney, formatNav, parsePositiveInput, parseOptionalSignedInput, toggleArrayValue } from '../formatters';
import { createEmptyManualHoldingForm, createWalletPreferenceForm } from '../walletFormatters';
import type { ExpenseTab, WalletManualHoldingForm, WalletPreferenceForm } from '../types';
import { queueWalletPageNotice } from './notices';
import type { WalletData } from './useWalletData';
import type { WalletStore } from './useWalletStore';

type Options = {
  navigate: Navigate;
  setActiveExpenseTab: (tab: ExpenseTab) => void;
};

export function useWalletActions(store: WalletStore, data: WalletData, options: Options) {
  const {
    wallet,
    walletPreferences,
    setWalletPreferenceFormOpen,
    walletPreferenceForm,
    setWalletPreferenceForm,
    setWalletPreferenceMessage,
    setWalletLoading,
    setExpandedWatchlistGroups,
    expandedWatchlistItemCodes,
    setExpandedWatchlistItemCodes,
    setWatchlistCompareCodes,
    watchlistProfileByCode,
    setWatchlistProfileByCode,
    setWatchlistProfileLoadingCode,
    setWatchlistProfileMessages,
    fundSearchQuery,
    setFundSearchQuery,
    setFundSearchResults,
    fundSearchCandidate,
    setFundSearchCandidate,
    fundSearchProfile,
    setFundSearchProfile,
    setFundSearchLoading,
    setFundProfileLoading,
    setFundSearchMessage,
    setFundProfileMessage,
    setWalletFocusDecisionId,
    setExpandedWalletDecisionIds,
    setManualHoldingFormOpen,
    manualHoldingForm,
    setManualHoldingForm,
    setManualHoldingMessage,
  } = store;
  const { refreshWalletState } = data;
  const { navigate, setActiveExpenseTab } = options;

  const toggleWatchlistGroup = (groupId: FundPoolCategory) => {
    setExpandedWatchlistGroups((previous) => toggleArrayValue(previous, groupId));
  };

  const loadWatchlistProfile = async (candidate: FundCandidate) => {
    if (Object.prototype.hasOwnProperty.call(watchlistProfileByCode, candidate.code)) return;
    setWatchlistProfileLoadingCode(candidate.code);
    setWatchlistProfileMessages((previous) => ({ ...previous, [candidate.code]: '' }));
    try {
      const response = await fetchFundProfile(candidate.code);
      if (response.ok && response.data) {
        setWatchlistProfileByCode((previous) => ({ ...previous, [candidate.code]: response.data }));
        setWatchlistProfileMessages((previous) => ({
          ...previous,
          [candidate.code]: response.stale ? '完整资料有点旧，只做观察参考。' : '完整资料已补上。',
        }));
        return;
      }
      setWatchlistProfileByCode((previous) => ({ ...previous, [candidate.code]: null }));
      setWatchlistProfileMessages((previous) => ({
        ...previous,
        [candidate.code]: response.warnings[0] ? formatFundDataWarning(response.warnings[0]) : '完整资料暂缺。',
      }));
    } catch {
      setWatchlistProfileByCode((previous) => ({ ...previous, [candidate.code]: null }));
      setWatchlistProfileMessages((previous) => ({ ...previous, [candidate.code]: '完整资料暂缺。' }));
    } finally {
      setWatchlistProfileLoadingCode((current) => (current === candidate.code ? null : current));
    }
  };

  const toggleWatchlistItemDetail = (candidate: FundCandidate) => {
    const expanded = expandedWatchlistItemCodes.includes(candidate.code);
    setExpandedWatchlistItemCodes((previous) => toggleArrayValue(previous, candidate.code));
    if (!expanded) {
      void loadWatchlistProfile(candidate);
    }
  };

  const toggleWatchlistCompare = (candidate: FundCandidate) => {
    setWatchlistCompareCodes((previous) => {
      if (previous.includes(candidate.code)) return previous.filter((code) => code !== candidate.code);
      if (previous.length >= 3) {
        Alert.alert('对比池满啦', '最多先放 3 只基金一起比较。');
        return previous;
      }
      void loadWatchlistProfile(candidate);
      return [...previous, candidate.code];
    });
  };

  const clearWatchlistCompare = () => {
    setWatchlistCompareCodes([]);
  };

  const openWalletPreferenceForm = () => {
    setWalletPreferenceForm(createWalletPreferenceForm(wallet, walletPreferences));
    setWalletPreferenceMessage('');
    setWalletPreferenceFormOpen(true);
  };

  const closeWalletPreferenceForm = () => {
    setWalletPreferenceForm(createWalletPreferenceForm(wallet, walletPreferences));
    setWalletPreferenceMessage('');
    setWalletPreferenceFormOpen(false);
  };

  const updateWalletPreferenceForm = <K extends keyof WalletPreferenceForm>(key: K, value: WalletPreferenceForm[K]) => {
    setWalletPreferenceForm((previous) => ({ ...previous, [key]: value }));
    setWalletPreferenceMessage('');
  };

  const toggleWalletPreferredPool = (value: WalletPreferredPool) => {
    setWalletPreferenceForm((previous) => ({
      ...previous,
      preferredPools: toggleArrayValue(previous.preferredPools, value),
    }));
    setWalletPreferenceMessage('');
  };

  const toggleWalletAvoidType = (value: WalletAvoidType) => {
    setWalletPreferenceForm((previous) => ({
      ...previous,
      avoidTypes: toggleArrayValue(previous.avoidTypes, value),
    }));
    setWalletPreferenceMessage('');
  };

  const saveWalletPreferencePlan = async () => {
    const budget = parsePositiveInput(walletPreferenceForm.budget);
    const comfortSingleAmount = parsePositiveInput(walletPreferenceForm.comfortSingleAmount);
    if (!budget) {
      Alert.alert('预算还没写好', '总预算要填一个大于 0 的数字。');
      return;
    }
    const dataEpoch = captureBackupRestoreDataEpoch();
    setWalletLoading(true);
    setWalletPreferenceMessage('');
    try {
      const initial = await runBackupRestoreDataEpochCommit(
        dataEpoch,
        () => loadOrCreateDefaultWallet({ initialBudget: 100 }),
      );
      if (!initial.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      const currentWallet = initial.value;
      if (budget + 0.0001 < currentWallet.investedAmount) {
        const message = `总预算不能低于已经投入的 ${formatMoney(currentWallet.investedAmount)}。`;
        setWalletPreferenceMessage(message);
        Alert.alert('预算太小啦', message);
        return;
      }
      const saved = await runBackupRestoreDataEpochCommit(dataEpoch, async () => {
        if (Math.abs(budget - currentWallet.totalBudget) >= 0.005) {
          await updateWalletBudget(currentWallet.id, budget);
        }
        if (walletPreferenceForm.riskProfile !== currentWallet.riskProfile) {
          await updateWalletRiskProfile(currentWallet.id, walletPreferenceForm.riskProfile);
        }
        return saveWalletPreferences(currentWallet.id, {
          avoidTypes: walletPreferenceForm.avoidTypes,
          comfortSingleAmount,
          enabled: walletPreferenceForm.enabled,
          preferredPools: walletPreferenceForm.preferredPools,
          tendency: walletPreferenceForm.tendency.trim(),
        });
      });
      if (!saved.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      const refreshed = await refreshWalletState(dataEpoch);
      if (refreshed !== true || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      setWalletPreferenceMessage('小钱钱计划收好啦。');
      setWalletPreferenceFormOpen(false);
    } catch (error) {
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      const message = error instanceof Error && error.message === 'wallet-budget-below-invested'
        ? '总预算不能低于已经投入的小钱钱。'
        : '小钱钱计划刚刚没收稳，等一下再试试。';
      setWalletPreferenceMessage(message);
      Alert.alert('先暂停一下', message);
    } finally {
      setWalletLoading(false);
    }
  };

  const updateManualHoldingForm = (key: keyof WalletManualHoldingForm, value: string) => {
    setManualHoldingForm((previous) => ({ ...previous, [key]: value }));
    setManualHoldingMessage('');
  };

  const openManualHoldingForm = () => {
    const latestNav = fundSearchProfile?.latestValue ?? fundSearchCandidate?.latestValue ?? null;
    setManualHoldingForm({
      avgCostNav: '',
      fundCode: fundSearchCandidate?.code ?? '',
      fundName: fundSearchProfile?.name ?? fundSearchCandidate?.name ?? '',
      fundType: fundSearchProfile?.type || fundSearchCandidate?.type || '',
      latestNav: typeof latestNav === 'number' && Number.isFinite(latestNav) && latestNav > 0 ? formatNav(latestNav) : '',
      shares: '',
      totalCost: '',
      warnDownPct: '-3',
      warnUpPct: '15',
    });
    setManualHoldingMessage(fundSearchCandidate ? '已带入刚刚选中的基金资料。' : '可以把外部平台已经买过的基金搬进小金库。');
    setManualHoldingFormOpen(true);
  };

  const closeManualHoldingForm = () => {
    setManualHoldingFormOpen(false);
    setManualHoldingMessage('');
    setManualHoldingForm(createEmptyManualHoldingForm());
  };

  const saveManualHolding = async () => {
    const fundCode = manualHoldingForm.fundCode.trim();
    const fundName = manualHoldingForm.fundName.trim();
    const shares = parsePositiveInput(manualHoldingForm.shares);
    const avgCostNav = parsePositiveInput(manualHoldingForm.avgCostNav);
    const totalCost = parsePositiveInput(manualHoldingForm.totalCost);
    const latestNav = parsePositiveInput(manualHoldingForm.latestNav);
    const warnDownPct = parseOptionalSignedInput(manualHoldingForm.warnDownPct);
    const warnUpPct = parseOptionalSignedInput(manualHoldingForm.warnUpPct);
    if (!fundCode || !fundName) {
      Alert.alert('资料还不够', '基金代码和基金名称都要填一下。');
      return;
    }
    if (!latestNav) {
      Alert.alert('净值还不对', '最新净值需要填一个大于 0 的数字。');
      return;
    }
    const knownCostPieces = [shares, avgCostNav, totalCost].filter((value) => typeof value === 'number').length;
    if (knownCostPieces < 2) {
      Alert.alert('成本还算不出来', '份额、平均成本净值、总成本里至少填两个，白云小姐才能帮你补第三个。');
      return;
    }
    const dataEpoch = captureBackupRestoreDataEpoch();
    setWalletLoading(true);
    try {
      const imported = await runBackupRestoreDataEpochCommit(dataEpoch, async () => {
        const currentWallet = await loadOrCreateDefaultWallet({ initialBudget: 100 });
        return importManualWalletHolding({
          avgCostNav,
          fundCode,
          fundName,
          fundType: manualHoldingForm.fundType.trim() || '基金',
          latestNav,
          shares,
          totalCost,
          walletId: currentWallet.id,
          warnDownPct,
          warnUpPct,
        });
      });
      if (!imported.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      const refreshed = await refreshWalletState(dataEpoch);
      if (refreshed !== true || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      setManualHoldingMessage('已经记进小金库啦。');
      setManualHoldingFormOpen(false);
      setManualHoldingForm(createEmptyManualHoldingForm());
    } catch (error) {
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      const message = error instanceof Error && error.message === 'wallet-cash-not-enough'
        ? '这笔超过小金库剩余现金啦，可以先调高预算，或者录入更小金额。'
        : '这笔持仓刚刚没记稳，先检查一下数字再试试。';
      setManualHoldingMessage(message);
      Alert.alert('先暂停一下', message);
    } finally {
      setWalletLoading(false);
    }
  };

  const loadFundSearchProfile = async (code: string) => {
    setFundProfileLoading(true);
    setFundProfileMessage('');
    setFundSearchProfile(null);
    try {
      const response = await fetchFundProfile(code);
      if (response.ok && response.data) {
        setFundSearchProfile(response.data);
        setFundProfileMessage(response.stale ? '完整资料有点旧，只做观察参考。' : '完整资料也拿到啦。');
        return response.data;
      }
      setFundProfileMessage(response.warnings[0] ?? '基础候选已拿到，完整资料还没拿全。');
      return null;
    } catch {
      setFundProfileMessage('基础候选已拿到，完整资料还没拿全。');
      return null;
    } finally {
      setFundProfileLoading(false);
    }
  };

  const searchWalletFunds = async () => {
    const query = fundSearchQuery.trim();
    if (!query) {
      setFundSearchMessage('先写基金代码或名字噢。');
      setFundSearchResults([]);
      return;
    }
    setFundSearchLoading(true);
    setFundSearchMessage('');
    setFundProfileMessage('');
    setFundSearchCandidate(null);
    setFundSearchProfile(null);
    try {
      const response = await searchFunds(query, 8);
      const results = response.data ?? [];
      setFundSearchResults(results);
      if (results.length) {
        setFundSearchMessage(response.stale ? '找到了，但数据有点旧，先只拿来观察。' : `找到 ${results.length} 只，点一只给白云小姐看。`);
        return;
      }

      if (/^\d{6}$/.test(query)) {
        const candidateResponse = await fetchFundCandidate(query);
        if (candidateResponse.ok && candidateResponse.data) {
          setFundSearchCandidate(candidateResponse.data);
          setFundSearchMessage(candidateResponse.stale ? '查到了这只，但数据有点旧，先只拿来观察。' : '查到这只啦，可以让白云小姐分析。');
          await loadFundSearchProfile(candidateResponse.data.code);
          return;
        }
        setFundSearchMessage(candidateResponse.warnings[0] ?? '这只基金刚刚没查稳。');
        return;
      }

      setFundSearchMessage(response.warnings[0] ?? '没有找到匹配的基金。');
    } catch {
      setFundSearchMessage('今天基金数据桥没连上，白云小姐先不乱查><');
    } finally {
      setFundSearchLoading(false);
    }
  };

  const selectWalletFundSearchResult = async (item: FundSearchItem) => {
    setFundSearchLoading(true);
    setFundSearchMessage('');
    setFundProfileMessage('');
    try {
      const response = await fetchFundCandidate(item.code);
      if (response.ok && response.data) {
        setFundSearchCandidate(response.data);
        setFundSearchMessage(response.stale ? '选好啦，不过数据有点旧，后面只会谨慎观察。' : '选好啦，可以让白云小姐分析这只。');
        await loadFundSearchProfile(response.data.code);
        return;
      }
      setFundSearchMessage(response.warnings[0] ?? '这只基金资料刚刚没拿稳。');
    } catch {
      setFundSearchMessage('这只基金资料刚刚没拿稳。');
    } finally {
      setFundSearchLoading(false);
    }
  };

  const handleWalletOpenRequest = async (request: WalletOpenRequest) => {
    setActiveExpenseTab('wallet');
    if (request.decisionId) {
      setWalletFocusDecisionId(request.decisionId);
      setExpandedWalletDecisionIds((previous) => Array.from(new Set([...previous, request.decisionId as string])));
    }
    if (!request.fundCode) return;

    setFundSearchQuery(request.fundCode);
    setFundSearchResults([]);
    setFundSearchLoading(true);
    setFundSearchMessage('');
    setFundProfileMessage('');
    try {
      const response = await fetchFundCandidate(request.fundCode);
      if (response.ok && response.data) {
        setFundSearchCandidate(response.data);
        setFundSearchMessage(request.fundName ? `从聊天带来 ${request.fundName}，资料先放这里。` : '从聊天带来的基金，资料先放这里。');
        await loadFundSearchProfile(response.data.code);
        return;
      }
      setFundSearchMessage(response.warnings[0] ?? '聊天里那只基金刚刚没查稳。');
    } catch {
      setFundSearchMessage('聊天里那只基金刚刚没查稳。');
    } finally {
      setFundSearchLoading(false);
    }
  };

  const openChatForWalletFund = (item: { code?: string; fundCode?: string; fundName?: string; id?: string; name?: string }) => {
    const fundCode = item.fundCode ?? item.code;
    const fundName = item.fundName ?? item.name;
    const label = fundName ? `「${fundName}」` : fundCode ? `「${fundCode}」` : '这张小金库卡片';
    queueWalletPageNotice('我把' + label + '带到聊天这边啦，小仓鼠可以继续问我。');
    navigate('chat');
  };

  useEffect(() => {
    const request = consumeWalletTabRequest();
    if (request) {
      void handleWalletOpenRequest(request);
    }
  }, []);

  return {
    toggleWatchlistGroup,
    toggleWatchlistItemDetail,
    toggleWatchlistCompare,
    clearWatchlistCompare,
    openWalletPreferenceForm,
    closeWalletPreferenceForm,
    updateWalletPreferenceForm,
    toggleWalletPreferredPool,
    toggleWalletAvoidType,
    saveWalletPreferencePlan,
    openManualHoldingForm,
    closeManualHoldingForm,
    updateManualHoldingForm,
    saveManualHolding,
    searchWalletFunds,
    selectWalletFundSearchResult,
    handleWalletOpenRequest,
    openChatForWalletFund,
  };
}

export type WalletActions = ReturnType<typeof useWalletActions>;
