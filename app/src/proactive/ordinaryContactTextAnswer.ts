import { extractSafeDirectPlainText } from '../ai/visibleReplyExtraction';

const BODY_LABEL = /^(?:\*\*)?(?:【(?:消息正文|正文)】[ \t　]*[:：]?|(?:消息正文|正文)[ \t　]*[:：])(?:\*\*)?[ \t　]*/u;
const OTHER_ANSWER_FIELDS = /^[ \t　]*(?:\*\*)?(?:【(?:消息正文|正文|材料分享|梦的分享|心声|工具调用)】|(?:消息正文|正文|材料分享|梦的分享|心声|工具调用)[ \t　]*[:：])/mu;

/** Read ordinary contact speech. Legacy envelopes and special contact decisions have separate readers. */
export function readOrdinaryContactTextAnswer(raw: string): string[] {
  const text = raw.trim().replace(/^<(think|thinking)\s*>[\s\S]*?<\/\1\s*>\s*/iu, '');
  const unfenced = /^```(?:text|plaintext|markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/iu.exec(text)?.[1] ?? text;
  const body = unfenced.trim().replace(BODY_LABEL, '').trim();
  if (!body || /^[<{\[]/u.test(body) || /<\/?think(?:ing)?(?:\s|>)/iu.test(body)
    || OTHER_ANSWER_FIELDS.test(body) || /^(?:消息正文|正文|null|undefined|true|false)$/iu.test(body)) return [];
  const result = extractSafeDirectPlainText({ raw: body, forbiddenStandaloneTokens: ['message', 'messages', 'content'] });
  return result.status === 'visible' ? result.messages.flatMap(message => message.split(/\n\s*\n/u))
    .map(message => message.trim()).filter(Boolean) : [];
}
