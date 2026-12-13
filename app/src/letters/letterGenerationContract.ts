import { containsToolProtocolMarkup } from '../ai/visibleReplyExtraction';

export const JUNLUO_LETTER_REPLY_PROMPT = `【you 来信后的回信】

I 收到 you 寄来的信，认真读完后，也想写一封信寄给 you。

I 从信里此刻最留在心上的地方写起，再把想对 you 说的话自然写下去。

I 用书信体写，保留称呼、自然分段的正文和落款。

写好后，I 只发送这封回信。`;

const OPEN_AFTER_DAYS = '写给未来的信，I 在「什么时候打开」里填「过多少天」，把「多少」换成 1 到 90 之间的整数。';
const OPEN_ON_TICKET = 'I 想按这张日期票上的时间开信，就在「什么时候打开」里只写「日期票」。';

export const JUNLUO_PROACTIVE_LETTER_PROMPT = `【I 主动写给 you 的信】

I 想给现在的 you 写封信，也可以留一封给未来的 you。想写哪封就填哪封，两封都想写也可以。
I 写信遵循书信体，先写称呼，再写想说的话，最后写落款。

${OPEN_AFTER_DAYS}

I 按下面的顺序填写，每项另起一行。先照抄冒号前的文字和冒号，再在后面写答案。

写给现在的信：
标题：
正文：

写给未来的信：
标题：
什么时候打开：
正文：`;

export function buildProactiveLetterPrompt(hasTicket: boolean) {
  return hasTicket ? JUNLUO_PROACTIVE_LETTER_PROMPT.replace(OPEN_AFTER_DAYS, `${OPEN_AFTER_DAYS}\n${OPEN_ON_TICKET}`)
    : JUNLUO_PROACTIVE_LETTER_PROMPT;
}

export type LetterOpenWhen =
  | { kind: 'date_ticket'; dateId: string }
  | { kind: 'after_days'; days: number };

export type GeneratedLetterBasket = {
  title: string;
  content: string;
};

export type GeneratedFutureLetterBasket = GeneratedLetterBasket & {
  openWhen: LetterOpenWhen;
};

export type ParsedGeneratedLetters = {
  currentLetter: GeneratedLetterBasket | null;
  futureLetter: GeneratedFutureLetterBasket | null;
  rootValid: boolean;
};

export type LetterDateTicketMaterial = {
  dateId: string;
  dateTime: string;
  eventTitle: string;
  eventNote?: string;
};

function stripOneJsonFence(value: string) {
  const trimmed = value.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function readObject(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function readLetter(value: unknown): GeneratedLetterBasket | null {
  const record = readObject(value);
  if (!record) return null;
  const title = typeof record.title === 'string' ? record.title.trim() : '';
  const content = typeof record.content === 'string' ? record.content.trim() : '';
  return title && content ? { title, content } : null;
}

function readOpenWhen(value: unknown, dateIds: ReadonlySet<string>): LetterOpenWhen | null {
  const record = readObject(value);
  if (!record) return null;
  if (record.kind === 'date_ticket') {
    return typeof record.dateId === 'string' && dateIds.has(record.dateId)
      ? { kind: 'date_ticket', dateId: record.dateId }
      : null;
  }
  if (record.kind === 'after_days') {
    return Number.isInteger(record.days) && Number(record.days) >= 1 && Number(record.days) <= 90
      ? { kind: 'after_days', days: Number(record.days) }
      : null;
  }
  return null;
}

function readTextOpenWhen(value: string, dateIds: readonly string[]): LetterOpenWhen | null {
  const text = value.normalize('NFKC').replace(/[。.]$/u, '').trim();
  if (text === '日期票') return dateIds.length === 1 ? { kind: 'date_ticket', dateId: dateIds[0] } : null;
  const match = /^(?:过\s*)?([0-9]+|[一二两三四五六七八九十]+)\s*天(?:后)?$/u.exec(text);
  if (!match) return null;
  const digit = (character: string) => character === '两' ? 2 : '一二三四五六七八九'.indexOf(character) + 1;
  const parts = match[1].split('十');
  const days = /^\d+$/u.test(match[1]) ? Number(match[1])
    : parts.length === 1 && parts[0].length === 1 ? digit(parts[0])
    : parts.length === 2 && parts.every(part => part.length < 2)
      ? (parts[0] ? digit(parts[0]) : 1) * 10 + (parts[1] ? digit(parts[1]) : 0) : 0;
  return days >= 1 && days <= 90 ? { kind: 'after_days', days } : null;
}

function readTextLetterSection(section: string, fallbackTitle: string) {
  const fields = [...section.matchAll(/^[ \t　]*(?:\*\*)?(标题|正文|什么时候打开)(?:\*\*)?[ \t　]*[:：](?:\*\*)?[ \t　]*/gmu)];
  const values = new Map<string, string>();
  for (const [index, field] of fields.entries()) {
    if (values.has(field[1])) return null;
    values.set(field[1], section.slice(field.index + field[0].length, fields[index + 1]?.index).trim());
  }
  const body = values.get('正文');
  if (!body || /^[{\[<]/u.test(body) || /^(?:null|undefined|[.。…]+)$/iu.test(body)
    || containsToolProtocolMarkup(body) || /<\/?(?:think|thinking|state|internal)\b/iu.test(body)) return null;
  const title = values.get('标题');
  return { title: title && !containsToolProtocolMarkup(title) ? title : fallbackTitle,
    content: body, time: values.get('什么时候打开') ?? '' };
}

function parseTextLetters(raw: string, dateIds: readonly string[]): ParsedGeneratedLetters {
  const text = raw.trim().replace(/^<(think|thinking)\s*>[\s\S]*?<\/\1\s*>\s*/iu, '')
    .replace(/^```(?:text|plaintext|markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/iu, '$1')
    .replace(/\r\n?/g, '\n').trim();
  const invalid = { currentLetter: null, futureLetter: null, rootValid: false };
  if (/^[{\[<]/u.test(text)) return invalid;
  const sections = [...text.matchAll(/^[ \t　]*(?:\*\*)?(?:【(写给现在的信|写给未来的信)】[ \t　]*[:：]?|(写给现在的信|写给未来的信)(?:\*\*)?[ \t　]*[:：])(?:\*\*)?[ \t　]*/gmu)];
  if (!sections.length) return invalid;
  const readSection = (kind: string, title: string) => {
    const matches = sections.filter(match => (match[1] ?? match[2]) === kind);
    if (matches.length !== 1) return null;
    const section = matches[0];
    return readTextLetterSection(text.slice(section.index + section[0].length, sections[sections.indexOf(section) + 1]?.index), title);
  };
  const current = readSection('写给现在的信', '来信');
  const future = readSection('写给未来的信', '未来信');
  const openWhen = future ? readTextOpenWhen(future.time, dateIds) : null;
  return {
    currentLetter: current ? { title: current.title, content: current.content } : null,
    futureLetter: future && openWhen ? { title: future.title, content: future.content, openWhen } : null,
    rootValid: true,
  };
}

export function parseGeneratedLetters(
  content: string,
  allowedDateIds: readonly string[],
  allowText = true,
): ParsedGeneratedLetters {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripOneJsonFence(content)) as unknown;
  } catch {
    return allowText ? parseTextLetters(content, allowedDateIds) : { currentLetter: null, futureLetter: null, rootValid: false };
  }
  const root = readObject(parsed);
  if (!root) return { currentLetter: null, futureLetter: null, rootValid: false };
  const dateIds = new Set(allowedDateIds);
  const currentLetter = root.currentLetter === null ? null : readLetter(root.currentLetter);
  const futureBase = root.futureLetter === null ? null : readLetter(root.futureLetter);
  const futureRecord = readObject(root.futureLetter);
  const openWhen = futureRecord ? readOpenWhen(futureRecord.openWhen, dateIds) : null;
  return {
    currentLetter,
    futureLetter: futureBase && openWhen ? { ...futureBase, openWhen } : null,
    rootValid: true,
  };
}

export function buildLetterDateTicketMaterial(ticket: LetterDateTicketMaterial) {
  return `【这次可以系住未来信的日期票】

dateId：${ticket.dateId}
时间：${ticket.dateTime}
事情：${ticket.eventTitle}${ticket.eventNote?.trim() ? `
备注：${ticket.eventNote.trim()}` : ''}`;
}

export function buildFreshLetterMaterials(currentDate: string, materials: readonly string[]) {
  return `日期：${currentDate}

【I 最近新留下的片段】

${materials.slice(0, 3).join('\n\n')}`;
}

export function buildAnnualLetterMaterials(materials: readonly string[]) {
  return `【再回想起更多的片段】

${materials.slice(0, 16).join('\n\n')}`;
}

export function resolveLetterOpenAt(openWhen: LetterOpenWhen, now: number, tickets: readonly { dateId: string; at: number }[]) {
  if (openWhen.kind === 'after_days') return now + openWhen.days * 24 * 60 * 60 * 1000;
  return tickets.find((ticket) => ticket.dateId === openWhen.dateId)?.at ?? null;
}

export function resolveLetterDateTicketWindow(now: number) {
  const localNow = new Date(now);
  const startAt = new Date(
    localNow.getFullYear(),
    localNow.getMonth(),
    localNow.getDate(),
  ).getTime();
  const endAt = new Date(
    localNow.getFullYear(),
    localNow.getMonth(),
    localNow.getDate() + 2,
  ).getTime() - 1;
  return { endAt, startAt };
}

export function resolveRelationshipDateCurrentLetterSealAt(
  now: number,
  ticket: { scheduledAt: number; source: 'relationship-date' | 'schedule' } | null,
) {
  return ticket?.source === 'relationship-date' && ticket.scheduledAt > now
    ? ticket.scheduledAt
    : null;
}

export function makeLetterGenerationKey(input: {
  dateKey: string;
  dateTicketId?: string;
  sourceIds: readonly string[];
}) {
  const source = [
    input.dateTicketId ?? 'ordinary',
    [...new Set(input.sourceIds)].sort().join(','),
  ].join(':');
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `letter-v2:${input.dateKey}:${(hash >>> 0).toString(36)}`;
}

export function selectAnnualLetterMaterials<T extends {
  id: string;
  occurredAt: number;
  importance: number;
  anchored: boolean;
  text: string;
}>(items: readonly T[], from: number, to: number) {
  const eligible = items
    .filter((item) => item.occurredAt >= from && item.occurredAt <= to)
    .sort((left, right) => right.importance - left.importance || right.occurredAt - left.occurredAt);
  const monthly: T[] = [];
  const monthKeys = new Set<string>();
  for (const item of eligible) {
    const date = new Date(item.occurredAt);
    const monthKey = `${date.getFullYear()}-${date.getMonth() + 1}`;
    if (monthKeys.has(monthKey)) continue;
    monthKeys.add(monthKey);
    monthly.push(item);
    if (monthly.length >= 12) break;
  }
  const selectedIds = new Set(monthly.map((item) => item.id));
  const anchors = eligible
    .filter((item) => item.anchored && !selectedIds.has(item.id))
    .sort((left, right) => right.importance - left.importance || right.occurredAt - left.occurredAt)
    .slice(0, 4);
  return [...monthly, ...anchors].map((item) => item.text);
}

export function resolveLetterMaterialOccurredAt(input: {
  createdAt: number;
  eventAt?: number;
  sourceStartAt?: number;
}) {
  return input.eventAt ?? input.sourceStartAt ?? input.createdAt;
}

export function selectFreshLetterMaterials<T extends {
  id: string;
  occurredAt: number;
  importance: number;
}>(items: readonly T[], settledIds: ReadonlySet<string>, limit = 3) {
  return items
    .filter((item) => !settledIds.has(item.id))
    .sort((left, right) => (
      right.occurredAt - left.occurredAt
      || right.importance - left.importance
      || left.id.localeCompare(right.id)
    ))
    .slice(0, Math.max(0, limit));
}

export function canStartProactiveLetter(input: {
  alreadyRequestedToday: boolean;
  hasDateTicket: boolean;
  hasFreshMaterial: boolean;
  hasRelatedDesire: boolean;
  lastSavedAt?: number;
  now: number;
}) {
  if (input.alreadyRequestedToday) return false;
  if (input.hasDateTicket) return true;
  if (!input.hasFreshMaterial || !input.hasRelatedDesire) return false;
  return input.lastSavedAt === undefined || input.now - input.lastSavedAt >= 120 * 60 * 60 * 1000;
}
