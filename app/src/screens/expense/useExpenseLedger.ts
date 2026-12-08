// 记账页 · 账本状态与账本操作（容器 hook）。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { useEffect, useMemo, useState } from 'react';
import { Alert } from 'react-native';

import {
  canCommitBackupRestoreDataEpoch,
  captureBackupRestoreDataEpoch,
  runBackupRestoreDataEpochCommit,
} from '../../backup/backupRestoreCoordinator';
import { expenseCategories, incomeCategories } from '../../expense/expenseParser';
import {
  applyExpenseMutation,
  loadExpenseEntryById,
  loadExpenseEntriesBetween,
  loadExpenseRefundOriginalState,
  type ExpenseDraft,
  type ExpenseEntry,
  type ExpenseEntryType,
} from '../../expense/expenseStore';
import { buildCategoryTotals, formatEditorDate, formatMoney, getRangeWindow, parseEditorDate, summarizeEntries } from './formatters';
import type { ExpenseRange } from './types';

export function useExpenseLedger() {
  const [entries, setEntries] = useState<ExpenseEntry[]>([]);
  const [refundOriginalStates, setRefundOriginalStates] = useState<Record<string, string>>({});
  const [range, setRange] = useState<ExpenseRange>('month');
  const [chartType, setChartType] = useState<ExpenseEntryType>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('饮食');
  const [note, setNote] = useState('');
  const [occurredAtText, setOccurredAtText] = useState(formatEditorDate(Date.now()));
  const [type, setType] = useState<ExpenseEntryType>('expense');
  const [editingEntry, setEditingEntry] = useState<ExpenseEntry | null>(null);

  const rangeWindow = useMemo(() => getRangeWindow(range), [range]);
  const summary = useMemo(() => summarizeEntries(entries), [entries]);
  const categoryTotals = useMemo(() => buildCategoryTotals(entries, chartType), [entries, chartType]);
  const categoryChoices = type === 'income' ? incomeCategories : expenseCategories;
  const chartTotal = categoryTotals.reduce((sum, item) => sum + item.amount, 0);

  const refresh = async (
    dataEpoch = captureBackupRestoreDataEpoch(),
  ) => {
    const loaded = await runBackupRestoreDataEpochCommit(
      dataEpoch,
      async () => {
        const entries = await loadExpenseEntriesBetween(rangeWindow.startAt, rangeWindow.endAt);
        const states = await Promise.all(entries.filter((entry) => entry.type === 'refund')
          .map(async (entry) => [entry.id, await loadExpenseRefundOriginalState(entry)] as const));
        return { entries, states: Object.fromEntries(states) };
      },
    );
    if (!loaded.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return null;
    setEntries(loaded.value.entries);
    setRefundOriginalStates(loaded.value.states);
    return true;
  };

  useEffect(() => {
    void refresh();
  }, [rangeWindow.startAt, rangeWindow.endAt]);

  useEffect(() => {
    if (!editingEntry && !categoryChoices.includes(category)) {
      setCategory(categoryChoices[0]);
    }
  }, [category, categoryChoices, editingEntry]);

  const resetEditor = () => {
    setAmount('');
    setCategory(type === 'income' ? '工资' : '饮食');
    setNote('');
    setOccurredAtText(formatEditorDate(Date.now()));
    setType('expense');
    setEditingEntry(null);
  };

  const beginEdit = (entry: ExpenseEntry) => {
    setEditingEntry(entry);
    setAmount(String(entry.amount));
    setType(entry.type);
    setCategory(entry.category);
    setNote(entry.note);
    setOccurredAtText(formatEditorDate(entry.occurredAt));
  };

  const saveEntry = async () => {
    const parsedAmount = Number(amount.replace(/[^\d.]/g, ''));
    const parsedOccurredAt = parseEditorDate(occurredAtText);
    if (!Number.isFinite(parsedAmount) || (parsedAmount <= 0
      && !(parsedAmount === 0 && editingEntry?.amount === 0))) {
      Alert.alert('金额还不对', '小仓鼠先填一个有效金额。');
      return;
    }
    if (!parsedOccurredAt) {
      Alert.alert('时间还不对', '时间可以写成 2026-06-04 21:30 这样。');
      return;
    }

    const draft: ExpenseDraft = {
      amount: parsedAmount,
      category: editingEntry && category === editingEntry.category ? editingEntry.category
        : category.trim() || (type === 'income' ? '其他收入' : '其他'),
      note: editingEntry && note === editingEntry.note ? editingEntry.note
        : note.trim() || (type === 'income' ? '一笔收入' : type === 'refund' ? '一笔退款' : '一笔支出'),
      occurredAt: editingEntry && occurredAtText === formatEditorDate(editingEntry.occurredAt)
        ? editingEntry.occurredAt : parsedOccurredAt,
      source: editingEntry?.source ?? 'manual',
      type,
      originalExpenseId: editingEntry?.originalExpenseId ?? null,
    };
    const dataEpoch = captureBackupRestoreDataEpoch();
    const saved = await runBackupRestoreDataEpochCommit(
      dataEpoch,
      async () => {
        const originalExpected = draft.originalExpenseId
          ? await loadExpenseEntryById(draft.originalExpenseId) ?? undefined : undefined;
        return applyExpenseMutation({
          action: editingEntry ? 'update' : type === 'refund' ? 'refund' : 'create',
          id: editingEntry?.id ?? `expense-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
          draft, expected: editingEntry ?? undefined, originalExpected, executionAt: Date.now(),
        });
      },
    );
    if (!saved.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
    if (saved.value.status !== 'saved') {
      Alert.alert('账本未保存', saved.value.status === 'conflict'
        ? '记录已变化，请重新打开核对。' : '保存结果尚未确认，请先核对账本。');
      return;
    }
    const refreshed = await refresh(dataEpoch);
    if (refreshed !== true || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
    resetEditor();
  };

  const confirmDelete = (entry: ExpenseEntry) => {
    const dataEpoch = captureBackupRestoreDataEpoch();
    Alert.alert('删除这条账本记录？', `${entry.note} · ${formatMoney(entry.amount)}`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void runBackupRestoreDataEpochCommit(
            dataEpoch,
            () => applyExpenseMutation({ action: 'delete', id: entry.id, expected: entry, executionAt: Date.now() }),
          ).then(async (deleted) => {
            if (!deleted.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
            if (deleted.value.status !== 'saved') {
              Alert.alert('记录未删除', '请重新打开核对当前记录。');
              return;
            }
            await refresh(dataEpoch);
          });
        },
      },
    ]);
  };

  return {
    entries,
    refundOriginalStates,
    range,
    setRange,
    chartType,
    setChartType,
    amount,
    setAmount,
    category,
    setCategory,
    note,
    setNote,
    occurredAtText,
    setOccurredAtText,
    type,
    setType,
    editingEntry,
    rangeWindow,
    summary,
    categoryTotals,
    categoryChoices,
    chartTotal,
    refresh,
    resetEditor,
    beginEdit,
    saveEntry,
    confirmDelete,
  };
}

export type ExpenseLedger = ReturnType<typeof useExpenseLedger>;
