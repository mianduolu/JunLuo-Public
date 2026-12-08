// 记账页分区 · WalletHistoryCard。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { View } from 'react-native';

import { AppText as Text } from '../../../components/AppText';
import { formatDate, formatMoney } from '../formatters';
import { getDecisionActionLabel, getDecisionStatusLabel } from '../walletFormatters';
import { styles } from '../expenseStyles';
import type { WalletController } from '../useExpenseWallet';

export function WalletHistoryCard({ walletTransactions, walletHistory, visibleWalletHistory, hiddenWalletHistoryCount }: WalletController) {
  return (
    <View style={styles.walletCard}>
      <Text style={styles.sectionTitle}>历史记录</Text>
      {walletHistory.length ? visibleWalletHistory.map((decision) => (
        <View key={decision.id} style={styles.walletListRow}>
          <View style={styles.entryCopy}>
            <Text style={styles.entryNote}>{decision.fundName}</Text>
            <Text style={styles.entryMeta}>
              {formatDate(decision.createdAt)} · {getDecisionActionLabel(decision.action)} · {getDecisionStatusLabel(decision.status)}
            </Text>
          </View>
          <Text style={styles.walletRowStrong}>{formatMoney(decision.amount)}</Text>
        </View>
      )) : (
        <Text style={styles.emptyText}>历史还空空的。拒绝、暂缓或同意后的决定都会在这里排队。</Text>
      )}
      {hiddenWalletHistoryCount ? (
        <Text style={styles.walletHint}>还有 {hiddenWalletHistoryCount} 条历史先收起来啦。</Text>
      ) : null}
      {walletTransactions.length ? (
        <Text style={styles.walletHint}>交易记录：已经有 {walletTransactions.length} 条本地模拟记录。</Text>
      ) : null}
    </View>
  );
}
