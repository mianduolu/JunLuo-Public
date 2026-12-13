import { normalizeTextAnswerFieldName, readTextAnswerFields, unwrapAnswerToken, unwrapTextAnswer } from '../ai/textAnswerFields';

const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Paragraphs remain in their original order; a malformed paragraph is not silently dropped. */
export function readShiyingBodyText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (!Array.isArray(value) || !value.length) return undefined;
  const paragraphs = value.map(part => typeof part === 'string' ? part
    : plain(part) && part.type === 'text' && typeof part.text === 'string' ? part.text : undefined);
  return paragraphs.every((part): part is string => part !== undefined)
    ? paragraphs.join('\n\n').trim() || undefined : undefined;
}

/** Decode presentation only. Conflicting bodies never fall back to one of their alternatives. */
export function unwrapShiyingAnswerText(raw: string): string {
  let text = unwrapTextAnswer(raw);
  for (let depth = 0; depth < 4; depth += 1) {
    let value: unknown;
    try { value = JSON.parse(text); } catch { return text; }
    if (!plain(value)) return text;
    const keys = Object.keys(value);
    const wrappers = keys.filter(key => ['content', 'reply', '回复', 'messages'].includes(key));
    if (!wrappers.length) return text;
    // These are article columns, not a wrapper: keep the sources beside their body.
    if (keys.some(key => ['sources', '出处', '出处：'].includes(key))) return text;
    if (wrappers.length !== 1 || keys.some(key => ['review', 'notes', 'entries', 'imageNotes', '正文', '笔记'].includes(key))
      || ['inner', 'reasoning', 'analysis', 'tool'].includes(String(value.channel ?? ''))
      || value.tool_calls !== undefined) return '';
    const key = wrappers[0];
    if (key === 'messages') {
      if (!Array.isArray(value.messages) || value.messages.length !== 1) return '';
      const message: unknown = value.messages[0];
      if (!plain(message) || message.role !== undefined && message.role !== 'I'
        || ['inner', 'reasoning', 'analysis', 'tool'].includes(String(message.channel ?? ''))
        || message.tool_calls !== undefined) return '';
      const body = readShiyingBodyText(message.content);
      if (body === undefined) return '';
      text = unwrapTextAnswer(body);
    } else {
      const body = readShiyingBodyText(value[key]);
      if (body === undefined) return '';
      text = unwrapTextAnswer(body);
    }
  }
  return '';
}

/** Keep opaque IDs intact; only remove their display delimiters. */
export function unwrapShiyingSourceToken(value: string): string {
  let text = value.trim();
  for (let i = 0; i < 4; i += 1) {
    const unquoted = unwrapAnswerToken(text);
    const match = /^(?:\[([\s\S]*)\]|`([^`]+)`|【([^】]+)】)$/u.exec(unquoted);
    const next = (match ? match[1] ?? match[2] ?? match[3] : unquoted).trim();
    if (next === text) break;
    text = next;
  }
  return text;
}

export function readShiyingSourceTokens(value: string) {
  const source = unwrapShiyingSourceToken(value).replace(/（[^（）]*）|\([^()]*\)/gu, '');
  return (source.match(/「[^」]*」|『[^』]*』|“[^”]*”|"[^"]*"|`[^`]*`|[^\s,，、;；.．。]+/gu) ?? [])
    .map(unwrapShiyingSourceToken).filter(Boolean);
}

/** Explicit Chinese rows/parallel columns; never drop cells to make their lengths agree. */
export function readShiyingStructuredColumns<K extends string>(text: string, columns: readonly K[], collection: string) {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return undefined; }
  const known = (key: string) => columns.some(name => name === normalizeTextAnswerFieldName(key));
  if (plain(value) && Array.isArray(value[collection]) && Object.keys(value).some(known)) return [];
  const rows = Array.isArray(value) ? value : plain(value) && Array.isArray(value[collection]) ? value[collection] : [value];
  if (!Array.isArray(rows) || !rows.length) return undefined;
  const fields: { name: K; value: string }[] = [];
  for (const row of rows) {
    if (!plain(row)) return undefined;
    if (Object.entries(row).some(([key, cell]) => known(key) && Array.isArray(cell)
      && cell.some(item => typeof item !== 'string' && typeof item !== 'number'))) return [];
    const named = readTextAnswerFields(JSON.stringify(row), columns).fields;
    if (named.length !== columns.length || new Set(named.map(field => field.name)).size !== columns.length) return undefined;
    const ordered = columns.map(name => named.find(field => field.name === name)!);
    const lines = ordered.map(field => field.value.replace(/\r\n?/gu, '\n').split('\n'));
    if (lines[1].length === 1) fields.push(...ordered);
    else {
      if (lines.some(column => column.length !== lines[1].length || column.some(line => !line.trim()))) return [];
      lines[1].forEach((_, index) => {
        // Remove a row's list marker only when every column explicitly agrees.
        // The source number after that marker remains the actual message number.
        const numbered = lines.map(column => column[index].match(/^\s*([1-9]\d*)[.．、)）]\s*(.+)$/u));
        const sameRow = numbered.every(match => match && Number(match[1]) === index + 1);
        columns.forEach((name, column) => fields.push({ name,
          value: sameRow ? numbered[column]![2] : lines[column][index] }));
      });
    }
  }
  return fields;
}
