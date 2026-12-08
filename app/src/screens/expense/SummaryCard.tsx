// 记账页分区 · SummaryCard。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { View } from 'react-native';

import { AppText as Text } from '../../components/AppText';
import { formatMoney } from './formatters';
import { styles } from './expenseStyles';
import type { ExpenseLedger } from './useExpenseLedger';

export function SummaryCard({ rangeWindow, summary }: ExpenseLedger) {
  return (
    <View style={styles.summaryCard}>
      <Text style={styles.summaryLabel}>{rangeWindow.label}</Text>
      <View style={styles.summaryRow}>
        <View>
          <Text style={styles.summaryName}>支出</Text>
          <Text style={styles.expenseAmount}>{formatMoney(summary.expense)}</Text>
        </View>
        <View>
          <Text style={styles.summaryName}>收入</Text>
          <Text style={styles.incomeAmount}>{formatMoney(summary.income)}</Text>
        </View>
      </View>
      <View style={styles.summaryRow}>
        <View><Text style={styles.summaryName}>退款</Text><Text style={styles.incomeAmount}>{formatMoney(summary.refund)}</Text></View>
        <View><Text style={styles.summaryName}>净支出</Text><Text style={styles.expenseAmount}>{formatMoney(summary.netExpense)}</Text></View>
      </View>
      <Text style={styles.balanceText}>结余 {formatMoney(summary.income - summary.netExpense)}</Text>
    </View>
  );
}
