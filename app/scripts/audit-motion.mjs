#!/usr/bin/env node
// Static audit for ambient motion (MOTION_DESIGN.md §3).
//
// Rules:
// 1. `src/components/motion/` must not use a linear easing or inline numeric
//    durations. Every duration/period comes from `theme/motion.ts`.
// 2. Ambient loop periods must be >= 2500ms so motion reads as breathing.
// 3. Every file that calls `withRepeat` must also check reduced motion.
// 4. A page may register at most three looping animation DRIVERS.
//
// Rule 4 counts drivers, not animated elements: one `withRepeat` or one
// `useIdleClock` call is a driver. Any number of `useAnimatedStyle` /
// `useAnimatedProps` derived from that driver (for example nine home icons
// sharing one clock) do not add a driver. Do not "fix" this by flagging each
// animated element; that would defeat the single-clock design.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appDir, '..');
const srcDir = resolve(appDir, 'src');
const motionDir = resolve(srcDir, 'components/motion');
const themePath = resolve(srcDir, 'theme/motion.ts');
const DRIVER_LIMIT = 3;

const motionSource = readFileSync(themePath, 'utf8');

// name -> numeric value for every token in theme/motion.ts (periods, scales...).
const TOKENS = new Map();
for (const match of motionSource.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*(\d+(?:\.\d+)?)/g)) {
  TOKENS.set(match[1], Number(match[2]));
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

// Remove block and line comments so prose about "linear" never trips the audit.
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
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

// Extract balanced `withRepeat(...)` argument text, including nested calls.
function withRepeatBlocks(text) {
  const blocks = [];
  const marker = 'withRepeat(';
  let searchFrom = 0;
  while (true) {
    const start = text.indexOf(marker, searchFrom);
    if (start < 0) break;
    let depth = 0;
    let end = start + marker.length;
    for (; end < text.length; end++) {
      const char = text[end];
      if (char === '(') depth++;
      else if (char === ')') {
        depth--;
        if (depth === 0) {
          end++;
          break;
        }
      }
    }
    blocks.push({ start, body: text.slice(start, end) });
    searchFrom = end;
  }
  return blocks;
}

const localAliases = (text) => {
  const aliases = new Map();
  for (const match of text.matchAll(/([A-Za-z_$][\w$]*)\s*=\s*(?:idle|splash)\.([A-Za-z_$][\w$]*)/g)) {
    if (TOKENS.has(match[2])) aliases.set(match[1], TOKENS.get(match[2]));
  }
  return aliases;
};

function resolveNumber(expression, aliases) {
  const clean = expression.trim();
  if (/^\d+(?:\.\d+)?$/.test(clean)) return Number(clean);
  const token = /^(?:idle|splash)\.([A-Za-z_$][\w$]*)$/.exec(clean);
  if (token) return TOKENS.get(token[1]);
  if (/^[A-Za-z_$][\w$]*$/.test(clean)) return aliases.get(clean);
  // Simple products such as splash.fishPeriod * 1.4 still resolve.
  const product = /^(?:idle|splash)\.([A-Za-z_$][\w$]*)\s*\*\s*(\d+(?:\.\d+)?)$/.exec(clean);
  if (product) return TOKENS.get(product[1]) * Number(product[2]);
  return undefined;
}

const violations = [];
const notes = [];

if (!TOKENS.has('floatPeriod') || !TOKENS.has('breathPeriod')
  || !TOKENS.has('wobblePeriod') || !TOKENS.has('sparklePeriod')) {
  violations.push({ file: 'app/src/theme/motion.ts', line: 0, rule: '2', detail: 'idle periods are missing' });
}
for (const key of ['floatPeriod', 'breathPeriod', 'wobblePeriod', 'sparklePeriod']) {
  const value = TOKENS.get(key);
  if (value !== undefined && value < 2500) {
    violations.push({
      file: 'app/src/theme/motion.ts',
      line: 0,
      rule: '2',
      detail: `idle.${key} is ${value}ms, below the 2500ms ambient floor`,
    });
  }
}

// Rule 1 + 2: primitives use tokens only, and their loops stay slow.
for (const file of walk(motionDir)) {
  const raw = readFileSync(file, 'utf8');
  const text = stripComments(raw);
  const lineAt = lineAtFor(raw);
  const relativePath = relative(repoRoot, file).split('\\').join('/');

  for (const match of text.matchAll(/\bEasing\.(linear)\b|\blinear\s*:/g)) {
    violations.push({
      file: relativePath,
      line: lineAt(match.index),
      rule: '1',
      detail: 'linear easing is forbidden; use curve.* via Easing.bezier',
    });
  }

  const inlineDuration = /\b(duration|delay|period)\s*:\s*\d+(?:\.\d+)?\b|withDelay\(\s*\d+(?:\.\d+)?\b|withTiming\([^,]+,\s*\d+(?:\.\d+)?\b/g;
  for (const match of text.matchAll(inlineDuration)) {
    violations.push({
      file: relativePath,
      line: lineAt(match.index),
      rule: '1',
      detail: `inline numeric duration "${match[0].trim()}"; add a token to theme/motion.ts`,
    });
  }

  const aliases = localAliases(text);
  for (const block of withRepeatBlocks(text)) {
    const durationMatch = /duration\s*:\s*([A-Za-z_$][\w$.]*(?:\s*\*\s*\d+(?:\.\d+)?)?)/.exec(block.body);
    if (!durationMatch) {
      notes.push(`${relativePath}:${lineAt(block.start)} withRepeat has no resolvable duration (spring or external value)`);
      continue;
    }
    const value = resolveNumber(durationMatch[1], aliases);
    if (value === undefined) {
      violations.push({
        file: relativePath,
        line: lineAt(block.start),
        rule: '2',
        detail: `cannot resolve loop duration "${durationMatch[1].trim()}"`,
      });
    } else if (value < 2500) {
      violations.push({
        file: relativePath,
        line: lineAt(block.start),
        rule: '2',
        detail: `ambient loop period ${value}ms is below 2500ms`,
      });
    }
  }
}

// Rule 3: any withRepeat must be paired with a reduced-motion branch.
for (const file of walk(srcDir)) {
  const raw = readFileSync(file, 'utf8');
  if (!raw.includes('withRepeat(')) continue;
  const relativePath = relative(repoRoot, file).split('\\').join('/');
  const lineAt = lineAtFor(raw);
  const hasHook = /useReducedMotion\s*\(|isReduceMotionEnabled\s*\(/.test(raw);
  const hasGuard = /reduceMotion|reduceMotionEnabled/.test(raw);
  if (!hasHook || !hasGuard) {
    violations.push({
      file: relativePath,
      line: lineAt(raw.indexOf('withRepeat(')),
      rule: '3',
      detail: 'withRepeat without a reduced-motion check; the loop must be skipped',
    });
  }
}

// Rule 4: drivers per page, not elements per driver.
const pageFiles = walk(srcDir).filter((file) => {
  const normalized = file.split('\\').join('/');
  return normalized.includes('/screens/') && normalized.endsWith('.tsx');
});
let pageDriverCount = 0;
for (const file of pageFiles) {
  const raw = readFileSync(file, 'utf8');
  const text = stripComments(raw);
  const relativePath = relative(repoRoot, file).split('\\').join('/');
  const drives = [
    ...text.matchAll(/withRepeat\s*\(/g),
    ...text.matchAll(/useIdleClock\s*\(/g),
  ];
  pageDriverCount += drives.length;
  if (drives.length > DRIVER_LIMIT) {
    const lineAt = lineAtFor(raw);
    violations.push({
      file: relativePath,
      line: lineAt(drives[DRIVER_LIMIT].index),
      rule: '4',
      detail: `${drives.length} looping drivers on one page (limit ${DRIVER_LIMIT}); share one clock`,
    });
  }
}

console.log(
  `motion audit: ${walk(motionDir).length} primitive file(s), ${pageFiles.length} page file(s), ` +
  `${pageDriverCount} looping driver(s) across pages, ${violations.length} violation(s)`,
);
for (const note of notes) console.log(`  note: ${note}`);
for (const violation of violations) {
  console.log(`  VIOLATION [rule ${violation.rule}] ${violation.file}:${violation.line} ${violation.detail}`);
}
if (violations.length) {
  console.error(`\nmotion audit failed: ${violations.length} violation(s)`);
  process.exitCode = 1;
}
