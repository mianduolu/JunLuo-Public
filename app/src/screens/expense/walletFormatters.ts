import type {
  FundCandidate,
  FundProfile,
  FundSourceType,
  FundThoughtSignalType,
} from '../../backend/backendClient';
import type { WalletFundSelectionTrace } from '../../expense/walletFundDecisionPipeline';
import type { WalletHealthStatus } from '../../expense/walletHealthCheck';
import type { WalletRiskAssessment } from '../../expense/walletRiskRules';
import type { WalletDecisionAction, WalletDecisionStatus, WalletPreferenceConfig, AiWallet, WalletDecisionNavSource, WalletPreferredPool, WalletAvoidType, WalletRiskProfile } from '../../expense/walletStore';
import type { WalletWatchlistItem } from '../../expense/walletWatchlistService';
import { formatMaybeMoney, formatMaybeNumber, formatMaybePercent, formatMoney, formatNav, formatPercent, formatPlainPercent } from './formatters';
import {
  walletAvoidTypeOptions,
  walletPreferredPoolOptions,
  type WalletManualHoldingForm,
  type WalletPreferenceForm,
} from './types';

export function createEmptyManualHoldingForm(): WalletManualHoldingForm {
  return {
    avgCostNav: '',
    fundCode: '',
    fundName: '',
    fundType: '',
    latestNav: '',
    shares: '',
    totalCost: '',
    warnDownPct: '-3',
    warnUpPct: '15',
  };
}

export function createWalletPreferenceForm(wallet: AiWallet | null, preferences: WalletPreferenceConfig | null): WalletPreferenceForm {
  return {
    avoidTypes: preferences?.avoidTypes ?? [],
    budget: wallet ? String(wallet.totalBudget) : '100',
    comfortSingleAmount: preferences?.comfortSingleAmount ? String(preferences.comfortSingleAmount) : '',
    enabled: preferences?.enabled ?? true,
    preferredPools: preferences?.preferredPools ?? [],
    riskProfile: wallet?.riskProfile ?? 'low',
    tendency: preferences?.tendency ?? '',
  };
}

export function formatWalletRiskProfileLabel(profile: WalletRiskProfile | undefined) {
  if (profile === 'cash_like') return '只看现金';
  if (profile === 'medium') return '可以看宽基';
  if (profile === 'high') return '高风险';
  return '稳稳一点';
}

export function formatWalletPreferenceSummary(preferences: WalletPreferenceConfig | null) {
  if (!preferences) return '还没写计划，先按默认小额稳稳路线来。';
  if (!preferences.enabled) return '这次先不让白云小姐自动挑基金，只看记录和观察。';
  const poolLabels = preferences.preferredPools
    .map((pool) => walletPreferredPoolOptions.find((option) => option.value === pool)?.label)
    .filter(Boolean)
    .join('、');
  const avoidLabels = preferences.avoidTypes
    .map((type) => walletAvoidTypeOptions.find((option) => option.value === type)?.label)
    .filter(Boolean)
    .join('、');
  const parts = [
    poolLabels ? `更想先看：${poolLabels}` : '先按现金、稳健、宽基顺序看',
    avoidLabels ? `暂时避开：${avoidLabels}` : '',
    preferences.comfortSingleAmount ? `舒服单笔：${formatMoney(preferences.comfortSingleAmount)}` : '舒服单笔：默认 10 元',
    preferences.tendency.trim() ? `小计划：${preferences.tendency.trim()}` : '',
  ].filter(Boolean);
  return parts.join('。');
}

export function formatDecisionNavSource(source: WalletDecisionNavSource | 'none' | null) {
  if (source === 'nav_history') return '净值历史';
  if (source === 'candidate_latest_value') return '候选最新值';
  if (source === 'cash_like_unit_nav') return '现金类确认净值';
  if (source === 'manual') return '手动净值';
  return '还没拿到';
}

export function getDecisionActionLabel(action: WalletDecisionAction) {
  const labels: Record<WalletDecisionAction, string> = {
    buy: '买入',
    observe: '观察',
    hold: '继续看',
    pause: '暂停',
  };
  return labels[action];
}

export function getDecisionStatusLabel(status: WalletDecisionStatus) {
  const labels: Record<WalletDecisionStatus, string> = {
    approved: '已同意',
    blocked: '已拦住',
    deferred: '以后再说',
    executed: '已记录',
    expired: '已过期',
    proposed: '等小仓鼠决定',
    rejected: '已拒绝',
  };
  return labels[status];
}

export function getWalletHealthStatusLabel(status: WalletHealthStatus) {
  const labels: Record<WalletHealthStatus, string> = {
    blocked: '要先停一下',
    ok: '已就绪',
    warning: '要留意',
  };
  return labels[status];
}

export function getFundPoolStatusLabel(status: FundCandidate['poolAssessment']['status']) {
  const labels: Record<FundCandidate['poolAssessment']['status'], string> = {
    blocked: '已拦住',
    eligible: '可考虑',
    observe_only: '只观察',
  };
  return labels[status];
}

export function getAutoPickCandidateLabel(candidate: WalletFundSelectionTrace['poolSummaries'][number]['topCandidate']) {
  if (!candidate) return '';
  if (candidate.canBuy) return `能买一点，上限 ${formatMoney(candidate.suggestedMaxAmount)}`;
  return '这次只能观察';
}

export function getAutoPickRowBadge(trace: WalletFundSelectionTrace, summary: WalletFundSelectionTrace['poolSummaries'][number]) {
  if (!summary.topCandidate) return '跳过';
  if (summary.topCandidate.code === trace.selectedCode) return '最后选中';
  return summary.topCandidate.canBuy ? '也能买' : '只观察';
}

export function getAutoPickSummary(trace: WalletFundSelectionTrace) {
  const selected = trace.poolSummaries
    .map((summary) => summary.topCandidate)
    .find((candidate) => candidate?.code === trace.selectedCode);
  const preferenceNote = trace.preferenceNote ? `${trace.preferenceNote} ` : '';
  if (!selected) return `${preferenceNote}这次还没挑出能写进小卡片的基金。`;
  if (selected.canBuy) return `${preferenceNote}白云最后选它：不是只看规则分，而是因为这次能安全买一点。`;
  return `${preferenceNote}白云最后只放观察卡：这只还没过买入刹车。`;
}

export function getThoughtSignalLabel(signal: FundThoughtSignalType) {
  const labels: Record<FundThoughtSignalType, string> = {
    bearish: '偏谨慎',
    blocked: '已刹车',
    bullish: '偏积极',
    neutral: '中性',
  };
  return labels[signal];
}

export function formatAllowedActions(actions: WalletRiskAssessment['allowedActions']) {
  const labels: Record<WalletRiskAssessment['allowedActions'][number], string> = {
    buy: '买入',
    hold: '保持',
    observe: '观察',
    pause: '暂停',
  };
  return actions.map((action) => labels[action]).join(' / ');
}

export function formatSourceTypeLabel(sourceType: FundSourceType | undefined) {
  const labels: Record<FundSourceType, string> = {
    etf: 'ETF',
    index_fund: '指数基金',
    money_fund: '货币基金',
    open_fund: '开放式基金',
    unknown: '类型未知',
  };
  return sourceType ? labels[sourceType] : '类型未知';
}

export function hasProfileDetail(profile: FundProfile | null) {
  return Boolean(
    profile && (
      profile.manager ||
      profile.company ||
      profile.inceptionDate ||
      profile.latestScale ||
      profile.ratingInfo ||
      profile.managerInfo ||
      profile.companyInfo ||
      profile.feeInfo ||
      profile.scaleInfo
    ),
  );
}

export function formatFeeTableStatus(items: Array<Record<string, unknown>> | undefined) {
  return items?.length ? `${items.length}项` : '暂缺';
}

export function valueFromCandidateExtra(candidate: FundCandidate, key: string) {
  const value = candidate.extra[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function textFromCandidateExtra(candidate: FundCandidate, key: string) {
  const value = candidate.extra[key];
  return typeof value === 'string' ? value : '';
}

export function watchlistReturn(candidate: FundCandidate, key: keyof Pick<FundCandidate['performance'], 'return1m' | 'return3m' | 'return1y'>) {
  return candidate.performance[key] ?? candidate[key] ?? null;
}

export function watchlistMinPurchase(candidate: FundCandidate, profile?: FundProfile | null) {
  return profile?.minPurchaseAmount ?? valueFromCandidateExtra(candidate, 'minPurchaseAmount');
}

export function watchlistLatestValue(candidate: FundCandidate, profile?: FundProfile | null) {
  return profile?.latestValue ?? candidate.latestValue;
}

export function watchlistFeeRate(candidate: FundCandidate, profile?: FundProfile | null) {
  return profile?.feeRate ?? candidate.feeRate;
}

export function watchlistPurchaseStatus(candidate: FundCandidate, profile?: FundProfile | null) {
  return profile?.purchaseStatus || candidate.purchaseStatus || '暂缺';
}

export function watchlistManager(candidate: FundCandidate, profile?: FundProfile | null) {
  return profile?.manager ?? textFromCandidateExtra(candidate, 'manager');
}

export function watchlistCompany(candidate: FundCandidate, profile?: FundProfile | null) {
  return profile?.company ?? textFromCandidateExtra(candidate, 'company');
}

export function watchlistProfileCompleteness(candidate: FundCandidate, profile?: FundProfile | null) {
  const fields = [
    Boolean(watchlistPurchaseStatus(candidate, profile) && watchlistPurchaseStatus(candidate, profile) !== '暂缺'),
    watchlistMinPurchase(candidate, profile) !== null,
    watchlistFeeRate(candidate, profile) !== null,
    watchlistLatestValue(candidate, profile) !== null,
    Boolean(watchlistManager(candidate, profile)),
    Boolean(watchlistCompany(candidate, profile)),
    Boolean(profile?.inceptionDate ?? textFromCandidateExtra(candidate, 'inceptionDate')),
    Boolean(profile?.ratingInfo || profile?.rating || profile?.scaleInfo || profile?.latestScale),
  ];
  const filled = fields.filter(Boolean).length;
  return `${filled}/${fields.length}`;
}

export function watchlistRatingOrScale(profile?: FundProfile | null) {
  if (profile?.ratingInfo?.ratingSummary) return profile.ratingInfo.ratingSummary;
  if (profile?.rating) return profile.rating;
  return formatMaybeMoney(profile?.latestScale);
}

export function watchlistDetailMessage(candidate: FundCandidate, profile?: FundProfile | null) {
  if (!profile) return '完整资料暂缺，先显示候选池里已经拿到的字段。';
  if (!hasProfileDetail(profile)) return '完整资料拿到一部分，增强资料暂缺。';
  return '完整资料已补进来。';
}

export function buildWatchlistComparisonRows(items: WalletWatchlistItem[], profiles: Record<string, FundProfile | null>) {
  return [
    { label: '规则分', values: items.map((item) => ({ code: item.candidate.code, value: formatMaybeNumber(item.displayScore, 1) })) },
    { label: '池子状态', values: items.map((item) => ({ code: item.candidate.code, value: getFundPoolStatusLabel(item.candidate.poolAssessment.status) })) },
    { label: '近1月', values: items.map((item) => ({ code: item.candidate.code, value: formatMaybePercent(watchlistReturn(item.candidate, 'return1m')) })) },
    { label: '近3月', values: items.map((item) => ({ code: item.candidate.code, value: formatMaybePercent(watchlistReturn(item.candidate, 'return3m')) })) },
    { label: '近1年', values: items.map((item) => ({ code: item.candidate.code, value: formatMaybePercent(watchlistReturn(item.candidate, 'return1y')) })) },
    { label: '最大回撤', values: items.map((item) => ({ code: item.candidate.code, value: formatMaybePercent(item.candidate.performance.maxDrawdown1y) })) },
    { label: '波动率', values: items.map((item) => ({ code: item.candidate.code, value: formatPlainPercent(item.candidate.performance.volatility1y) })) },
    { label: '手续费', values: items.map((item) => ({ code: item.candidate.code, value: formatPlainPercent(watchlistFeeRate(item.candidate, profiles[item.candidate.code])) })) },
    { label: '申购状态', values: items.map((item) => ({ code: item.candidate.code, value: watchlistPurchaseStatus(item.candidate, profiles[item.candidate.code]) })) },
    { label: '起购金额', values: items.map((item) => ({ code: item.candidate.code, value: formatMaybeMoney(watchlistMinPurchase(item.candidate, profiles[item.candidate.code])) })) },
    { label: '风险标签', values: items.map((item) => ({ code: item.candidate.code, value: `${item.riskLabels.length} 个` })) },
    { label: '资料完整度', values: items.map((item) => ({ code: item.candidate.code, value: watchlistProfileCompleteness(item.candidate, profiles[item.candidate.code]) })) },
  ];
}
