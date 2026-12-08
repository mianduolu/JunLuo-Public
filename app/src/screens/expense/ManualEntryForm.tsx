// 记账页分区 · ManualEntryForm。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { Pressable, View } from 'react-native';

import { AppText as Text, AppTextInput as TextInput } from '../../components/AppText';
import { colors } from '../../theme/colors';
import type { ExpenseEntryType } from '../../expense/expenseStore';
import { styles } from './expenseStyles';
import type { ExpenseLedger } from './useExpenseLedger';

export function ManualEntryForm({ amount, setAmount, category, setCategory, note, setNote, occurredAtText, setOccurredAtText, type, setType, editingEntry, categoryChoices, resetEditor, saveEntry }: ExpenseLedger) {
  return (
    <View style={styles.editor}>
      <View style={styles.editorHeading}>
        <Text style={styles.sectionTitle}>{editingEntry ? '修改这一笔' : '手动记一笔'}</Text>
        {editingEntry ? (
          <Pressable onPress={resetEditor}>
            <Text style={styles.cancelEditText}>取消编辑</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.typeRow}>
        {(['expense', 'income', 'refund'] as ExpenseEntryType[]).map((item) => (
          <Pressable
            key={item}
            onPress={() => setType(item)}
            style={[styles.typeButton, type === item && styles.typeButtonActive]}
          >
            <Text style={[styles.typeText, type === item && styles.typeTextActive]}>
              {item === 'expense' ? '支出' : item === 'refund' ? '退款' : '收入'}
            </Text>
          </Pressable>
        ))}
      </View>
      <TextInput placeholderTextColor={colors.placeholder}
        keyboardType="decimal-pad"
        onChangeText={setAmount}
        placeholder="金额，例如 5"
        style={styles.input}
        value={amount}
      />
      <TextInput placeholderTextColor={colors.placeholder}
        onChangeText={setNote}
        placeholder={type === 'income' ? '说明，例如 工资到账' : type === 'refund' ? '说明，例如 商品退款' : '说明，例如 冰淇淋'}
        style={styles.input}
        value={note}
      />
      <TextInput placeholderTextColor={colors.placeholder}
        onChangeText={setOccurredAtText}
        placeholder="发生时间，例如 2026-06-04 21:30"
        style={styles.input}
        value={occurredAtText}
      />
      <View style={styles.categoryGrid}>
        {categoryChoices.map((item) => (
          <Pressable
            key={item}
            onPress={() => setCategory(item)}
            style={[styles.categoryChip, category === item && styles.categoryChipActive]}
          >
            <Text style={[styles.categoryText, category === item && styles.categoryTextActive]}>{item}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable onPress={() => void saveEntry()} style={styles.saveButton}>
        <Text style={styles.saveText}>{editingEntry ? '保存修改' : '记下来'}</Text>
      </Pressable>
    </View>
  );
}
