#!/usr/bin/env node
// Static audit for the shared UI primitives kit (W1-a).
//
// Rules for app/src/ui/:
// 1. No `linear` easing and no inline numeric duration/delay/period.
// 2. No literal colours (#RRGGBB / rgba(...)); everything comes from colors.ts.
// 3. Selected/active/indicator fills may only be colors.actionPrimary.
// 4. Text on a filled surface must resolve through `readableOn`; hard-coded
//    white / colors.onPrimary text is rejected.
// 5. All seven primitives exist and are re-exported from src/ui/index.ts.
// 6. Anything that runs withTiming/withSpring/withSequence/withDelay must check
//    reduced motion.
//
// The checks are textual, matching the style of the other audits in this repo.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appDir, '..');
const uiDir = resolve(appDir, 'src/ui');
const indexPath = resolve(uiDir, 'index.ts');
const PRIMITIVES = ['Chip', 'Segment', 'Toggle', 'Sheet', 'DatePicker', 'EmptyState', 'ListRow'];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

// Strip block and line comments so prose about "linear" or example colours does
// not trip the audit. Strings are preserved.
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function lineAtFor(text) {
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

const violations = [];
let styleEntriesChecked = 0;

// Return the object body of `StyleSheet.create({ ... })`, or '' when absent.
// Restricting rule 3 to style definitions avoids mistaking a JSX ternary such
// as `selected ? styles.pillSelected : { ... }` for a style named pillSelected.
function styleSheetBody(text) {
  const marker = 'StyleSheet.create(';
  const markerAt = text.indexOf(marker);
  if (markerAt < 0) return { body: '', offset: 0 };
  const open = text.indexOf('{', markerAt + marker.length);
  if (open < 0) return { body: '', offset: 0 };
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    const char = text[index];
    if (char === '{') depth++;
    else if (char === '}') {
      depth--;
      if (depth === 0) return { body: text.slice(open + 1, index), offset: open + 1 };
    }
  }
  return { body: '', offset: 0 };
}

function record(file, line, rule, detail) {
  violations.push({ file, line, rule, detail });
}

if (!existsSync(uiDir)) {
  console.error(`ui primitives audit: ${relative(repoRoot, uiDir)} does not exist`);
  process.exit(1);
}

const files = walk(uiDir).sort();
for (const file of files) {
  const raw = readFileSync(file, 'utf8');
  const text = stripComments(raw);
  const lineAt = lineAtFor(raw);
  const relativePath = relative(repoRoot, file).split('\\').join('/');

  // Rule 1: non-linear motion only, tokens for all durations.
  for (const match of text.matchAll(/\bEasing\.linear\b|\blinear\s*:/g)) {
    record(relativePath, lineAt(match.index), '1', 'linear easing is forbidden; use curve.* via Easing.bezier');
  }
  const inlineDuration = /\b(?:duration|delay|period)\s*:\s*\d+(?:\.\d+)?\b|withDelay\(\s*\d+(?:\.\d+)?\b|withTiming\([^,]+,\s*\d+(?:\.\d+)?\b|\bsetTimeout\([^,]+,\s*\d+(?:\.\d+)?\b/g;
  for (const match of text.matchAll(inlineDuration)) {
    record(
      relativePath,
      lineAt(match.index),
      '1',
      `inline numeric duration "${match[0].trim()}"; import a token from theme/motion.ts`,
    );
  }

  // Rule 2: no literal colours. Theme tokens are the only palette.
  for (const match of text.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
    record(relativePath, lineAt(match.index), '2', `literal hex colour "${match[0]}"; add a colors.ts token`);
  }
  for (const match of text.matchAll(/\brgba?\(/g)) {
    record(relativePath, lineAt(match.index), '2', 'literal rgba()/rgb() colour; add a colors.ts token');
  }

  // Rule 3: selected/active/indicator fills must be actionPrimary.
  const sheet = styleSheetBody(text);
  for (const match of sheet.body.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*\{([^{}]*)\}/g)) {
    const name = match[1];
    if (!/(?:selected|active|indicator|chosen|band)/i.test(name)) continue;
    const body = match[2];
    const fill = /\bbackgroundColor\s*:\s*([^,}\n]+)/.exec(body);
    if (!fill) continue;
    styleEntriesChecked += 1;
    if (!/\bcolors\.actionPrimary\b/.test(fill[1])) {
      record(
        relativePath,
        lineAt(sheet.offset + match.index),
        '3',
        `selected style ${name} fills with "${fill[1].trim()}"; only colors.actionPrimary is allowed`,
      );
    }
  }
  for (const match of text.matchAll(/\b(?:backgroundColor|borderColor)\s*:\s*(?:selected|active)\s*\?\s*([^,}]+)/g)) {
    styleEntriesChecked += 1;
    if (!/\bcolors\.actionPrimary\b/.test(match[1])) {
      record(
        relativePath,
        lineAt(match.index),
        '3',
        `inline selected fill "${match[1].trim()}"; only colors.actionPrimary is allowed`,
      );
    }
  }

  // Rule 4: filled text uses readableOn; no hard-coded white text.
  for (const match of text.matchAll(/\bcolor\s*:\s*(?:colors\.onPrimary\b|['"](?:#(?:[0-9a-fA-F]{3,8})|white|rgba?\([^)]*\))['"])/g)) {
    record(
      relativePath,
      lineAt(match.index),
      '4',
      `hard-coded filled text "${match[0].trim()}"; use readableOn(fill)`,
    );
  }
  if (/\bbackgroundColor\s*:\s*colors\.actionPrimary\b/.test(text) && !/\breadableOn\s*\(/.test(text)) {
    record(
      relativePath,
      lineAt(text.search(/\bbackgroundColor\s*:\s*colors\.actionPrimary\b/)),
      '4',
      'file paints actionPrimary but never calls readableOn for its ink',
    );
  }

  // Rule 6: animated values respect reduced motion.
  if (/\bwith(?:Timing|Spring|Sequence|Delay)\s*\(/.test(text) && !/\buseReducedMotion\s*\(/.test(text)) {
    record(
      relativePath,
      lineAt(text.search(/\bwith(?:Timing|Spring|Sequence|Delay)\s*\(/)),
      '6',
      'animated value without useReducedMotion; reduced motion must land on the end state',
    );
  }
}

// Rule 5: every primitive exists and is exported from the barrel.
const indexSource = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';
for (const name of PRIMITIVES) {
  const file = join(uiDir, `${name}.tsx`);
  if (!existsSync(file)) {
    record('app/src/ui', 0, '5', `missing primitive file ${name}.tsx`);
    continue;
  }
  const source = readFileSync(file, 'utf8');
  if (!new RegExp(`export\\s+function\\s+${name}\\b`).test(source)) {
    record(`app/src/ui/${name}.tsx`, 0, '5', `${name} is not exported as a function`);
  }
  if (!new RegExp(`\\b${name}\\b`).test(indexSource)) {
    record('app/src/ui/index.ts', 0, '5', `${name} is not re-exported from the barrel`);
  }
}

console.log(
  `ui primitives audit: ${files.length} file(s), ${PRIMITIVES.length} primitive(s), ` +
  `${styleEntriesChecked} selected fill(s) checked, ${violations.length} violation(s)`,
);
for (const violation of violations) {
  console.log(`  VIOLATION [rule ${violation.rule}] ${violation.file}:${violation.line} ${violation.detail}`);
}
if (violations.length) {
  console.error(`\nui primitives audit failed: ${violations.length} violation(s)`);
  process.exitCode = 1;
}
