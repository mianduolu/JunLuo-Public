// 记账页分区 · WalletAccountCard。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { Pressable, View } from 'react-native';

import { AppText as Text } from '../../../components/AppText';
import { formatDate, formatMoney, formatPercent } from '../formatters';
import { styles } from '../expenseStyles';
import type { WalletController } from '../useExpenseWallet';

export function WalletAccountCard({ wallet, walletLoading, walletError, walletMarketValue, walletFloatingProfit, walletFloatingProfitPct, latestWalletSnapshot, refreshWalletValuationState }: WalletController) {
  return (
    <View style={styles.walletAccountCard}>
      <View style={styles.walletSectionHeader}>
        <View>
          <Text style={styles.sectionTitle}>{wallet?.name ?? '白云小金库'}</Text>
          <Text style={styles.walletHint}>先跑通本地小账本，不接真实行情噢</Text>
        </View>
        <Pressable onPress={() => void refreshWalletValuationState()} style={styles.walletGhostButton}>
          <Text style={styles.walletGhostButtonText}>{walletLoading ? '翻账本中' : '刷新估值'}</Text>
        </Pressable>
      </View>
      {walletError ? <Text style={styles.walletErrorText}>{walletError}</Text> : null}
      <View style={styles.walletMetricGrid}>
        <View style={styles.walletMetricItem}>
          <Text style={styles.walletMetricLabel}>总预算</Text>
          <Text style={styles.walletMetricValue}>{formatMoney(wallet?.totalBudget ?? 0)}</Text>
        </View>
        <View style={styles.walletMetricItem}>
          <Text style={styles.walletMetricLabel}>剩余现金</Text>
          <Text style={styles.walletMetricValue}>{formatMoney(wallet?.cashBalance ?? 0)}</Text>
        </View>
        <View style={styles.walletMetricItem}>
          <Text style={styles.walletMetricLabel}>已投入</Text>
          <Text style={styles.walletMetricValue}>{formatMoney(wallet?.investedAmount ?? 0)}</Text>
        </View>
        <View style={styles.walletMetricItem}>
          <Text style={styles.walletMetricLabel}>当前估值</Text>
          <Text style={styles.walletMetricValue}>{formatMoney(walletMarketValue)}</Text>
        </View>
      </View>
      <Text style={[styles.walletProfitText, walletFloatingProfit >= 0 ? styles.walletProfitPositive : styles.walletProfitNegative]}>
        浮盈亏 {walletFloatingProfit >= 0 ? '+' : ''}{formatMoney(walletFloatingProfit)}（{formatPercent(walletFloatingProfitPct)}）
      </Text>
      {latestWalletSnapshot ? (
        <Text style={styles.walletHint}>最近快照：{formatDate(latestWalletSnapshot.snapshotAt)}</Text>
      ) : null}
    </View>
  );
}
