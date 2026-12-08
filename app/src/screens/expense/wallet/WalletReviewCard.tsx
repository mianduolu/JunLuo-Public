// 记账页分区 · WalletReviewCard。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { View } from 'react-native';

import { AppText as Text } from '../../../components/AppText';
import { formatDate } from '../formatters';
import { styles } from '../expenseStyles';
import type { WalletController } from '../useExpenseWallet';

export function WalletReviewCard({ walletReview }: WalletController) {
  return (
    <View style={styles.walletCard}>
      <Text style={styles.sectionTitle}>今日复盘</Text>
      {walletReview ? (
        <>
          <Text style={styles.walletBodyText}>{walletReview.summary}</Text>
          <Text style={styles.walletBodyText}>{walletReview.profitText}</Text>
          {walletReview.riskNotes.map((note) => (
            <Text key={note} style={styles.walletBodyText}>提醒：{note}</Text>
          ))}
          {walletReview.dataNotes.map((note) => (
            <Text key={note} style={styles.walletHint}>{note}</Text>
          ))}
          <Text style={styles.walletHint}>复盘时间：{formatDate(walletReview.generatedAt)}</Text>
        </>
      ) : (
        <Text style={styles.emptyText}>点一下“刷新估值”，白云小姐就会看一眼持仓，写一小段今天的复盘。</Text>
      )}
    </View>
  );
}
