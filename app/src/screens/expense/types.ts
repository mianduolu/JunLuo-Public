import type {
  FundCandidate,
  FundProfile,
  FundSourceType,
  FundThoughtAnalysis,
  FundThoughtSignalType,
} from '../../backend/backendClient';
import type { WalletFundSelectionTrace } from '../../expense/walletFundDecisionPipeline';
import type { WalletRiskAssessment } from '../../expense/walletRiskRules';
import type {
  AiWallet,
  WalletAvoidType,
  WalletDecisionNavSource,
  WalletPreferredPool,
  WalletPreferenceConfig,
  WalletRiskProfile,
} from '../../expense/walletStore';

export type ExpenseRange = 'month' | 'lastMonth' | 'last30';
export type ExpenseTab = 'ledger' | 'wallet';

export type WalletDecisionThoughtContext = {
  candidate: FundCandidate;
  loadedAt: number;
  riskAssessment: WalletRiskAssessment;
  selectionTrace?: WalletFundSelectionTrace;
  thoughtAnalysis: FundThoughtAnalysis;
  warnings: string[];
};

export type WalletDecisionNavMeta = {
  manual: boolean;
  message: string;
  resolvedAt: number | null;
  source: WalletDecisionNavSource | 'none';
};

export type WalletManualHoldingForm = {
  avgCostNav: string;
  fundCode: string;
  fundName: string;
  fundType: string;
  latestNav: string;
  shares: string;
  totalCost: string;
  warnDownPct: string;
  warnUpPct: string;
};

export type WalletPreferenceForm = {
  avoidTypes: WalletAvoidType[];
  budget: string;
  comfortSingleAmount: string;
  enabled: boolean;
  preferredPools: WalletPreferredPool[];
  riskProfile: WalletRiskProfile;
  tendency: string;
};

export const walletRiskProfileOptions: Array<{ label: string; value: WalletRiskProfile }> = [
  { label: '只看现金', value: 'cash_like' },
  { label: '稳稳一点', value: 'low' },
  { label: '可以看宽基', value: 'medium' },
];

export const walletPreferredPoolOptions: Array<{ label: string; value: WalletPreferredPool }> = [
  { label: '现金停泊', value: 'cash_parking' },
  { label: '稳健', value: 'stable' },
  { label: '宽基', value: 'broad_index' },
];

export const walletAvoidTypeOptions: Array<{ label: string; value: WalletAvoidType }> = [
  { label: '主题', value: 'watchlist' },
  { label: 'ETF', value: 'etf' },
  { label: 'QDII', value: 'qdii' },
  { label: '商品', value: 'commodity' },
  { label: '行业', value: 'industry' },
];

export type CategoryTotal = {
  amount: number;
  category: string;
  color: string;
  percent: number;
};

export const rangeOptions: Array<{ label: string; value: ExpenseRange }> = [
  { label: '本月', value: 'month' },
  { label: '上月', value: 'lastMonth' },
  { label: '近30天', value: 'last30' },
];

export const categoryColors = [
  '#F5A89B',
  '#A9D4F8',
  '#FFD88D',
  '#9FD3B1',
  '#CDB8FF',
  '#F6B6D0',
  '#8FD4D1',
  '#F0C38D',
  '#B7C6F7',
  '#BFD7A8',
];

export const WALLET_HISTORY_PREVIEW_LIMIT = 6;
