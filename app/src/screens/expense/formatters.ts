import type { ExpenseEntry, ExpenseEntryType } from '../../expense/expenseStore';
import { categoryColors, type CategoryTotal, type ExpenseRange } from './types';

export function formatMoney(value: number) {
  return `¥${value.toFixed(2)}`;
}

export function formatNav(value: number) {
  return value.toFixed(4);
}

export function parseNavInput(value: string) {
  const parsed = Number(value.replace(/[^\d.]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function parsePositiveInput(value: string) {
  const parsed = Number(value.replace(/[^\d.]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function parseOptionalSignedInput(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed.replace(/[^\d.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

export function toggleArrayValue<T extends string>(values: T[], value: T) {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}

export function formatPercent(value: number) {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

export function formatMaybePercent(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? formatPercent(value) : '-';
}

export function formatPlainPercent(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(2)}%` : '-';
}

export function formatMaybeMoney(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? formatMoney(value) : '-';
}

export function formatMaybeDateText(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed || '-';
}

export function formatMaybeNumber(value: number | null | undefined, digits = 2) {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '-';
}

export function formatMaybeNav(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? formatNav(value) : '-';
}

export function formatMaybeText(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed || '-';
}

export function formatFundDataWarning(value: string | null | undefined) {
  const text = value?.trim();
  if (!text) return '';
  if (/HTTPSConnectionPool|SSLError|UNEXPECTED_EOF|Max retries|fund\.eastmoney|Read timed out|ConnectTimeout|ConnectionError/i.test(text)) {
    return '基金资料源这次连得不稳，白云先只做观察，不拿它当买入依据。';
  }
  if (/AKShare|No module named|小管家没连上/i.test(text)) {
    return 'AKShare 小管家这次没拿稳，白云先只做观察。';
  }
  return text.length > 90 ? `${text.slice(0, 90)}...` : text;
}

export function formatDate(value: number) {
  return new Date(value).toLocaleString('zh-CN', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatEditorDate(value: number) {
  const date = new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day} ${hour}:${minute}`;
}

export function parseEditorDate(value: string) {
  const match = value.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{1,2}))?$/);
  if (!match) return null;
  const [, year, month, day, hour = '0', minute = '0'] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  if (Number.isNaN(date.getTime())) return null;
  return date.getTime();
}

export function getRangeWindow(range: ExpenseRange, now = new Date()) {
  if (range === 'last30') {
    const endAt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    return {
      label: '近30天',
      startAt: endAt - 30 * 24 * 60 * 60 * 1000,
      endAt,
    };
  }

  const offset = range === 'lastMonth' ? -1 : 0;
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
  return {
    label: range === 'lastMonth' ? '上月' : '本月',
    startAt: start.getTime(),
    endAt: end.getTime(),
  };
}

export function summarizeEntries(entries: ExpenseEntry[]) {
  const cents = entries.reduce((summary, entry) => {
    summary[entry.type] += Math.round(entry.amount * 100);
    return summary;
  }, { expense: 0, income: 0, refund: 0 });
  return { expense: cents.expense / 100, income: cents.income / 100,
    refund: cents.refund / 100, netExpense: (cents.expense - cents.refund) / 100 };
}

export function buildCategoryTotals(entries: ExpenseEntry[], type: ExpenseEntryType): CategoryTotal[] {
  const totals = new Map<string, number>();
  entries
    .filter((entry) => entry.type === type)
    .forEach((entry) => totals.set(entry.category, (totals.get(entry.category) ?? 0) + entry.amount));

  const totalAmount = Array.from(totals.values()).reduce((sum, amount) => sum + amount, 0);
  if (!totalAmount) return [];

  return Array.from(totals.entries())
    .sort(([, left], [, right]) => right - left)
    .map(([category, amount], index) => ({
      amount,
      category,
      color: categoryColors[index % categoryColors.length],
      percent: amount / totalAmount,
    }));
}
