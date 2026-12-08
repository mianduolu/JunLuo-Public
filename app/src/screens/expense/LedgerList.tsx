// 记账页分区 · LedgerList。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { Pressable, View } from 'react-native';

import { AppText as Text } from '../../components/AppText';
import { formatDate, formatMoney } from './formatters';
import { styles } from './expenseStyles';
import type { ExpenseLedger } from './useExpenseLedger';

export function LedgerList({ entries, refundOriginalStates, rangeWindow, beginEdit, confirmDelete }: ExpenseLedger) {
  return (
    <View style={styles.listCard}>
      <Text style={styles.sectionTitle}>{rangeWindow.label}记录</Text>
      {entries.length ? entries.map((entry) => (
        <Pressable
          key={entry.id}
          onLongPress={() => confirmDelete(entry)}
          onPress={() => beginEdit(entry)}
          style={styles.entryRow}
        >
          <View style={styles.entryCopy}>
            <Text style={styles.entryNote}>{entry.note}</Text>
            <Text style={styles.entryMeta}>
              {entry.category} · {formatDate(entry.occurredAt)} · {entry.source === 'chat' ? '聊天记入' : '手动记入'}
              {entry.type === 'refund' ? ` · 退款 · ${refundOriginalStates[entry.id] === 'deleted'
                ? '原账已删除' : refundOriginalStates[entry.id] === 'missing'
                  ? '原账暂缺' : refundOriginalStates[entry.id] === 'inconsistent'
                    ? '关联需核对' : entry.originalExpenseId ? '已关联原账' : '独立退款'}` : ''}
            </Text>
          </View>
          <Text style={entry.type !== 'expense' ? styles.entryIncome : styles.entryExpense}>
            {entry.type !== 'expense' ? '+' : '-'}{formatMoney(entry.amount)}
          </Text>
        </Pressable>
      )) : (
        <Text style={styles.emptyText}>这个范围还没有账本记录。可以在这里手动记，也可以在聊天里说“我花了五块钱买冰淇淋”。</Text>
      )}
    </View>
  );
}
