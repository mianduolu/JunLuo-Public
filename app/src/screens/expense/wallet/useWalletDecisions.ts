// 小金库 · 决定卡、脑回路、净值确认与调试工具。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { useEffect } from 'react';
import { Alert } from 'react-native';

import { useAiConfigPreferences } from '../../../ai/AiConfigPreferences';
import { analyzeFundCandidate, fetchFundCandidate } from '../../../backend/backendClient';
import {
  canCommitBackupRestoreDataEpoch,
  captureBackupRestoreDataEpoch,
  runBackupRestoreDataEpochCommit,
} from '../../../backup/backupRestoreCoordinator';
import { buildWalletFundDecisionFromPools, buildWalletFundDecisionFromText, type WalletFundDecisionReview } from '../../../expense/walletFundDecisionPipeline';
import { approveWalletBuyDecisionOnce as approveWalletBuyDecision } from '../../../expense/walletExecutionOnce';
import { resolveWalletBuyNav, type WalletBuyNavResolution } from '../../../expense/walletDecisionNavService';
import { assessWalletRisk } from '../../../expense/walletRiskRules';
import {
  approveWalletDecision,
  createWalletDecision,
  deleteWalletDebugDecisions,
  loadOrCreateDefaultWallet,
  loadOrCreateWalletPreferences,
  loadWalletDecisions,
  loadWalletHoldings,
  loadWalletTransactions,
  updateWalletDecisionStatus,
  type WalletDecision,
} from '../../../expense/walletStore';
import { formatDecisionNavSource } from '../walletFormatters';
import { formatMaybeNumber, formatMoney, formatNav, parseNavInput } from '../formatters';
import { queueWalletPageNotice } from './notices';
import type { WalletData } from './useWalletData';
import type { WalletStore } from './useWalletStore';

export function useWalletDecisions(store: WalletStore, data: WalletData) {
  const {
    wallet,
    walletPreferences,
    walletDecisions,
    walletHoldings,
    walletTransactions,
    setWalletLoading,
    setWalletError,
    walletDecisionNavInputs,
    setWalletDecisionNavInputs,
    walletDecisionNavMeta,
    setWalletDecisionNavMeta,
    setWalletDecisionNavLoadingId,
    fundSearchCandidate,
    setFundSearchCandidate,
    setFundSearchLoading,
    setFundSearchMessage,
    setWalletAutoPickTrace,
    setWalletDecisionMessage,
    setWalletFocusDecisionId,
    expandedWalletDecisionIds,
    setExpandedWalletDecisionIds,
    walletDecisionThoughtContexts,
    setWalletDecisionThoughtContexts,
    setWalletDecisionThoughtLoadingId,
    setWalletDecisionThoughtMessages,
  } = store;
  const { refreshWalletState } = data;
  const { financeReasoningConnection, financeReasoningKey } = useAiConfigPreferences();
  const financeReasoningReady = Boolean(financeReasoningConnection && financeReasoningKey.trim());

  const cacheGeneratedDecisionThought = (decisionId: string, review: WalletFundDecisionReview) => {
    setWalletDecisionThoughtContexts((previous) => ({
      ...previous,
      [decisionId]: {
        candidate: review.candidate,
        loadedAt: Date.now(),
        riskAssessment: review.riskAssessment,
        selectionTrace: review.selectionTrace,
        thoughtAnalysis: review.thoughtAnalysis,
        warnings: review.generatedDecision.rejectReasons.concat(review.riskAssessment.warnings),
      },
    }));
    setWalletDecisionThoughtMessages((previous) => ({ ...previous, [decisionId]: '' }));
  };

  const loadWalletDecisionThoughtContext = async (decision: WalletDecision) => {
    setWalletDecisionThoughtLoadingId(decision.id);
    setWalletDecisionThoughtMessages((previous) => ({ ...previous, [decision.id]: '' }));
    try {
      const candidateResponse = await fetchFundCandidate(decision.fundCode);
      if (!candidateResponse.ok || !candidateResponse.data) {
        setWalletDecisionThoughtMessages((previous) => ({
          ...previous,
          [decision.id]: candidateResponse.warnings[0] ?? '这次脑回路没拿稳。',
        }));
        return;
      }
      const candidate = candidateResponse.data;

      const thoughtResponse = await analyzeFundCandidate(candidate);
      if (!thoughtResponse.ok || !thoughtResponse.data) {
        setWalletDecisionThoughtMessages((previous) => ({
          ...previous,
          [decision.id]: thoughtResponse.warnings[0] ?? '这次脑回路没拿稳。',
        }));
        return;
      }
      const thoughtAnalysis = thoughtResponse.data;

      const currentWallet = wallet ?? await loadOrCreateDefaultWallet({ initialBudget: 100 });
      const riskAssessment = assessWalletRisk({
        candidate,
        holdings: wallet ? walletHoldings : await loadWalletHoldings(currentWallet.id),
        thoughtAnalysis,
        transactions: wallet ? walletTransactions : await loadWalletTransactions(currentWallet.id),
        wallet: currentWallet,
      });
      setWalletDecisionThoughtContexts((previous) => ({
        ...previous,
        [decision.id]: {
          candidate,
          loadedAt: Date.now(),
          riskAssessment,
          thoughtAnalysis,
          warnings: [...candidateResponse.warnings, ...thoughtResponse.warnings, ...riskAssessment.warnings],
        },
      }));
    } catch {
      setWalletDecisionThoughtMessages((previous) => ({
        ...previous,
        [decision.id]: '这次脑回路没拿稳。',
      }));
    } finally {
      setWalletDecisionThoughtLoadingId(null);
    }
  };

  const toggleWalletDecisionThought = async (decision: WalletDecision) => {
    const isExpanded = expandedWalletDecisionIds.includes(decision.id);
    if (isExpanded) {
      setExpandedWalletDecisionIds((previous) => previous.filter((id) => id !== decision.id));
      return;
    }
    setExpandedWalletDecisionIds((previous) => Array.from(new Set([...previous, decision.id])));
    if (!walletDecisionThoughtContexts[decision.id]) {
      await loadWalletDecisionThoughtContext(decision);
    }
  };

  const latestValueFromReview = (review: WalletFundDecisionReview) => {
    if (review.draft.action === 'buy' && (review.candidate.sourceType === 'money_fund' || review.candidate.poolAssessment.category === 'cash_parking')) {
      return 1;
    }
    const latestValue = review.candidate.latestValue;
    return typeof latestValue === 'number' && Number.isFinite(latestValue) && latestValue > 0
      ? latestValue
      : null;
  };

  const draftWithSuggestedNav = (review: WalletFundDecisionReview) => {
    const suggestedNav = latestValueFromReview(review);
    return {
      ...review.draft,
      suggestedNav,
      suggestedNavAt: suggestedNav ? Date.now() : null,
      suggestedNavSource: suggestedNav
        ? (review.candidate.sourceType === 'money_fund' || review.candidate.poolAssessment.category === 'cash_parking'
          ? 'cash_like_unit_nav' as const
          : 'candidate_latest_value' as const)
        : null,
    };
  };

  const seedDecisionNavInput = (decision: WalletDecision, message?: string) => {
    const suggestedNav = decision.suggestedNav;
    if (decision.action !== 'buy' || !suggestedNav) return;
    setWalletDecisionNavInputs((previous) => ({
      ...previous,
      [decision.id]: formatNav(suggestedNav),
    }));
    setWalletDecisionNavMeta((previous) => ({
      ...previous,
      [decision.id]: {
        manual: false,
        message: message ?? `建议净值来自${formatDecisionNavSource(decision.suggestedNavSource)}。`,
        resolvedAt: decision.suggestedNavAt,
        source: decision.suggestedNavSource ?? 'candidate_latest_value',
      },
    }));
  };

  const updateDecisionNavInput = (decisionId: string, value: string) => {
    setWalletDecisionNavInputs((previous) => ({ ...previous, [decisionId]: value }));
    setWalletDecisionNavMeta((previous) => ({
      ...previous,
      [decisionId]: {
        manual: true,
        // 工程占位文案，最终语气留给小仓鼠审核。
        message: '小仓鼠手动改过确认净值。',
        resolvedAt: Date.now(),
        source: 'manual',
      },
    }));
  };

  const applyNavResolutionToCard = (decisionId: string, result: WalletBuyNavResolution) => {
    setWalletDecisionNavMeta((previous) => ({
      ...previous,
      [decisionId]: {
        manual: false,
        // 工程占位文案，最终语气留给小仓鼠审核。
        message: result.ok
          ? `刚刚按${formatDecisionNavSource(result.source)}更新了确认净值。`
          : '今天净值没拿稳，白云小姐先不硬买。',
        resolvedAt: result.resolvedAt,
        source: result.source,
      },
    }));
    const nav = result.nav;
    if (result.ok && nav) {
      setWalletDecisionNavInputs((previous) => ({
        ...previous,
        [decisionId]: formatNav(nav),
      }));
    }
  };

  const refreshDecisionNav = async (decision: WalletDecision) => {
    setWalletDecisionNavLoadingId(decision.id);
    try {
      const result = await resolveWalletBuyNav(decision);
      applyNavResolutionToCard(decision.id, result);
      return result;
    } finally {
      setWalletDecisionNavLoadingId(null);
    }
  };

  const analyzeSelectedWalletFund = async () => {
    const dataEpoch = captureBackupRestoreDataEpoch();
    if (!fundSearchCandidate) {
      setFundSearchMessage('先选一只基金，再让白云小姐分析噢。');
      return;
    }
    setFundSearchLoading(true);
    try {
      const initial = await runBackupRestoreDataEpochCommit(dataEpoch, async () => {
        const currentWallet = await loadOrCreateDefaultWallet({ initialBudget: 100 });
        const [currentPreferences, currentHoldings, currentTransactions] = await Promise.all([
          loadOrCreateWalletPreferences(currentWallet.id),
          loadWalletHoldings(currentWallet.id),
          loadWalletTransactions(currentWallet.id),
        ]);
        return { currentHoldings, currentPreferences, currentTransactions, currentWallet };
      });
      if (!initial.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      setFundSearchMessage('');
      const {
        currentHoldings,
        currentPreferences,
        currentTransactions,
        currentWallet,
      } = initial.value;
      const result = await buildWalletFundDecisionFromText({
        apiKey: financeReasoningReady ? financeReasoningKey : undefined,
        connection: financeReasoningReady ? financeReasoningConnection : undefined,
        holdings: currentHoldings,
        text: fundSearchCandidate.code,
        transactions: currentTransactions,
        wallet: currentWallet,
        walletPreferences: currentPreferences ?? undefined,
      });
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      if (result.kind !== 'decision_ready' || !result.review.generatedDecision.valid) {
        setFundSearchMessage(result.notice || '这只基金今天没分析稳，白云小姐先不写决定卡。');
        return;
      }

      const created = await runBackupRestoreDataEpochCommit(dataEpoch, () => (
        createWalletDecision(currentWallet.id, draftWithSuggestedNav(result.review))
      ));
      if (!created.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      const decision = created.value;
      const refreshed = await refreshWalletState(dataEpoch);
      if (refreshed !== true || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      cacheGeneratedDecisionThought(decision.id, result.review);
      seedDecisionNavInput(decision, '这张卡先用了候选基金的最新值。');
      setFundSearchCandidate(result.review.candidate);
      setFundSearchMessage('白云小姐写好一张待确认小卡片啦。');
      queueWalletPageNotice('我给小仓鼠放了一张 ' + decision.fundName + ' 的小金库卡片。');
    } catch {
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      setFundSearchMessage('这只基金今天没分析稳，白云小姐先不写决定卡。');
    } finally {
      setFundSearchLoading(false);
    }
  };

  const createTestWalletDecision = async () => {
    const dataEpoch = captureBackupRestoreDataEpoch();
    try {
      const created = await runBackupRestoreDataEpochCommit(dataEpoch, async () => {
        const currentWallet = wallet ?? await loadOrCreateDefaultWallet({ initialBudget: 100 });
        return createWalletDecision(currentWallet.id, {
          action: 'buy',
          amount: 10,
          confidence: 72,
          fundCode: '000001',
          fundName: '白云测试稳稳基金',
          fundType: '测试基金',
          reasoning: '我先用 10 元做一张测试决定卡，看看小金库确认流程是不是乖乖跑通。',
          riskWarning: '这只是本地测试记录，不是真实购买，也不是收益承诺噢。',
          source: 'baiyun',
          suggestedNav: 1,
          suggestedNavAt: Date.now(),
          suggestedNavSource: 'manual',
          whyNotMore: '现在还没接真实行情，我只拿一点点小金额试流程，不多买。',
        });
      });
      if (!created.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      const decision = created.value;
      const refreshed = await refreshWalletState(dataEpoch);
      if (refreshed !== true || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      seedDecisionNavInput(decision, '调试卡默认净值是 1.0000。');
    } catch {
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      Alert.alert('决定卡没写好', '白云小姐刚刚手滑了，等一下再给小仓鼠写一张><');
    }
  };

  const clearDebugWalletDecisions = async () => {
    Alert.alert('清理测试历史', '只会清掉没执行过的「白云测试稳稳基金」卡片，真实基金记录不会动。', [
      { text: '先不清', style: 'cancel' },
      {
        text: '清理',
        style: 'destructive',
        onPress: () => {
          const dataEpoch = captureBackupRestoreDataEpoch();
          void runBackupRestoreDataEpochCommit(dataEpoch, async () => {
            const currentWallet = await loadOrCreateDefaultWallet({ initialBudget: 100 });
            return deleteWalletDebugDecisions(currentWallet.id);
          })
            .then(async (deleted) => {
              if (!deleted.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
              const refreshed = await refreshWalletState(dataEpoch);
              if (refreshed !== true || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
              const count = deleted.value;
              setWalletDecisionMessage(count ? `清掉 ${count} 张测试小卡片啦。` : '没有需要清理的测试小卡片。');
            })
            .catch(() => {
              if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
              setWalletError('测试历史刚刚没清稳，白云小姐等会儿再试><');
            });
        },
      },
    ]);
  };

  const createRealWalletDecision = async () => {
    const dataEpoch = captureBackupRestoreDataEpoch();
    setWalletLoading(true);
    try {
      const initial = await runBackupRestoreDataEpochCommit(dataEpoch, async () => {
        const currentWallet = await loadOrCreateDefaultWallet({ initialBudget: 100 });
        const [currentPreferences, currentHoldings, currentTransactions] = await Promise.all([
          loadOrCreateWalletPreferences(currentWallet.id),
          loadWalletHoldings(currentWallet.id),
          loadWalletTransactions(currentWallet.id),
        ]);
        return { currentHoldings, currentPreferences, currentTransactions, currentWallet };
      });
      if (!initial.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      setWalletError('');
      setWalletDecisionMessage('');
      setWalletAutoPickTrace(null);
      const {
        currentHoldings,
        currentPreferences,
        currentTransactions,
        currentWallet,
      } = initial.value;
      const result = await buildWalletFundDecisionFromPools({
        apiKey: financeReasoningReady ? financeReasoningKey : undefined,
        connection: financeReasoningReady ? financeReasoningConnection : undefined,
        holdings: currentHoldings,
        transactions: currentTransactions,
        wallet: currentWallet,
        walletPreferences: currentPreferences ?? undefined,
      });
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      if (result.kind !== 'decision_ready') {
        setWalletAutoPickTrace(result.selectionTrace ?? null);
        setWalletDecisionMessage(result.notice || '今天基金数据没拿稳，白云小姐先不乱写决定卡><');
        setWalletError(result.notice || '今天基金数据没拿稳，白云小姐先不乱写决定卡><');
        return;
      }
      if (!result.review.generatedDecision.valid) {
        setWalletAutoPickTrace(result.review.selectionTrace ?? null);
        setWalletDecisionMessage(result.notice || '今天基金数据没拿稳，白云小姐先不乱写决定卡><');
        setWalletError(result.notice || '今天基金数据没拿稳，白云小姐先不乱写决定卡><');
        return;
      }

      const created = await runBackupRestoreDataEpochCommit(dataEpoch, () => (
        createWalletDecision(currentWallet.id, draftWithSuggestedNav(result.review))
      ));
      if (!created.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      const decision = created.value;
      const refreshed = await refreshWalletState(dataEpoch);
      if (refreshed !== true || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      cacheGeneratedDecisionThought(decision.id, result.review);
      seedDecisionNavInput(decision, '这张卡先用了候选基金的最新值。');
      setWalletAutoPickTrace(result.review.selectionTrace ?? null);
      setWalletDecisionMessage(result.notice);
      queueWalletPageNotice('我刚刚看完真实候选，放了一张 ' + decision.fundName + ' 的小金库卡片。');
    } catch {
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      setWalletDecisionMessage('今天基金数据没拿稳，白云小姐先不乱写决定卡><');
      setWalletError('今天基金数据没拿稳，白云小姐先不乱写决定卡><');
    } finally {
      setWalletLoading(false);
    }
  };

  const approveDecision = async (decisionId: string) => {
    const dataEpoch = captureBackupRestoreDataEpoch();
    let decision: WalletDecision | null = null;
    try {
      const initial = await runBackupRestoreDataEpochCommit(dataEpoch, async () => {
        const currentWallet = await loadOrCreateDefaultWallet({ initialBudget: 100 });
        const currentDecisions = await loadWalletDecisions(currentWallet.id, 200);
        return currentDecisions.find((item) => item.id === decisionId) ?? null;
      });
      if (!initial.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      decision = initial.value;
    } catch {
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      Alert.alert('先暂停一下', '这张决定卡刚刚没找到，白云小姐先不动小钱钱。');
      return;
    }
    if (!decision) {
      Alert.alert('先暂停一下', '这张决定卡刚刚没找到，白云小姐先不动小钱钱。');
      return;
    }
    if (decision.action !== 'buy') {
      try {
        const approved = await runBackupRestoreDataEpochCommit(dataEpoch, () => (
          approveWalletDecision({ decisionId })
        ));
        if (!approved.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
        const refreshed = await refreshWalletState(dataEpoch);
        if (refreshed !== true || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
        queueWalletPageNotice('小金库里 ' + decision.fundName + ' 的观察卡已经记下来了。');
      } catch {
        if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
        Alert.alert('先暂停一下', '这张决定卡刚刚没能记录进去，白云小姐先不动小钱钱。');
      }
      return;
    }
    setWalletDecisionNavLoadingId(decisionId);
    try {
      const result = await resolveWalletBuyNav(decision);
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      const manualNav = parseNavInput(walletDecisionNavInputs[decision.id] ?? '');
      const manual = walletDecisionNavMeta[decision.id]?.manual === true;
      const nav = result.ok && result.nav ? result.nav : manual ? manualNav : null;
      if (!nav) {
        Alert.alert('净值还没拿稳', '今天净值没拿稳，白云小姐先不硬买。');
        return;
      }
      const approved = await runBackupRestoreDataEpochCommit(dataEpoch, () => (
        approveWalletBuyDecision({ decisionId, nav })
      ));
      if (!approved.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      const refreshed = await refreshWalletState(dataEpoch);
      if (refreshed !== true || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      applyNavResolutionToCard(decision.id, result);
      if (!result.ok && manual) {
        setWalletDecisionNavMeta((previous) => ({
          ...previous,
          [decision.id]: {
            manual: true,
            message: '按小仓鼠手动确认的净值记入本地模拟账。',
            resolvedAt: Date.now(),
            source: 'manual',
          },
        }));
      }
      queueWalletPageNotice('小金库已经按确认净值记下 ' + decision.fundName + ' 这一笔啦。');
    } catch (error) {
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      const message = error instanceof Error && error.message === 'wallet-cash-not-enough'
        ? '小金库现金不够啦，白云小姐不会硬买。'
        : '这张决定卡刚刚没能记录进去，白云小姐先不动小钱钱。';
      Alert.alert('先暂停一下', message);
    } finally {
      setWalletDecisionNavLoadingId(null);
    }
  };

  const rejectDecision = async (decisionId: string) => {
    const dataEpoch = captureBackupRestoreDataEpoch();
    const decision = walletDecisions.find((item) => item.id === decisionId);
    const updated = await runBackupRestoreDataEpochCommit(
      dataEpoch,
      () => updateWalletDecisionStatus(decisionId, 'rejected'),
    );
    if (!updated.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
    const refreshed = await refreshWalletState(dataEpoch);
    if (refreshed !== true || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
    if (decision) queueWalletPageNotice('小仓鼠刚刚没有选择 ' + decision.fundName + '，我已经记住这次不买啦。');
    setWalletFocusDecisionId((current) => (current === decisionId ? null : current));
  };

  const deferDecision = async (decisionId: string) => {
    const dataEpoch = captureBackupRestoreDataEpoch();
    const decision = walletDecisions.find((item) => item.id === decisionId);
    const updated = await runBackupRestoreDataEpochCommit(
      dataEpoch,
      () => updateWalletDecisionStatus(decisionId, 'deferred'),
    );
    if (!updated.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
    const refreshed = await refreshWalletState(dataEpoch);
    if (refreshed !== true || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
    if (decision) queueWalletPageNotice(decision.fundName + ' 这张小卡片先放到以后再说。');
    setWalletFocusDecisionId((current) => (current === decisionId ? null : current));
  };

  useEffect(() => {
    walletDecisions.forEach((decision) => {
      if (decision.status === 'proposed' && decision.action === 'buy' && decision.suggestedNav && !walletDecisionNavInputs[decision.id]) {
        seedDecisionNavInput(decision);
      }
    });
  }, [walletDecisions, walletDecisionNavInputs]);

  return {
    toggleWalletDecisionThought,
    updateDecisionNavInput,
    refreshDecisionNav,
    createTestWalletDecision,
    clearDebugWalletDecisions,
    createRealWalletDecision,
    approveDecision,
    rejectDecision,
    deferDecision,
    analyzeSelectedWalletFund,
    cacheGeneratedDecisionThought,
    seedDecisionNavInput,
  };
}

export type WalletDecisions = ReturnType<typeof useWalletDecisions>;
