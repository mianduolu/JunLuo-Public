import type { ReviewRef, ReviewEventContext } from './shiyingReviewPlan';
import { parseShiyingModelJson } from './shiyingModelJson';
import { readTextAnswerFields, unwrapAnswerToken, unwrapChoiceAnswerToken } from '../ai/textAnswerFields';
import { readShiyingSourceTokens, readShiyingStructuredColumns, unwrapShiyingAnswerText, unwrapShiyingSourceToken } from './shiyingAnswerText';

export type ShiyingReviewModelNode = { ref: string | null; body: string; sources: string[] };
export type ShiyingReviewModelEvent = { ref: string | null; title: string; overview: string; nodes: ShiyingReviewModelNode[] };
export type ShiyingReviewModelTopic = { title: string; sources: string[] };
export type ShiyingReviewModelResult = {
  review?: { title: string; factSummary: string; baiyunNote: string; sources: string[] };
  notes?: Array<{ text: string; sources: string[] }>;
  events: ShiyingReviewModelEvent[]; topics: ShiyingReviewModelTopic[];
};
const fail = (code: string): never => { throw new Error(`shiying_review_output_${code}`); };
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('object');
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== keys.length || keys.some(key => !Object.prototype.hasOwnProperty.call(row, key))) fail('fields');
  return row;
}
function text(value: unknown, limit = 8000) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) return fail('text');
  return value.trim();
}
function title(value: unknown) { const result = text(value, 200); if (/[\r\n]/u.test(result)) fail('title'); return result; }
function list(value: unknown): unknown[] { if (!Array.isArray(value)) return fail('array'); return value; }
export function readShiyingReviewSourceLabels(value: string) {
  return readShiyingSourceTokens(value.normalize('NFKC'))
    .map(normalizeShiyingSourceLabel).filter(Boolean);
}
/** Only ephemeral paper labels are case-insensitive; stored opaque IDs are not rewritten. */
export function normalizeShiyingSourceLabel(value: string) {
  const raw = unwrapShiyingSourceToken(value).trim();
  const normalized = unwrapChoiceAnswerToken(raw.replace(/（[^（）]*）|\([^()]*\)/gu, '')).normalize('NFKC').replace(/^#\s*/u, '').toUpperCase();
  return /^[RLPENWM][0-9]{1,6}(?:-[0-9]{1,6}){0,3}$/u.test(normalized) ? normalized : raw;
}

export function readShiyingReviewNotes(raw: string, resolve: (labels: string[]) => string[]) {
  const columns = ['笔记', '出处'] as const;
  const structured = readShiyingStructuredColumns(raw, columns, 'notes');
  const fields = structured ?? readTextAnswerFields(raw, columns, { numberedFields: columns }).fields;
  const notes: NonNullable<ShiyingReviewModelResult['notes']> = [];
  let body = '';
  let labels: string[] = [];
  const saveNote = () => {
    if (body && labels.length) {
      const sources = resolve(labels);
      if (sources.length) notes.push({ text: body, sources });
    }
  };
  for (const field of fields) {
    if (field.name === '笔记') {
      saveNote();
      body = field.value;
      labels = [];
    } else {
      labels.push(...readShiyingReviewSourceLabels(field.value));
    }
  }
  saveNote();
  return fields.length || structured !== undefined ? notes : null;
}

type ArticleField = '标题' | '正文' | '心里话' | '出处';
const articleFields: ArticleField[] = ['标题', '正文', '心里话', '出处'];
const attachmentFields = ['事情编号', '事情', '这次的经过', '现在怎么样了', '话题'] as const;
type ReviewFields = Partial<Record<ArticleField | (typeof attachmentFields)[number], string>>;
export function readShiyingReviewArticle(raw: string, input: {
  maximum: number;
  resolve: (labels: string[]) => string[];
  events?: ReviewEventContext[]; resolveAttachment?: (labels: string[], field: 'event-node' | 'topics') => string[];
}) {
  const source = raw.replace(/^[ \t]*【(?:拾荧[周月年]回顾|事件脉络|话题)】[ \t]*\r?$/gmu, '');
  const { fields, leading } = readTextAnswerFields(source, input.events ? [...articleFields, ...attachmentFields] : articleFields,
    { numberedFields: articleFields });
  if (!fields.length) return null;
  const article: ReviewFields = {};
  const groups: ReviewFields[] = [];
  const optionalConflicts = new Set<string>();
  let group = article;
  for (const field of fields) {
    if (field.name === '事情编号' || field.name === '话题' || field.name === '事情' && (group.事情 !== undefined || group.出处 !== undefined)
      || group === article && (field.name === '事情' || field.name === '这次的经过' || field.name === '现在怎么样了')) {
      group = {};
      groups.push(group);
    }
    if (group === article && optionalConflicts.has(field.name)) continue;
    if (group === article && field.name !== '出处' && group[field.name]?.trim() && field.value.trim()
      && group[field.name]!.trim() !== field.value.trim()) {
      if (field.name === '正文') fail('conflicting_fields');
      optionalConflicts.add(field.name); group[field.name] = '';
      continue;
    }
    if (field.value || group[field.name] === undefined) {
      group[field.name] = field.name === '出处' && group.出处 ? `${group.出处}\n${field.value}` : field.value;
    }
  }
  const factSummary = text(article.正文 || leading, input.maximum);
  const sources = input.resolve(readShiyingReviewSourceLabels(article.出处 ?? ''));
  if (!sources.length) return fail('sources');
  const fullTitle = article.标题?.trim() ?? '';
  const baiyunNote = article.心里话 ?? '';
  const review = { title: fullTitle, factSummary, baiyunNote, sources };
  const eventResults: ShiyingReviewModelEvent[] = [];
  const topics: ShiyingReviewModelTopic[] = [];
  for (const item of groups) {
    const labels = readShiyingReviewSourceLabels(item.出处 ?? '');
    if (!labels.length) continue;
    if (item.话题 !== undefined) {
      const name = item.话题;
      if (!name || name.length > 200 || /[\r\n]/u.test(name)) continue;
      const refs = input.resolveAttachment?.(labels, 'topics') ?? [];
      if (refs.length) topics.push({ title: name, sources: refs });
      continue;
    }
    const eventRef = normalizeShiyingSourceLabel(unwrapAnswerToken(item.事情编号 ?? ''));
    const prior = input.events?.find(event => event.ref === eventRef);
    if (eventRef && !prior) continue;
    const name = prior?.title ?? item.事情;
    const overview = item.现在怎么样了 || prior?.overview || item.这次的经过;
    const body = item.这次的经过;
    if (!name || name.length > 200 || /[\r\n]/u.test(name) || !overview || overview.length > 8000 || !body || body.length > 8000) continue;
    const refs = input.resolveAttachment?.(labels, 'event-node') ?? [];
    if (!refs.length) continue;
    const node = { ref: null, body, sources: refs };
    const existing = prior && eventResults.find(event => event.ref === prior.ref);
    if (existing) { existing.nodes.push(node); existing.overview = overview; }
    else eventResults.push({ ref: prior?.ref ?? null, title: name, overview, nodes: [node] });
  }
  return { review, events: eventResults, topics };
}

export function parseShiyingReviewModelResult(raw: string, input: {
  reading: boolean; refs: ReviewRef[]; visible: string[]; events: ReviewEventContext[]; summaryTextLimit?: number;
}): ShiyingReviewModelResult {
  const available = input.refs.filter(ref => input.visible.includes(ref.ref));
  const resolve = (value: unknown, relaxed = false) => {
    const labels = list(value); if (!labels.length || labels.some(ref => typeof ref !== 'string')) return fail('sources');
    const resolved: string[] = [];
    for (const label of labels) {
      const exact = available.find(ref => ref.ref === label);
      const expanded = exact ? [exact] : available.filter(ref => ref.parent === label);
      if (!expanded.length && !relaxed) fail('unknown_source');
      expanded.forEach(ref => { if (!resolved.includes(ref.ref)) resolved.push(ref.ref); });
    }
    return resolved;
  };
  const answer = unwrapShiyingAnswerText(raw);
  if (!answer || /<(?:tool_calls?|analysis|think|thinking)\b/iu.test(answer)) return fail('text');
  const resolveText = (labels: string[]) => labels.length ? resolve(labels, true) : [];
  if (input.reading) {
    const notes = readShiyingReviewNotes(answer, resolveText);
    if (notes) {
      if (!notes.length) return fail('empty_notes');
      return { notes: notes.map(note => ({ ...note, text: text(note.text) })), events: [], topics: [] };
    }
  } else {
    const maximum = input.summaryTextLimit ?? 8000;
    const result = readShiyingReviewArticle(answer, { maximum, events: input.events, resolve: resolveText, resolveAttachment: resolveText });
    if (result) {
      const { review } = result;
      review.title = review.title.length <= 200 && !/[\r\n]/u.test(review.title) && review.title ? review.title : '拾荧周回顾';
      if (!input.summaryTextLimit && `# ${review.title}\n\n${review.factSummary}`.length > 8000) fail('summary_length');
      if (review.baiyunNote.length > maximum) review.baiyunNote = '';
      if (!input.summaryTextLimit && !review.baiyunNote) fail('text');
      return result;
    }
  }
  let value: unknown; try { value = parseShiyingModelJson(answer); } catch { return fail('json'); }
  const root = object(value, [input.reading ? 'notes' : 'review', 'events', 'topics']);
  const eventsSeen = new Set<string>(), nodesSeen = new Set<string>();
  const events = list(root.events).map(value => {
    const row = object(value, ['ref', 'title', 'overview', 'nodes']);
    const prior = input.events.find(event => event.ref === row.ref);
    if (row.ref !== null && (!prior || eventsSeen.has(prior.ref))) fail('event_ref');
    if (prior) eventsSeen.add(prior.ref);
    const nodes = list(row.nodes).map(value => {
      const node = object(value, ['ref', 'body', 'sources']);
      if (node.ref !== null && (typeof node.ref !== 'string' || nodesSeen.has(node.ref) || !prior?.nodes.some(item => item.ref === node.ref))) fail('node_ref');
      if (typeof node.ref === 'string') nodesSeen.add(node.ref);
      return { ref: node.ref as string | null, body: text(node.body), sources: resolve(node.sources) };
    });
    if (!nodes.length) fail('event_without_source');
    return { ref: row.ref as string | null, title: title(row.title), overview: text(row.overview), nodes };
  });
  const topics = list(root.topics).map(value => { const row = object(value, ['title', 'sources']); return { title: title(row.title), sources: resolve(row.sources) }; });
  if (input.reading && !list(root.notes).length) fail('empty_notes');
  if (input.reading) return { notes: list(root.notes).map(value => {
    const row = object(value, ['text', 'sources']); return { text: text(row.text), sources: resolve(row.sources) };
  }), events, topics };
  const review = object(root.review, ['title', 'factSummary', 'baiyunNote', 'sources']);
  const maximum = input.summaryTextLimit ?? 8000;
  const result = { title: title(review.title), factSummary: text(review.factSummary, maximum), baiyunNote: text(review.baiyunNote, maximum), sources: resolve(review.sources) };
  if (!input.summaryTextLimit && `# ${result.title}\n\n${result.factSummary}`.length > 8000) fail('summary_length');
  return { review: result, events, topics };
}
