#!/usr/bin/env node
// Static audit for ambient motion (MOTION_DESIGN.md §3).
//
// Rules:
// 1. `src/components/motion/` must not use a linear easing or inline numeric
//    durations. Every duration/period comes from `theme/motion.ts`.
// 2. Ambient loop periods must be >= 2500ms so motion reads as breathing.
// 3. Every file that calls `withRepeat` must also check reduced motion.
// 4. A page may register at most three looping animation DRIVERS.
// 5. The shape-morph primitive must chain stages nonlinearly (withSequence +
//    curve.enter/soft/exit + springSpec.bubble), respect reduced motion, and
//    keep the forward leg between 900 and 1100ms.
// 6. Home and chat must keep publishing the morph hand-off (exit styles,
//    source/target rects); losing it would silently fall back to a hard cut.
// 7. Refresh hand-offs are one-shot, nonlinear and reduced-motion aware. They
//    must never use `withRepeat`, so the 2500ms ambient floor does not apply;
//    instead the refresh durations are range-checked and every consumer must
//    key the fade to the data identity (`contentKey` / `ready`).
// 8. Hub expansion (life/now) keeps its measured anchor, immediate start, cloud
//    veil, recede geometry and both return routes; the chat overlay stays gated
//    to chat morphs so the composer bar cannot appear over a hub page.
//
// Rule 4 counts drivers, not animated elements: one `withRepeat` or one
// `useIdleClock` call is a driver. Any number of `useAnimatedStyle` /
// `useAnimatedProps` derived from that driver (for example nine home icons
// sharing one clock) do not add a driver. Do not "fix" this by flagging each
// animated element; that would defeat the single-clock design.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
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

// Rule 5 + 6: the shape morph stays nonlinear, long enough to read, and wired in.
const morphPrimitivePath = resolve(motionDir, 'MorphTransition.tsx');
if (!existsSync(morphPrimitivePath)) {
  violations.push({
    file: 'app/src/components/motion/MorphTransition.tsx',
    line: 0,
    rule: '5',
    detail: 'shape-morph primitive is missing',
  });
} else {
  const morphText = stripComments(readFileSync(morphPrimitivePath, 'utf8'));
  const morphRelative = relative(repoRoot, morphPrimitivePath).split('\\').join('/');
  const morphContract = [
    [/withSequence\s*\(/, 'stage timeline must use withSequence'],
    [/curve\.enter/, 'the lead must ease with curve.enter'],
    [/curve\.glide/, 'the flow must ease with curve.glide'],
    [/curve\.exit/, 'retracting split actions must ease with curve.exit'],
    [/springSpec\.bubble/, 'split actions must spring with springSpec.bubble'],
    [/useReducedMotion\s*\(/, 'morph must read the reduced-motion setting'],
    [/morph\.flow/, 'forward duration must come from morph.flow'],
    [/morph\.split/, 'action split delay must come from morph.split'],
    [/flowMirrorEasing/, 'the reverse leg must mirror the flow, not re-time it'],
    [/leadMirrorEasing/, 'the reverse leg must mirror the lead, not re-time it'],
  ];
  for (const [pattern, detail] of morphContract) {
    if (!pattern.test(morphText)) {
      violations.push({ file: morphRelative, line: 0, rule: '5', detail });
    }
  }
  // Scope the numbers to the morph block: other tokens may reuse names such as
  // `settle` for a different feature, so the global token map is not safe here.
  const morphBlock = /export const morph = \{([\s\S]*?)\} as const;/.exec(motionSource);
  const morphTokens = new Map();
  for (const match of (morphBlock?.[1] ?? '').matchAll(/([A-Za-z_$][\w$]*)\s*:\s*(\d+(?:\.\d+)?)/g)) {
    morphTokens.set(match[1], Number(match[2]));
  }
  const forwardMs = (morphTokens.get('lead') ?? 0) + (morphTokens.get('flow') ?? 0);
  if (forwardMs < 900 || forwardMs > 1100) {
    violations.push({
      file: 'app/src/theme/motion.ts',
      line: 0,
      rule: '5',
      detail: `morph lead+flow is ${forwardMs}ms; keep the leg in 900-1100ms`,
    });
  }
  // The reverse leg is the forward mirrored: same tokens, reversed curves. A
  // separate close/return timeline is the old slam-to-stop design — pin it out.
  if (morphTokens.has('close') || morphTokens.has('return')) {
    violations.push({
      file: 'app/src/theme/motion.ts',
      line: 0,
      rule: '5',
      detail: 'morph.close/return are gone: the reverse leg mirrors lead+flow instead',
    });
  }
  for (const [name, signal] of [
    ['app/src/screens/HomeScreen.tsx', /useMorphExit/],
    ['app/src/screens/HomeScreen.tsx', /useMorphRect\(\s*'source'\s*\)/],
    ['app/src/chat/ChatScreenView.tsx', /useMorph\s*\(/],
  ]) {
    const file = resolve(repoRoot, name);
    if (!existsSync(file) || !signal.test(readFileSync(file, 'utf8'))) {
      violations.push({
        file: name,
        line: 0,
        rule: '6',
        detail: 'morph hand-off is no longer wired; it would degrade to a hard cut',
      });
    }
  }
}

// Rule 7: refresh hand-offs stay one-shot, nonlinear and reduced-motion aware.
const REFRESH_TOKENS = ['crossfade', 'exit', 'sky', 'tone', 'layout'];
for (const key of REFRESH_TOKENS) {
  if (!TOKENS.has(key)) {
    violations.push({
      file: 'app/src/theme/motion.ts',
      line: 0,
      rule: '7',
      detail: `refresh.${key} is missing`,
    });
  }
}
const refreshRange = (key, min, max) => {
  const value = TOKENS.get(key);
  if (value === undefined) return;
  if (value < min || value > max) {
    violations.push({
      file: 'app/src/theme/motion.ts',
      line: 0,
      rule: '7',
      detail: `refresh.${key} is ${value}ms; keep it in ${min}-${max}ms`,
    });
  }
};
refreshRange('crossfade', 280, 420);
refreshRange('tone', 180, 300);
refreshRange('sky', 500, 800);
refreshRange('layout', 200, 500);

const refreshPrimitivePath = resolve(motionDir, 'RefreshFade.tsx');
if (!existsSync(refreshPrimitivePath)) {
  violations.push({
    file: 'app/src/components/motion/RefreshFade.tsx',
    line: 0,
    rule: '7',
    detail: 'refresh hand-off primitive is missing',
  });
} else {
  const refreshText = stripComments(readFileSync(refreshPrimitivePath, 'utf8'));
  const refreshRelative = relative(repoRoot, refreshPrimitivePath).split('\\').join('/');
  for (const [pattern, detail] of [
    [/export function CrossFade/, 'CrossFade export is missing'],
    [/export function RefreshReveal/, 'RefreshReveal export is missing'],
    [/Easing\.bezier\(\s*curve\.soft/, 'refresh fades must ease with curve.soft'],
    [/useReducedMotion\s*\(/, 'refresh fades must read the reduced-motion setting'],
    [/contentKey/, 'CrossFade must be driven by a content key'],
  ]) {
    if (!pattern.test(refreshText)) {
      violations.push({ file: refreshRelative, line: 0, rule: '7', detail });
    }
  }
  if (/withRepeat\s*\(/.test(refreshText)) {
    violations.push({
      file: refreshRelative,
      line: 0,
      rule: '7',
      detail: 'refresh hand-offs are one-shot; withRepeat would make them ambient loops',
    });
  }
  // Text slots overlay two strings on the same pixels, so they need an opt-in
  // vertical hand-off; a bare cross-fade prints both strings at once.
  const textRise = TOKENS.get('textRise');
  if (textRise === undefined) {
    violations.push({
      file: 'app/src/theme/motion.ts',
      line: 0,
      rule: '7',
      detail: 'refresh.textRise is missing; text cross-fades would overlap glyphs',
    });
  } else if (textRise < 6 || textRise > 14) {
    violations.push({
      file: 'app/src/theme/motion.ts',
      line: 0,
      rule: '7',
      detail: `refresh.textRise is ${textRise}dp; keep the text hand-off in 6-14dp`,
    });
  }
  for (const [pattern, detail] of [
    [/separate\s*=\s*false/, 'CrossFade.separate must default to off so card/sky fades stay opaque-underneath'],
    [/translateY/, 'CrossFade.separate must offset old and new content with translateY'],
    [/refresh\.textRise/, 'CrossFade.separate must take its travel from refresh.textRise'],
  ]) {
    if (!pattern.test(refreshText)) {
      violations.push({ file: refreshRelative, line: 0, rule: '7', detail });
    }
  }
}

// Every refresh consumer must key the fade to the data identity it replaces.
for (const [name, signal, detail] of [
  ['app/src/screens/HomeScreen.tsx', /contentKey=/, 'greeting card must key its cross-fades'],
  ['app/src/components/HomeBackgroundAiStatus.tsx', /contentKey=/, 'background AI line must key its cross-fade'],
  ['app/src/components/SkyBackground.tsx', /contentKey=/, 'sky gradient must cross-fade on colour change'],
  ['app/src/screens/AiSettingsScreen.tsx', /<RefreshReveal/, 'AI settings gate must dissolve instead of swapping trees'],
  ['app/src/screens/MemoryScreen.tsx', /LinearTransition\.duration\(\s*refresh\w*\.layout/, 'memory list must animate reordering'],
]) {
  const file = resolve(repoRoot, name);
  if (!existsSync(file) || !signal.test(readFileSync(file, 'utf8'))) {
    violations.push({ file: name, line: 0, rule: '7', detail });
  }
}

// Rule 8: hub expansion stays wired and keeps the owner-approved geometry.
// The page grows out of a measured main icon; the chat overlay must not appear
// on this path, and both hubs must keep their return route.
const hubBlock = /export const hubMorph = \{([\s\S]*?)\} as const;/.exec(motionSource);
const hubTokens = new Map();
for (const match of (hubBlock?.[1] ?? '').matchAll(/([A-Za-z_$][\w$]*)\s*:\s*(\d+(?:\.\d+)?)/g)) {
  hubTokens.set(match[1], Number(match[2]));
}
for (const key of [
  'margin', 'lift', 'bow', 'scale', 'recedeScale', 'recedeRise', 'recedeOpacity',
  'veil', 'growStart', 'growSpan', 'pageRadius', 'handoffStart', 'handoffEnd',
  'fanStart', 'fanStep', 'fanSpan', 'fanTravel', 'fanScale', 'recedeStart', 'recedeSpan',
]) {
  if (!hubTokens.has(key)) {
    violations.push({ file: 'app/src/theme/motion.ts', line: 0, rule: '8', detail: `hubMorph.${key} is missing` });
  }
}
const hubRange = (key, min, max, expected) => {
  const value = hubTokens.get(key);
  if (value === undefined) return;
  if (value < min || value > max) {
    violations.push({
      file: 'app/src/theme/motion.ts',
      line: 0,
      rule: '8',
      detail: `hubMorph.${key} is ${value}; keep it near ${expected} (${min}-${max})`,
    });
  }
};
hubRange('margin', 16, 24, 20);
hubRange('lift', 28, 32, 30);
hubRange('scale', 1.28, 1.4, 1.32);
hubRange('recedeScale', 0.8, 0.88, 0.84);
hubRange('recedeRise', 18, 22, 20);
hubRange('recedeOpacity', 0.08, 0.16, 0.12);
hubRange('veil', 0.42, 0.62, 0.52);
hubRange('growStart', 0.24, 0.36, 0.3);
hubRange('growSpan', 0.55, 0.7, 0.62);

if (!existsSync(morphPrimitivePath)) {
  violations.push({
    file: 'app/src/components/motion/MorphTransition.tsx',
    line: 0,
    rule: '8',
    detail: 'hub morph primitive is missing',
  });
} else {
  const hubText = stripComments(readFileSync(morphPrimitivePath, 'utf8'));
  const hubRelative = relative(repoRoot, morphPrimitivePath).split('\\').join('/');
  for (const [pattern, detail] of [
    [/forwardHub/, 'forwardHub must exist for the immediate hub start'],
    [/export function MorphHubHost/, 'MorphHubHost must exist for the page growth host'],
    [/export function useMorphAnchor/, 'useMorphAnchor must publish the measured main icon'],
    [/export function useZoneMotion/, 'useZoneMotion must drive selected/receding zones'],
    [/export function useMorphVeil/, 'useMorphVeil must drive the cloud veil'],
    [/kindSync\.value !== 'hub'/, 'zone styles must stay identity outside hub morphs (gate on the sharedValue, not a React state closure)'],
    [/hubMorph\.growStart/, 'page growth must start from hubMorph.growStart'],
    [/hubMorph\.recedeScale/, 'receding zones must use hubMorph.recedeScale'],
  ]) {
    if (!pattern.test(hubText)) {
      violations.push({ file: hubRelative, line: 0, rule: '8', detail });
    }
  }
}

const appPath = resolve(repoRoot, 'app/App.tsx');
const appText = existsSync(appPath) ? stripComments(readFileSync(appPath, 'utf8')) : '';
for (const [pattern, detail] of [
  [/forwardHub\s*\(\s*nextScreen\s*\)/, 'navigate() must call forwardHub for the hubs'],
  [/nextScreen === 'life'\s*\|\|\s*nextScreen === 'now'/, 'both life and now must start a hub morph'],
  [/morph\.hubScreen === 'life'/, 'life hub must stay mounted through its return morph'],
  [/morph\.hubScreen === 'now'/, 'now hub must stay mounted through its return morph'],
  [/morphing && morph\.kind === 'chat'/, 'the chat composer overlay must be gated to chat morphs'],
]) {
  if (!pattern.test(appText)) {
    violations.push({ file: 'app/App.tsx', line: 0, rule: '8', detail });
  }
}
if (!/<MorphHubHost[\s\S]*?zoneKey="life"/.test(appText) || !/<MorphHubHost[\s\S]*?zoneKey="now"/.test(appText)) {
  violations.push({
    file: 'app/App.tsx',
    line: 0,
    rule: '8',
    detail: 'life and now must both render inside a MorphHubHost',
  });
}

// The hub leg shares `morph`'s timeline: forward is lead+flow, and the reverse
// is the same two segments mirrored, so both legs measure the same window.
const hubTimeline = /export const morph = \{([\s\S]*?)\} as const;/.exec(motionSource);
const hubTimingTokens = new Map();
for (const match of (hubTimeline?.[1] ?? '').matchAll(/([A-Za-z_$][\w$]*)\s*:\s*(\d+(?:\.\d+)?)/g)) {
  hubTimingTokens.set(match[1], Number(match[2]));
}
const hubForwardMs = (hubTimingTokens.get('lead') ?? 0) + (hubTimingTokens.get('flow') ?? 0);
if (hubForwardMs < 900 || hubForwardMs > 1100) {
  violations.push({
    file: 'app/src/theme/motion.ts',
    line: 0,
    rule: '8',
    detail: `hub forward leg is ${hubForwardMs}ms; keep it in 900-1100ms`,
  });
}
// The mirrored reverse leg is wiring (flowMirrorEasing/leadMirrorEasing in the
// controller, checked by rule 5), never its own close/return tokens.
if (!hubTimingTokens.has('flow') || hubTimingTokens.has('close') || hubTimingTokens.has('return')) {
  violations.push({
    file: 'app/src/theme/motion.ts',
    line: 0,
    rule: '8',
    detail: 'hub reverse leg must mirror lead+flow; close/return tokens are the old design',
  });
}

console.log(
  `motion audit: ${walk(motionDir).length} primitive file(s), ${pageFiles.length} page file(s), ` +
  `${pageDriverCount} looping driver(s) across pages, ${violations.length} violation(s)`,
);for (const note of notes) console.log(`  note: ${note}`);
for (const violation of violations) {
  console.log(`  VIOLATION [rule ${violation.rule}] ${violation.file}:${violation.line} ${violation.detail}`);
}
if (violations.length) {
  console.error(`\nmotion audit failed: ${violations.length} violation(s)`);
  process.exitCode = 1;
}
