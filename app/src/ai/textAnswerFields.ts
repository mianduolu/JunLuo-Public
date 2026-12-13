const escapePattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stripFence = (text: string) => (/^```(?:json|text|plaintext|markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/iu.exec(text)?.[1] ?? text).trim();

export function unwrapTextAnswer(text: string) {
  const unfenced = stripFence(text.trim());
  const reasoning = /^<(think|thinking)\s*>/iu.exec(unfenced);
  if (!reasoning) return unfenced;
  const end = new RegExp(`</${reasoning[1]}\\s*>`, 'iu').exec(unfenced);
  return end ? stripFence(unfenced.slice(end.index + end[0].length).trim()) : '';
}

export function normalizeTextAnswerFieldName(name: string) {
  return name.trim().replace(/[:：]$/u, '').trimEnd();
}

export function unwrapAnswerToken(text: string) {
  return text.trim().replace(/^(?:「([\s\S]*)」|『([\s\S]*)』|“([\s\S]*)”|"([\s\S]*)"|‘([\s\S]*)’|'([\s\S]*)')$/u,
    (_whole, first, second, third, fourth, fifth, sixth) => first ?? second ?? third ?? fourth ?? fifth ?? sixth).trim();
}

export function unwrapChoiceAnswerToken(text: string) {
  return unwrapAnswerToken(text.trim().replace(/[。．.]+$/u, '')).replace(/[。．.]+$/u, '').trim();
}

/** Explicit selections before an explanation; never search arbitrary prose for an answer. */
export function readAnswerSelections(value: string, choices: readonly string[]) {
  const token = unwrapAnswerToken(unwrapChoiceAnswerToken(value).replace(/[!！?？]+$/u, '')).normalize('NFKC').replace(/\*\*/gu, '')
    .replace(/「([^」]+)」|『([^』]+)』|“([^”]+)”|"([^"]+)"|‘([^’]+)’|'([^']+)'/gu, (whole, a, b, c, d, e, f) => {
      const option = (a ?? b ?? c ?? d ?? e ?? f).trim(); return choices.includes(option) ? option : whole;
    });
  const selection = token.split(/[（(]|因为|由于|原因[是：:]|理由[是：:]|缘由[是：:]/u, 1)[0].trim();
  const options = [...new Set(choices)].sort((a, b) => b.length - a.length);
  const starting = (text: string) => options.find(option => text.startsWith(option)
    && (/^(?:$|[^\p{L}\p{N}_])/u.test(text.slice(option.length))
      || options.some(next => text.slice(option.length).startsWith(next))));
  const first = starting(selection);
  if (!first) return [];
  const result = [first];
  let rest = selection.slice(first.length);
  while (rest) {
    rest = rest.replace(/^[\s、，,；;:：。.!！?？/／|｜]+/u, '');
    if (!rest) break;
    const next = starting(rest);
    if (!next) return options.some(option => rest.includes(option)) ? [] : result;
    result.push(next); rest = rest.slice(next.length);
  }
  return result;
}

export function readAnswerChoice(value: string, aliases: Readonly<Record<string, string>>) {
  const choices = { ...Object.fromEntries(Object.values(aliases).map(value => [value, value])), ...aliases };
  const selected = new Set(readAnswerSelections(value, Object.keys(choices)).map(key => choices[key]));
  return selected.size === 1 ? [...selected][0] : undefined;
}

export function readAnswerInteger(value: string) {
  const token = unwrapChoiceAnswerToken(value).normalize('NFKC').trim().replace(/两/gu, '二').replace(/〇/gu, '零');
  if (/^\d+$/u.test(token)) {
    const number = Number(token); return Number.isSafeInteger(number) ? number : undefined;
  }
  const digits = '零一二三四五六七八九';
  if (/^[零一二三四五六七八九]+$/u.test(token)) return Number([...token].map(char => digits.indexOf(char)).join(''));
  const match = /^(?:([一二三四五六七八九])千零?)?(?:([一二三四五六七八九])百零?)?(?:([一二三四五六七八九]?)十)?([一二三四五六七八九]?)$/u.exec(token);
  if (!match || !token) return undefined;
  if (match[4] && !token.includes('十') && !token.includes('零') && /[百千]/u.test(token)) return undefined;
  return (match[1] ? digits.indexOf(match[1]) * 1000 : 0) + (match[2] ? digits.indexOf(match[2]) * 100 : 0)
    + (token.includes('十') ? (match[3] ? digits.indexOf(match[3]) : 1) * 10 : 0) + (match[4] ? digits.indexOf(match[4]) : 0);
}

export function readAnswerIndex(value: string) {
  return readAnswerInteger(unwrapChoiceAnswerToken(value).normalize('NFKC').replace(/^第\s*/u, '').replace(/\s*[项条号]$/u, ''));
}

function readAnswerListItem(line: string) {
  const indent = /^[ \t　]*/u.exec(line)![0].replace(/\t/g, '    ').replace(/　/g, '  ').length;
  const itemText = unwrapAnswerToken(line).replace(/^(?:#{1,6}|[-*+•])[ \t　]+/u, '');
  const match = /^[ \t　]*(?:\*\*)?(?:[（(\[【]([0-9０-９一二三四五六七八九十百IVXivxⅠ-Ⅻ]+)[）)\]】]|([0-9０-９一二三四五六七八九十百IVXivxⅠ-Ⅻ]+)[.．、:：)）]|([①-⑳]))(?:\*\*)?[ \t　]*(.*)$/u.exec(itemText);
  if (!match) return undefined;
  const token = (match[1] ?? match[2] ?? match[3]).normalize('NFKC');
  const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const digits = '零一二三四五六七八九';
  const tens = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/u.exec(token);
  const number = /^\d+$/u.test(token) ? Number(token) : roman.includes(token.toUpperCase())
    ? roman.indexOf(token.toUpperCase()) + 1 : tens
      ? (tens[1] ? digits.indexOf(tens[1]) : 1) * 10 + (tens[2] ? digits.indexOf(tens[2]) : 0)
      : token.length === 1 ? digits.indexOf(token) : 0;
  return number > 0 && Number.isSafeInteger(number) ? { number, value: match[4], indent } : undefined;
}

export function readTextAnswerFields<K extends string>(text: string, names: readonly K[], options: {
  /** Only supply a known answer order, never a union of alternative action fields. */
  numberedFields?: readonly K[];
} = {}) {
  const label = new RegExp(`^[ \\t　]*(?:(?:[-*]|#{1,6})[ \\t　]+)?(?:\\*\\*)?(?:[「『“\"‘'][ \\t　]*)?(${names.map(escapePattern).join('|')})(?:[ \\t　]*[」』”\"’'])?(?:\\*\\*)?(?:[ \\t　]*[:：]|[ \\t　]+|$)(?:\\*\\*)?[ \\t　]*(.*)$`, 'u');
  const fields: { name: K; value: string }[] = [];
  let leading = '';
  const answer = unwrapTextAnswer(text);
  // Chinese column names may still arrive in a JSON wrapper; read only known columns.
  if (answer.startsWith('{')) {
    try {
      const value: unknown = JSON.parse(answer);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const [key, content] of Object.entries(value)) {
          const name = normalizeTextAnswerFieldName(key);
          if (names.includes(name as K) && (content === null || ['string', 'number', 'boolean'].includes(typeof content)
            || Array.isArray(content))) {
            fields.push({ name: name as K, value: content === null ? '' : Array.isArray(content)
              ? content.filter(item => item === null || ['string', 'number', 'boolean'].includes(typeof item)).map(item => item ?? '').join('\n') : String(content) });
          }
        }
        if (fields.length) return { leading, fields };
      }
    } catch { /* Continue with ordinary text; legacy JSON callers retain their own recovery. */ }
  }
  let fence = '';
  const lines = answer.replace(/\r\n?/g, '\n').split('\n').map(line => {
    const marker = /^[ \t]*(`{3,}|~{3,})/u.exec(line)?.[1];
    const literal = !!fence || !!marker;
    if (marker) fence = fence ? (marker[0] === fence[0] && marker.length >= fence.length ? '' : fence) : marker;
    return { line, literal };
  });
  const readLabel = (line: string) => label.exec(line.replace(
    /^([ \t　]*(?:(?:[-*]|#{1,6})[ \t　]+)?(?:\*\*)?)【([^】]+)】(\*\*)?[ \t　]*[:：]?/u,
    (original, prefix: string, label: string, bold?: string) => {
      const name = label.trim();
      return names.includes(name as K) ? prefix + '「' + name + '」' + (bold ?? '') + '：' : original;
    },
  ));
  const named = (line: string) => readLabel(line) ?? readLabel(readAnswerListItem(line)?.value ?? '');
  const first = lines.find(({ line, literal }) => !literal && line.trim() && (readAnswerListItem(line)
    || !/^[ \t]*(?:【[^】]+】|#{1,6}[ \t]+.+)[ \t]*$/u.test(line)));
  // Explicit column names take priority, so a list inside a named body stays prose.
  const firstItem = readAnswerListItem(first?.line ?? '');
  const numbered = firstItem && options.numberedFields?.[firstItem.number - 1]
    && !lines.some(({ line, literal }) => !literal && named(line)?.[1] === options.numberedFields![0]);
  // Split explicit inline columns only at separators outside quoted prose/code.
  const inlineNames = names.map(escapePattern).join('|');
  const inlineName = `(?:${inlineNames}|「[ \\t　]*(?:${inlineNames})[ \\t　]*」|『[ \\t　]*(?:${inlineNames})[ \\t　]*』|“[ \\t　]*(?:${inlineNames})[ \\t　]*”|"[ \\t　]*(?:${inlineNames})[ \\t　]*"|‘[ \\t　]*(?:${inlineNames})[ \\t　]*’|'[ \\t　]*(?:${inlineNames})[ \\t　]*')`;
  const inlineLabel = new RegExp(`^[ \\t　]*(?:\\*\\*)?${inlineName}(?:\\*\\*)?[ \\t　]*[:：]`, 'u');
  const splitInline = (line: string) => {
    const parts: string[] = [];
    const initial = named(line);
    const contentStart = initial ? line.length - initial[2].length : 0;
    const quotes: Record<string, string> = { '【': '】', '「': '」', '『': '』', '“': '”', '"': '"', '‘': '’', "'": "'", '`': '`' };
    let close = '', start = 0;
    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];
      const apostrophe = (char === "'" || char === '’')
        && /[\p{L}\p{N}]/u.test(line[index - 1] ?? '') && /[\p{L}\p{N}]/u.test(line[index + 1] ?? '');
      if (close) {
        if (char === close && !apostrophe && line[index - 1] !== '\\') close = '';
      } else if (quotes[char] && !apostrophe) close = quotes[char];
      else if (index >= contentStart && /[;；，,、。 \t　]/u.test(char)) {
        const tail = line.slice(index + 1);
        if (inlineLabel.test(tail) || /^[ \t　]*(?:\*\*)?【[^】]+】(?:\*\*)?[ \t　]*[:：]/u.test(tail) && readLabel(tail)) {
          parts.push(line.slice(start, index));
          start = index + 1;
        }
      }
    }
    return [...parts, line.slice(start)];
  };
  let previousNumber = 0;
  for (const { line: originalLine, literal } of lines) {
    for (const line of literal ? [originalLine] : splitInline(originalLine)) {
      const match = literal ? null : named(line);
      const item = numbered && !literal ? readAnswerListItem(line) : undefined;
      const column = item && item.indent === firstItem?.indent && item.number > previousNumber
        ? options.numberedFields?.[item.number - 1] : undefined;
      const last = fields[fields.length - 1];
      if (match) fields.push({ name: match[1] as K, value: match[2] });
      else if (column && item) {
        fields.push({ name: column, value: item.value });
        previousNumber = item.number;
      }
      else if (last) last.value += `\n${line}`;
      else leading += `${line}\n`;
    }
  }
  return { leading: leading.trim(), fields: fields.map(field => ({ ...field, value: field.value.trim() })) };
}
