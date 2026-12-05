// Only unwrap a complete, recognizable reply envelope, never arbitrary parentheses or code.
function readParenthesizedReply(content: string) {
  const raw = content.trim();
  const closing = raw.startsWith('(') ? ')' : raw.startsWith('（') ? '）' : undefined;
  if (!closing || !raw.endsWith(closing)) return undefined;
  const payload = raw.slice(1, -1).trim();
  if (!payload.startsWith('{')) return undefined;
  try {
    const value: unknown = JSON.parse(payload);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const messages = (value as { messages?: unknown }).messages;
    if (!Array.isArray(messages) || !messages.length
      || !messages.every((message): message is string => typeof message === 'string')) return undefined;
    return { payload, messages };
  } catch { return undefined; }
}

export function unwrapParenthesizedReplyEnvelope(content: string) {
  return readParenthesizedReply(content)?.payload ?? content;
}

export function stripEchoedHistoryLabels(content: string, preserveEmpty = true) {
  if (!content.includes('消息序号')) return content;
  const lines = content.split('\n');
  const label = /^ {0,3}消息序号[ \t]+\d+[ \t]*[｜|][ \t]*发送时间[ \t]+\d{4}-\d{2}-\d{2}[ \t]+\d{2}:\d{2}[ \t]*\r?$/u;
  let fence: string | undefined;
  const labels: number[] = [];
  lines.forEach((line, index) => {
    const delimiter = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1];
    if (delimiter) {
      if (!fence) fence = delimiter;
      else if (delimiter[0] === fence[0] && delimiter.length >= fence.length) fence = undefined;
      return;
    }
    if (!fence && label.test(line)) labels.push(index);
  });
  // One label leads the reply or its explicitly named, otherwise empty body heading.
  // An explanation before one quoted label remains prose; code fences remain literal.
  const bodyHeading = /^(?:\*\*)?(?:消息正文(?:\*\*)?[：:]|【消息正文】(?:\*\*)?[：:]?)(?:\*\*)?$/u;
  if (!labels.length || (labels.length === 1 && lines.slice(0, labels[0])
    .some(line => line.trim() && !bodyHeading.test(line.trim())))) return content;
  const indexes = new Set(labels);
  const body = lines.filter((_, index) => !indexes.has(index)).join('\n').trim();
  return body || (preserveEmpty ? content : '');
}

/** A recognized transport label supplies no reply body on its own. */
export function isReplyOnlyHistoryLabels(content: string) {
  return content.trim().length > 0 && stripEchoedHistoryLabels(content, false) === '';
}

// A complete sent-I record echoed as one bubble; its model time is never adopted.
function unwrapSentIRecord(content: string) {
  const raw = content.trim();
  if (!raw.startsWith('{') || !raw.endsWith('}')) return content;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return content;
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length !== 4 || keys.some(key => !['role', 'time', 'content', 'status'].includes(key))
      || record.role !== 'I' || record.status !== '已发送'
      || typeof record.time !== 'string' || typeof record.content !== 'string' || !record.content.trim()
      || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} [+-]\d{2}:\d{2}$/u.test(record.time)) return content;
    // Four literal fields also reject duplicate keys discarded by JSON.parse.
    const field = '"(?:role|time|content|status)"\\s*:\\s*"(?:[^"\\\\]|\\\\.)*"';
    if (!new RegExp('^\\s*\\{\\s*' + field + '\\s*,\\s*' + field + '\\s*,\\s*'
      + field + '\\s*,\\s*' + field + '\\s*\\}\\s*$').test(raw)) return content;
    return record.content;
  } catch { return content; }
}

/** Formatting only: no rewriting, fallback sentences, tool execution or storage changes. */
export function cleanReplyTransportFormatting(content: string) {
  const wrapped = readParenthesizedReply(content);
  return stripEchoedHistoryLabels(unwrapSentIRecord(wrapped ? wrapped.messages.join('\n\n') : content));
}
