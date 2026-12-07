#!/usr/bin/env node
// Static audit for selection states (DESIGN_LANGUAGE.md 4.3 and 12.5).
//
// A selection style is a style object whose key contains active/selected, or a
// style referenced from a selected/active conditional such as
// `selected && styles.foo` or `active ? styles.foo : null`.
//
// Rules:
// - selected fill must be colors.actionPrimary
// - selected label must be colors.onPrimary / #FFFFFF / white rgba
// - any other blue/green/purple/rose/amber/literal selection color is a violation
// - a border-only or white/neutral pill is listed for manual review instead of
//   failing the build
//
// The audit is textual. It does not import the app, evaluate expressions from
// other modules, or understand spreads/aliases. Unresolved values are reported
// for manual review, never silently passed.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Registered exceptions. Intentionally empty: every entry needs an explicit
// owner decision. Format: { file: 'app/src/...', style: 'chipActive', reason: '...' }
const ALLOWLIST = [];

// Exceptions that have been discussed but are NOT allowlisted. They are only
// annotated in the manual-review list so the owner can decide.
const KNOWN_EXCEPTIONS = [
  {
    file: 'app/src/screens/ChatScreen.styles.ts',
    style: 'moreGridSwitchActive',
    note: '更多面板网格开关的“已开启”底色，属于开关状态，不是选中项；保留语义色。',
  },
  {
    file: 'app/src/screens/ChatScreen.styles.ts',
    style: 'musicGridSwitchActive',
    note: '音乐网格开关的“已开启”底色，属于开关状态，不是选中项；保留语义色。',
  },
  {
    file: 'app/src/screens/MemoryScreen.tsx',
    style: 'activeTag',
    note: '记忆标签的“强关系/已确认”状态徽标，表达状态而非选择；保留语义色。',
  },
  {
    file: 'app/src/screens/PeriodScreen.tsx',
    style: 'activeBadge',
    note: '身体日记的状态徽标（进行中），表达状态而非选择；保留语义色。',
  },
  {
    file: 'app/src/screens/schedule/DayTemplateScreen.tsx',
    style: 'toggleActive',
    note: '日模板开关的开启状态，表达开关状态而非选择；保留语义色。',
  },
  {
    file: 'app/src/screens/schedule/ScheduleViewTaskCard.tsx',
    style: 'executionActive',
    note: '任务“执行中”的状态文字，表达状态而非选择；保留语义色。',
  },
  {
    file: 'app/src/voiceCall/VoiceCallOverlay.tsx',
    style: 'signalDotActive',
    note: '通话信号指示点，属于状态灯，不是可选项；保留语义色。',
  },
  {
    file: 'app/src/reading/components/ReadingShelfTabs.tsx',
    style: 'selected',
    note: '23 书架分段为白底胶囊，按 P5-2 的说明保留；确认后移入 ALLOWLIST',
  },
];

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appDir, '..');
const srcDir = resolve(appDir, 'src');
const colorsPath = resolve(srcDir, 'theme/colors.ts');

const tokenSource = readFileSync(colorsPath, 'utf8');
const TOKENS = new Map();
for (const match of tokenSource.matchAll(/^\s*([A-Za-z_$][\w$]*):\s*'([^']+)'/gm)) {
  TOKENS.set(match[1], match[2]);
}
if (!TOKENS.has('actionPrimary')) {
  console.error('selection audit: colors.actionPrimary not found in app/src/theme/colors.ts');
  process.exit(1);
}

// Tokens that count as an unselected/neutral surface, not a selection color.
const NEUTRAL_TOKENS = new Set([
  'onPrimary', 'actionSurface', 'surface', 'surfaceStrong', 'surfaceMuted',
  'card', 'cardStrong', 'border', 'outline', 'pageLight', 'pageWarm',
  'drawerSurface', 'disabledSurface', 'nightCard', 'nightBorder',
]);

const BANNED_FAMILIES = new Set(['blue', 'green', 'purple', 'rose', 'amber']);
const SELECTION_KEY = /active|selected/i;

// Keys that contain Active/Selected but usually describe a runtime state
// (connection dot, switch, badge, status tag) rather than a selectable control.
// They are still detected, but reported for manual review instead of failing the
// build, because repainting e.g. a connected dot coral would be wrong.
const NON_SELECTION_KEY = /(?:Badge|Dot|Signal|Tag|Toggle|Thumb|Switch|Layout|Execution)/i;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

function parseColor(input) {
  if (typeof input !== 'string') return null;
  const value = input.trim().toLowerCase();
  if (value === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{3,8})$/.exec(value);
  if (hex) {
    let digits = hex[1];
    if (digits.length === 3) digits = digits.split('').map((part) => part + part).join('');
    if (digits.length === 4) digits = digits.split('').map((part) => part + part).join('');
    if (digits.length === 6) digits += 'ff';
    if (digits.length !== 8) return null;
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
      a: parseInt(digits.slice(6, 8), 16) / 255,
    };
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(value);
  if (rgb) {
    const parts = rgb[1].split(',').map((part) => Number(part.trim()));
    if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) return null;
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  }
  return null;
}

function contrastRatio(foreground, background) {
  const fg = parseColor(foreground);
  const bg = parseColor(background);
  if (!fg || !bg) return 0;
  const channel = (value) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const luminance = ({ r, g, b }) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const light = Math.max(luminance(fg), luminance(bg));
  const dark = Math.min(luminance(fg), luminance(bg));
  return (light + 0.05) / (dark + 0.05);
}

// Approximate HSL family. The coral family is deliberately separate from rose
// so DESIGN_LANGUAGE coral is not mistaken for the banned rose bucket.
function colorFamily(input) {
  const color = parseColor(input);
  if (!color) return 'unresolved';
  if (color.a === 0) return 'transparent';
  const max = Math.max(color.r, color.g, color.b);
  const min = Math.min(color.r, color.g, color.b);
  const delta = max - min;
  const lightness = (max + min) / 2 / 255;
  if (max >= 248 && min >= 248) return 'white';
  if (delta === 0) return 'neutral';
  // Dark slate ink (colors.ink/text) reads as blue by hue; treat it as neutral.
  if (lightness <= 0.28) return 'neutral';
  if (delta <= 12 && lightness >= 0.84) return 'neutral';
  let hue;
  if (max === color.r) hue = 60 * (((color.g - color.b) / delta) % 6);
  else if (max === color.g) hue = 60 * ((color.b - color.r) / delta + 2);
  else hue = 60 * ((color.r - color.g) / delta + 4);
  if (hue < 0) hue += 360;
  if (hue >= 185 && hue < 240) return 'blue';
  if (hue >= 70 && hue < 175) return 'green';
  if (hue >= 240 && hue < 330) return 'purple';
  if (hue >= 330 || hue < 3) return 'rose';
  if (hue >= 3 && hue < 22) return 'coral';
  if (hue >= 22 && hue < 70) return 'amber';
  return 'other';
}

function skipString(text, start) {
  const quote = text[start];
  let index = start + 1;
  while (index < text.length) {
    if (text[index] === '\\') {
      index += 2;
      continue;
    }
    if (text[index] === quote) return index + 1;
    index++;
  }
  return index;
}

function findBlockEnd(text, openIndex) {
  let depth = 0;
  for (let index = openIndex; index < text.length; index++) {
    const char = text[index];
    if (char === "'" || char === '"' || char === '`') {
      index = skipString(text, index) - 1;
      continue;
    }
    if (char === '/' && text[index + 1] === '/') {
      const lineEnd = text.indexOf('\n', index + 2);
      if (lineEnd < 0) return -1;
      index = lineEnd;
      continue;
    }
    if (char === '/' && text[index + 1] === '*') {
      const commentEnd = text.indexOf('*/', index + 2);
      if (commentEnd < 0) return -1;
      index = commentEnd + 1;
      continue;
    }
    if (char === '{') depth++;
    else if (char === '}') {
      depth--;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function splitTopLevel(content) {
  const parts = [];
  let start = 0;
  let depth = 0;
  for (let index = 0; index < content.length; index++) {
    const char = content[index];
    if (char === "'" || char === '"' || char === '`') {
      index = skipString(content, index) - 1;
      continue;
    }
    if (char === '/' && content[index + 1] === '/') {
      const lineEnd = content.indexOf('\n', index + 2);
      if (lineEnd < 0) break;
      index = lineEnd;
      continue;
    }
    if (char === '/' && content[index + 1] === '*') {
      const commentEnd = content.indexOf('*/', index + 2);
      if (commentEnd < 0) break;
      index = commentEnd + 1;
      continue;
    }
    if (char === '{' || char === '[' || char === '(') depth++;
    else if (char === '}' || char === ']' || char === ')') depth--;
    else if (char === ',' && depth === 0) {
      parts.push(content.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(content.slice(start));
  return parts;
}

function parseProps(content) {
  const props = new Map();
  for (const part of splitTopLevel(content)) {
    const match = /^\s*([A-Za-z_$][\w$]*)\s*:\s*([\s\S]*?)\s*$/.exec(part);
    if (!match) continue;
    let value = match[2].trim();
    value = value.replace(/\s*\/\/.*$/s, '').trim();
    if (!value) continue;
    props.set(match[1], value);
  }
  return props;
}

function resolveValue(raw) {
  if (typeof raw !== 'string') return { kind: 'missing', resolved: false, raw: '' };
  const value = raw.trim();
  if (!value) return { kind: 'missing', resolved: false, raw: value };
  if (value.includes('?') || value.includes('&&') || value.includes('||')) {
    return { kind: 'expression', token: null, value: null, resolved: false, family: 'unresolved', raw: value };
  }
  const token = /^colors\.([A-Za-z_$][\w$]*)$/.exec(value);
  if (token) {
    const name = token[1];
    if (!TOKENS.has(name)) {
      return { kind: 'token', token: name, value: null, resolved: false, family: 'unresolved', raw: value };
    }
    const resolvedValue = TOKENS.get(name);
    return { kind: 'token', token: name, value: resolvedValue, resolved: true, family: colorFamily(resolvedValue), raw: value };
  }
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    return { kind: 'literal', token: null, value, resolved: true, family: 'neutral', raw: value };
  }
  const literal = /^(['"`])([\s\S]*)\1$/.exec(value);
  if (literal) {
    const literalValue = literal[2];
    const parsed = parseColor(literalValue);
    return {
      kind: 'literal', token: null, value: literalValue, resolved: Boolean(parsed),
      family: parsed ? colorFamily(literalValue) : 'unresolved', raw: value,
    };
  }
  return { kind: 'expression', token: null, value: null, resolved: false, family: 'unresolved', raw: value };
}

function isWhite(entry) {
  return entry && entry.resolved && (entry.token === 'onPrimary' || entry.family === 'white');
}

// Owner decision (P6): white on coral is 2.05:1, so selection labels use
// colors.text. Any resolved colour with >=4.5:1 on actionPrimary is accepted.
function isLegibleOnPrimary(entry) {
  return Boolean(entry && entry.resolved && entry.value && contrastRatio(entry.value, TOKENS.get('actionPrimary')) >= 4.5);
}

function isCoralOutline(props) {
  if (!props.has('borderColor')) return false;
  const border = resolveValue(props.get('borderColor'));
  if (!border.resolved || border.token !== 'actionPrimary') return false;
  const width = props.has('borderWidth') ? resolveValue(props.get('borderWidth')).value : null;
  return width !== null && Number(width) >= 2;
}

function isNeutralFill(entry) {
  if (!entry || !entry.resolved) return false;
  if (entry.token && NEUTRAL_TOKENS.has(entry.token)) return true;
  return entry.family === 'white' || entry.family === 'neutral' || entry.family === 'transparent';
}

function display(entry) {
  if (!entry) return 'none';
  if (entry.kind === 'token' && entry.value) return `${entry.raw} (${entry.value})`;
  return entry.raw || 'empty';
}

function lineLookup(text) {
  const starts = [0];
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '\n') starts.push(index + 1);
  }
  return (position) => {
    let low = 0;
    let high = starts.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (starts[mid] <= position) low = mid + 1;
      else high = mid - 1;
    }
    return high + 1;
  };
}

function isSelectionIdentifier(name) {
  if (/(?:Not|No|Without)(?:Selected|Active)$/.test(name)) return false;
  if (/^(?:is)?(?:selected|active)$/i.test(name)) return true;
  if (name.length > 'selected'.length && /Selected$/.test(name)) return true;
  if (name.length > 'active'.length && /Active$/.test(name)) return true;
  if (/(?:^|_)(?:selected|active)$/i.test(name)) return true;
  return false;
}

function conditionIsSelection(condition) {
  for (const match of condition.matchAll(/[A-Za-z_$][\w$]*/g)) {
    if (!isSelectionIdentifier(match[0])) continue;
    const before = condition.slice(0, match.index).trimEnd();
    const after = condition.slice(match.index + match[0].length);
    // `selected.foo` and `selected === ...` are data reads, not a boolean flag.
    if (/^\s*\??\./.test(after)) continue;
    if (/^\s*(?:===|!==|==|!=|<=|>=|<|>)/.test(after)) continue;
    if (before.endsWith('!')) continue;
    return true;
  }
  return false;
}

function findConditionalStyles(text) {
  const names = new Set();
  for (const match of text.matchAll(/(&&|\?)\s*styles\.([A-Za-z_$][\w$]*)/g)) {
    const before = text.slice(Math.max(0, match.index - 180), match.index);
    // Only the current expression segment counts; an earlier line mentioning
    // `selected` must not make an unrelated `disabled && styles.x` selection.
    const segments = before.split(/[,\n;]/);
    let tail = segments.pop() ?? '';
    // Prettier may put the operator on its own line after the condition.
    if (!/[A-Za-z_$]/.test(tail)) tail = segments.pop() ?? tail;
    if (conditionIsSelection(tail)) names.add(match[2]);
  }
  return names;
}

function findStyleDefinitions(text, wantedNames, lineAt) {
  const definitions = new Map();
  const add = (name, position, open, close) => {
    const props = parseProps(text.slice(open + 1, close));
    if (!props.size) return;
    if (![...props.keys()].some((key) => ['backgroundColor', 'color', 'borderColor'].includes(key))) return;
    if (!definitions.has(name)) definitions.set(name, []);
    definitions.get(name).push({ name, position, line: lineAt(position), props });
  };

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '/' && text[index + 1] === '/') {
      const lineEnd = text.indexOf('\n', index + 2);
      if (lineEnd < 0) break;
      index = lineEnd;
      continue;
    }
    if (char === '/' && text[index + 1] === '*') {
      const commentEnd = text.indexOf('*/', index + 2);
      if (commentEnd < 0) break;
      index = commentEnd + 1;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      index = skipString(text, index) - 1;
      continue;
    }
    if (!/[A-Za-z_$]/.test(char)) continue;
    if (index > 0 && /[\w$]/.test(text[index - 1])) continue;
    let wordEnd = index + 1;
    while (wordEnd < text.length && /[\w$]/.test(text[wordEnd])) wordEnd++;
    const name = text.slice(index, wordEnd);
    if (!SELECTION_KEY.test(name) && !wantedNames.has(name)) {
      index = wordEnd - 1;
      continue;
    }
    let cursor = wordEnd;
    while (/\s/.test(text[cursor] ?? '')) cursor++;
    if (text[cursor] !== ':') {
      index = wordEnd - 1;
      continue;
    }
    cursor++;
    while (/\s/.test(text[cursor] ?? '')) cursor++;
    if (text[cursor] !== '{') {
      index = wordEnd - 1;
      continue;
    }
    const close = findBlockEnd(text, cursor);
    if (close < 0) {
      index = wordEnd - 1;
      continue;
    }
    add(name, index, cursor, close);
    index = close;
  }
  return definitions;
}

function splitTernary(value) {
  let depth = 0;
  let question = -1;
  for (let index = 0; index < value.length; index++) {
    const char = value[index];
    if (char === "'" || char === '"' || char === '`') {
      index = skipString(value, index) - 1;
      continue;
    }
    if (char === '(' || char === '[' || char === '{') depth++;
    else if (char === ')' || char === ']' || char === '}') depth--;
    else if (char === '?' && depth === 0 && question < 0) question = index;
    else if (char === ':' && depth === 0 && question >= 0) {
      return { condition: value.slice(0, question), whenTrue: value.slice(question + 1, index) };
    }
  }
  return null;
}

function findInlineSelectionColors(text, lineAt) {
  const findings = [];
  const property = /\b(backgroundColor|borderColor|color)\s*:\s*/g;
  for (const match of text.matchAll(property)) {
    const valueStart = match.index + match[0].length;
    let depth = 0;
    let end = valueStart;
    for (; end < text.length; end++) {
      const char = text[end];
      if (char === "'" || char === '"' || char === '`') {
        end = skipString(text, end) - 1;
        continue;
      }
      if (char === '(' || char === '[' || char === '{') depth++;
      else if (char === ')' || char === ']' || char === '}') {
        if (depth === 0) break;
        depth--;
      } else if ((char === ',' || char === '\n') && depth === 0) break;
    }
    const value = text.slice(valueStart, end).trim();
    if (!SELECTION_KEY.test(value) || !value.includes('?')) continue;
    const ternary = splitTernary(value);
    if (!ternary || !conditionIsSelection(ternary.condition)) continue;
    const positive = resolveValue(ternary.whenTrue.trim());
    if (!positive.resolved) continue;
    findings.push({
      prop: match[1],
      position: match.index,
      line: lineAt(match.index),
      style: `inline ${match[1]}`,
      entry: positive,
      raw: value,
    });
  }
  return findings;
}

const files = walk(srcDir).sort();
const violations = [];
const manual = [];
const allowlisted = [];
let passed = 0;
let stylesChecked = 0;

function exceptionFor(file, style) {
  return KNOWN_EXCEPTIONS.find((entry) => entry.file === file && entry.style === style);
}

function record(file, style, line, status, detail) {
  if (ALLOWLIST.some((entry) => entry.file === file && entry.style === style)) {
    allowlisted.push({ file, style, line, detail: detail ?? {} });
    return;
  }
  if (status === 'violation') {
    if (NON_SELECTION_KEY.test(style)) {
      const current = detail.property ? `${detail.property}: ${detail.current}` : 'non-coral value';
      manual.push({
        file, style, line, known: exceptionFor(file, style)?.note,
        reason: `key may be a state indicator, not selection (${current}); ${detail.reason}`,
      });
      return;
    }
    violations.push({ file, style, line, ...detail });
    return;
  }
  if (status === 'manual') {
    const known = exceptionFor(file, style);
    manual.push({ file, style, line, reason: detail.reason, known: known?.note });
    return;
  }
  passed++;
}

function hasRelatedFill(name, fillNames) {
  if (!fillNames.length) return false;
  const noSuffix = name.replace(/(?:Text|Label|Icon|Number|Name|Description)$/, '');
  const stem = name.replace(/(?:Text|Label|Icon|Number|Name|Description)?(?:Active|Selected)$/, '');
  const bases = [...new Set([name, noSuffix, stem])].filter((value) => value.length >= 3);
  return fillNames.some((fill) => bases.some((value) => fill === value || fill.startsWith(value) || value.startsWith(fill)));
}

function evaluateStyle(file, name, line, props, pairedFill = false) {
  const fill = props.has('backgroundColor') ? resolveValue(props.get('backgroundColor')) : null;
  const text = props.has('color') ? resolveValue(props.get('color')) : null;
  const border = props.has('borderColor') ? resolveValue(props.get('borderColor')) : null;
  if (!fill && !text && !border) return;
  stylesChecked++;

  if (fill && !fill.resolved) {
    record(file, name, line, 'manual', {
      reason: `unresolved selected fill (${display(fill)})`,
    });
    return;
  }

  if (fill) {
    if (fill.token === 'actionPrimary') {
      let ok = true;
      if (text && text.resolved && !isLegibleOnPrimary(text)) {
        ok = false;
        record(file, name, line, 'violation', {
          property: 'color', current: display(text),
          expected: 'colors.text (#384052), >= 4.5:1 on actionPrimary',
          reason: 'selected label on actionPrimary is not legible (white is 2.05:1)',
        });
      } else if (text && !text.resolved) {
        ok = false;
        record(file, name, line, 'manual', {
          reason: `unresolved selected label color (${display(text)}) on actionPrimary`,
        });
      }
      if (border && border.resolved && BANNED_FAMILIES.has(border.family) && border.token !== 'actionPrimary') {
        ok = false;
        record(file, name, line, 'violation', {
          property: 'borderColor', current: display(border),
          expected: 'colors.actionPrimary',
          reason: `selected frame uses ${border.family}`,
        });
      }
      if (ok) record(file, name, line, 'pass');
      return;
    }
    if (isNeutralFill(fill)) {
      if (isCoralOutline(props)) {
        if (text && text.resolved && !isLegibleOnPrimary(text)) {
          record(file, name, line, 'violation', {
            property: 'color', current: display(text),
            expected: 'colors.text (#384052)',
            reason: 'outlined selection label is not legible',
          });
        } else {
          record(file, name, line, 'pass');
        }
        return;
      }
      const extra = [];
      if (text && text.resolved && !isWhite(text)) extra.push(`text ${display(text)}`);
      if (border && border.resolved && BANNED_FAMILIES.has(border.family)) extra.push(`frame ${display(border)}`);
      record(file, name, line, 'manual', {
        reason: `white/neutral fill (${display(fill)})${extra.length ? `, ${extra.join(', ')}` : ''}; not a coral selection fill or 2px coral outline`,
      });
      return;
    }
    record(file, name, line, 'violation', {
      property: 'backgroundColor', current: display(fill),
      expected: 'colors.actionPrimary',
      reason: fill.token
        ? `selected fill is colors.${fill.token}, not colors.actionPrimary`
        : fill.family === 'coral'
          ? 'selected fill is a literal coral value, not colors.actionPrimary'
          : `selected fill is a literal ${fill.family} value`,
    });
    if (text && text.resolved && !isWhite(text)) {
      record(file, name, line, 'violation', {
        property: 'color', current: display(text),
        expected: 'colors.onPrimary (#FFFFFF)',
        reason: 'selected label is not white',
      });
    }
    return;
  }

  if (text && text.resolved) {
    if (isLegibleOnPrimary(text)) {
      record(file, name, line, 'pass');
      return;
    }
    // A separate label style is part of the sibling fill's selection state.
    // Report it for review but let the fill style carry the verdict.
    if (!pairedFill && BANNED_FAMILIES.has(text.family)) {
      record(file, name, line, 'violation', {
        property: 'color', current: display(text),
        expected: 'colors.text (#384052)',
        reason: `text-only selection uses ${text.family}`,
      });
      return;
    }
    record(file, name, line, 'manual', {
      reason: `text-only selection (${display(text)}, ${text.family}) ${pairedFill ? 'paired with a selected fill style' : 'without a resolved fill'}`,
    });
    return;
  }

  if (border && border.resolved) {
    if (isCoralOutline(props)) {
      record(file, name, line, 'pass');
      return;
    }
    const colored = BANNED_FAMILIES.has(border.family) ? `, frame ${display(border)}` : '';
    record(file, name, line, 'manual', {
      reason: `border/outline only (${display(border)})${colored}; no fill`,
    });
    return;
  }

  record(file, name, line, 'manual', {
    reason: `unresolved selection value (${display(fill ?? text ?? border)})`,
  });
}

for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const relativePath = relative(repoRoot, file).split('\\').join('/');
  const lineAt = lineLookup(text);
  const conditionalNames = findConditionalStyles(text);
  const definitions = findStyleDefinitions(text, conditionalNames, lineAt);
  const fillNames = [...definitions.entries()]
    .filter(([, list]) => list.some((definition) => definition.props.has('backgroundColor')))
    .map(([name]) => name);

  for (const list of definitions.values()) {
    for (const definition of list) {
      evaluateStyle(
        relativePath, definition.name, definition.line, definition.props,
        hasRelatedFill(definition.name, fillNames),
      );
    }
  }

  for (const inline of findInlineSelectionColors(text, lineAt)) {
    stylesChecked++;
    const { prop, entry, line, style } = inline;
    if (prop === 'backgroundColor') {
      if (entry.token === 'actionPrimary') {
        record(relativePath, style, line, 'pass');
      } else if (isNeutralFill(entry)) {
        record(relativePath, style, line, 'manual', {
          reason: `inline ${prop} uses a neutral fill (${display(entry)})`,
        });
      } else {
        record(relativePath, style, line, 'violation', {
          property: prop, current: display(entry), expected: 'colors.actionPrimary',
          reason: `inline selected fill is ${entry.token ? `colors.${entry.token}` : entry.family}`,
        });
      }
    } else if (prop === 'color') {
      if (isWhite(entry)) {
        record(relativePath, style, line, 'pass');
      } else if (BANNED_FAMILIES.has(entry.family)) {
        record(relativePath, style, line, 'violation', {
          property: prop, current: display(entry), expected: 'colors.onPrimary (#FFFFFF)',
          reason: `inline selected text uses ${entry.family}`,
        });
      } else {
        record(relativePath, style, line, 'manual', {
          reason: `inline text-only selection (${display(entry)}, ${entry.family})`,
        });
      }
    } else {
      record(relativePath, style, line, 'manual', {
        reason: `inline border-only selection (${display(entry)})`,
      });
    }
  }
}

function printList(title, rows, formatter) {
  if (!rows.length) return;
  console.log(`\n${title} (${rows.length})`);
  for (const row of rows.sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line)) {
    console.log(`  ${formatter(row)}`);
  }
}

console.log(
  `selection audit: ${stylesChecked} selection styles checked; ` +
  `${passed} pass, ${violations.length} violation(s), ${manual.length} need manual review, ` +
  `${allowlisted.length} allowlisted`,
);
const manualBreakdown = {
  'white/neutral fill': manual.filter((row) => row.reason.startsWith('white/neutral')).length,
  'text-only': manual.filter((row) => row.reason.startsWith('text-only') || row.reason.startsWith('inline text-only')).length,
  'border-only': manual.filter((row) => row.reason.startsWith('border/outline') || row.reason.startsWith('inline border-only')).length,
  'unresolved': manual.filter((row) => row.reason.startsWith('unresolved')).length,
  'possible state key': manual.filter((row) => row.reason.startsWith('key may be a state')).length,
};
console.log(`  manual breakdown: ${Object.entries(manualBreakdown).map(([label, count]) => `${label} ${count}`).join(', ')}`);
printList('VIOLATIONS', violations, (row) =>
  `${row.file}:${row.line}  ${row.style}  ${row.property}: ${row.current} -> ${row.expected}  [${row.reason}]`);
printList('NEEDS MANUAL REVIEW', manual, (row) =>
  `${row.file}:${row.line}  ${row.style}  ${row.reason}${row.known ? `  [known: ${row.known}]` : ''}`);
if (allowlisted.length) {
  printList('ALLOWLISTED', allowlisted, (row) =>
    `${row.file}:${row.line}  ${row.style}  ${row.detail.property ?? ''}`);
}

if (violations.length) {
  console.error(`\nselection audit failed: ${violations.length} violation(s); selection must be actionPrimary + onPrimary`);
  process.exitCode = 1;
}
