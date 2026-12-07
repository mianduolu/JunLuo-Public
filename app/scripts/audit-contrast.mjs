#!/usr/bin/env node
// Contrast audit for the unified surfaces (DESIGN_LANGUAGE.md 2.4).
// - Checks the semantic text/background token pairs.
// - Checks that migrated screens do not reintroduce faint placeholders or
//   whole-button opacity for disabled states.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appDir, '..');
const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');

const colorsSource = read('app/src/theme/colors.ts');
const token = (name) => {
  const match = new RegExp(`${name}:\\s*'([^']+)'`).exec(colorsSource);
  if (!match) throw new Error(`missing token colors.${name}`);
  return match[1];
};

function parseColor(value) {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const rgba = /^rgba?\(([^)]+)\)$/.exec(value);
  if (rgba) {
    const parts = rgba[1].split(',').map((part) => Number(part.trim()));
    return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
  }
  throw new Error(`unsupported color ${value}`);
}

function composite(fg, bg) {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
  };
}

function luminance({ r, g, b }) {
  const channel = (value) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(foreground, background) {
  const bg = parseColor(background);
  const fg = composite(parseColor(foreground), bg);
  const light = Math.max(luminance(fg), luminance(bg));
  const dark = Math.min(luminance(fg), luminance(bg));
  return (light + 0.05) / (dark + 0.05);
}

const pairs = [
  ['text', 'pageLight', 4.5], ['text', 'pageWarm', 4.5],
  ['textSecondary', 'pageLight', 4.5], ['textSecondary', 'pageWarm', 4.5],
  ['placeholder', '#FFFFFF', 4.5], ['placeholder', 'pageLight', 4.5], ['placeholder', 'pageWarm', 4.5],
  ['disabledText', 'disabledSurface', 3],
  ['surfaceStrong', 'pageNight', 4.5], ['nightTextMuted', 'pageNight', 4.5],
  ['actionPrimary', 'pageNight', 4.5],
  // Coral ink for text / outline / underline on light surfaces (DESIGN_LANGUAGE.md 2.3).
  ['actionPrimaryInk', '#FFFFFF', 4.5], ['actionPrimaryInk', 'pageLight', 4.5],
  ['actionPrimaryInk', 'pageWarm', 4.5], ['actionPrimaryInk', 'primarySoft', 4.5],
];

const failures = [];
for (const [fgName, bgName, threshold] of pairs) {
  const fg = token(fgName);
  const bg = bgName === '#FFFFFF' ? '#FFFFFF' : token(bgName);
  const ratio = contrast(fg, bg);
  if (ratio < threshold) failures.push(`${fgName} on ${bgName}: ${ratio.toFixed(2)}:1 < ${threshold}:1`);
}

// Migrated screens must use the shared placeholder token and must not dim an
// entire button (which also dims its label below the 3:1 disabled threshold).
const audited = [
  'app/src/screens/AppearanceSettingsScreen.tsx',
  'app/src/screens/MemoryDuplicateCleanupScreen.tsx',
  'app/src/screens/MemoryScreen.tsx',
  'app/src/screens/ExpenseScreen.tsx',
  'app/src/screens/FavoritesScreen.tsx',
  'app/src/screens/BodySignalScreen.tsx',
  'app/src/bodySignal/BodyDataFeature.tsx',
  'app/src/bodySignal/BodySignalSummaryCard.tsx',
  'app/src/bodySignal/BodySignalActivityView.tsx',
  'app/src/bodySignal/BodySignalSleepView.tsx',
  'app/src/bodySignal/SleepHeartRateSection.tsx',
  'app/src/screens/MemoryBrowserScreen.tsx',
  'app/src/screens/TodayTimelineScreen.tsx',
  'app/src/screens/VoiceCallSettingsScreen.tsx',
  'app/src/screens/LetterScreen.tsx',
];

for (const path of audited) {
  const text = read(path);
  for (const match of text.matchAll(/placeholderTextColor="([^"]+)"/g)) {
    failures.push(`${path}: literal placeholder ${match[1]} (use colors.placeholder)`);
  }
  const disabledBlocks = text.matchAll(/\b\w*[Dd]isabled\w*\s*:\s*\{([^}]*)\}/g);
  for (const block of disabledBlocks) {
    const opacity = /opacity:\s*(0?\.\d+)/.exec(block[1]);
    if (opacity && Number(opacity[1]) < 0.6) {
      failures.push(`${path}: disabled style uses opacity ${opacity[1]} (dims the label)`);
    }
  }
}

// ---------------------------------------------------------------------------
// readableOn contract (DESIGN_LANGUAGE.md 2.4).
//
// Every token that is used as a solid fill must have a candidate text colour
// (#384052 or #FFFFFF) at 4.5:1. Page styles must not hard-code white on a
// fill when the other candidate wins.
// ---------------------------------------------------------------------------

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

function readableOnColor(fill) {
  const candidates = [token('text'), token('onPrimary')];
  return candidates
    .map((color) => ({ color, ratio: contrast(color, fill) }))
    .sort((left, right) => right.ratio - left.ratio)[0];
}

function resolveFill(expr) {
  const value = expr.trim();
  const tokenMatch = /^colors\.([A-Za-z_$][\w$]*)$/.exec(value);
  if (tokenMatch) {
    try {
      const resolved = token(tokenMatch[1]);
      return /^#[0-9a-f]{6}$/i.test(resolved) ? resolved : null;
    } catch {
      return null;
    }
  }
  const literal = /^'#([0-9a-f]{6})'$/i.exec(value);
  return literal ? `#${literal[1]}` : null;
}

function styleBlocks(text) {
  const blocks = [];
  const pattern = /\b([A-Za-z_$][\w$]*)\s*:\s*\{/g;
  for (const match of text.matchAll(pattern)) {
    let index = match.index + match[0].length - 1;
    let depth = 0;
    for (; index < text.length; index += 1) {
      const char = text[index];
      if (char === "'" || char === '"' || char === '`') {
        const quote = char;
        index += 1;
        while (index < text.length && text[index] !== quote) {
          if (text[index] === '\\') index += 1;
          index += 1;
        }
        continue;
      }
      if (char === '{') depth += 1;
      else if (char === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    blocks.push({
      name: match[1],
      line: text.slice(0, match.index).split('\n').length,
      body: text.slice(match.index + match[0].length, index),
    });
  }
  return blocks;
}

function styleProperty(body, key) {
  const match = new RegExp(`\\b${key}\\s*:\\s*([^,\\n}]+)`).exec(body);
  return match ? match[1].trim() : null;
}

const WHITE_TEXT = /^(?:colors\.onPrimary|'#(?:FFFFFF|ffffff|fff|FFF)')$/;
const SUFFIX_WORDS = new Set([
  'button', 'chip', 'badge', 'tab', 'cell', 'pill', 'action', 'primary',
  'save', 'confirm', 'row', 'item', 'control', 'done', 'check',
]);

function normalizeStyleName(name) {
  return name
    .replace(/(Text|Label|Title|Value|Hint|Icon|Badge|Number|Name)$/, '')
    .replace(/(Active|Selected|Pressed|Disabled)$/, '')
    .toLowerCase();
}

function relatedNames(textName, fillName) {
  const text = normalizeStyleName(textName);
  const fill = normalizeStyleName(fillName);
  if (!text || !fill) return false;
  if (text === fill) return true;
  if (fill.startsWith(text)) return SUFFIX_WORDS.has(fill.slice(text.length));
  if (text.startsWith(fill)) return SUFFIX_WORDS.has(text.slice(fill.length));
  return false;
}

const sourceFiles = walk(resolve(appDir, 'src'));
const fillTokens = new Map();
for (const file of sourceFiles) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(/backgroundColor\s*:\s*colors\.([A-Za-z_$][\w$]*)/g)) {
    if (!fillTokens.has(match[1])) {
      try {
        const value = token(match[1]);
        if (/^#[0-9a-f]{6}$/i.test(value)) fillTokens.set(match[1], value);
      } catch {
        // Not a colours token; ignore.
      }
    }
  }
}

const lowFillTokens = [];
for (const [name, value] of fillTokens) {
  const pick = readableOnColor(value);
  if (pick.ratio < 4.5) {
    lowFillTokens.push(`${name} (${value}) best ${pick.color} ${pick.ratio.toFixed(2)}:1`);
    failures.push(`fill token ${name} (${value}) cannot reach 4.5:1 with colors.text/onPrimary`);
  }
}

const contract = [
  ['actionPrimary', 'text'],
  ['actionInfo', 'text'],
  ['actionSuccess', 'text'],
  ['actionDangerSoft', 'text'],
  ['primarySoft', 'text'],
  ['success', 'text'],
  ['pageNight', 'onPrimary'],
  ['ink', 'onPrimary'],
];
for (const [fillName, expected] of contract) {
  const pick = readableOnColor(token(fillName));
  if (pick.color !== token(expected)) {
    failures.push(`readableOn(${fillName}) picked ${pick.color}, expected ${token(expected)}`);
  }
}

const styleExceptions = new Set([
  // Always rendered together with the sky-aware style from homeReadability.
  'app/src/screens/FocusScreen.tsx#timer',
]);
let filledTextChecks = 0;
const lowLiteralFills = [];

for (const file of sourceFiles) {
  const relativePath = relative(repoRoot, file).split('\\').join('/');
  const blocks = styleBlocks(readFileSync(file, 'utf8'));
  const fills = blocks
    .map((block) => {
      const background = styleProperty(block.body, 'backgroundColor');
      if (!background) return null;
      const value = resolveFill(background);
      return value ? { name: block.name, value } : null;
    })
    .filter(Boolean);

  for (const block of blocks) {
    const background = styleProperty(block.body, 'backgroundColor');
    const color = styleProperty(block.body, 'color');
    if (!background || !color || !WHITE_TEXT.test(color)) continue;
    const fill = resolveFill(background);
    if (!fill) continue;
    filledTextChecks += 1;
    const pick = readableOnColor(fill);
    if (pick.ratio < 4.5) lowLiteralFills.push(`${relativePath}#${block.name} ${fill} ${pick.ratio.toFixed(2)}:1`);
    if (pick.color !== token('onPrimary') && !styleExceptions.has(`${relativePath}#${block.name}`)) {
      failures.push(`${relativePath}:${block.line} ${block.name}: white text on ${fill} (readableOn picks ${pick.color} ${pick.ratio.toFixed(2)}:1)`);
    }
  }

  for (const block of blocks) {
    const color = styleProperty(block.body, 'color');
    if (!color || !WHITE_TEXT.test(color)) continue;
    if (styleProperty(block.body, 'backgroundColor')) continue;
    for (const fill of fills) {
      if (!relatedNames(block.name, fill.name)) continue;
      filledTextChecks += 1;
      const pick = readableOnColor(fill.value);
      if (pick.ratio < 4.5) lowLiteralFills.push(`${relativePath}#${block.name} ${fill.value} ${pick.ratio.toFixed(2)}:1`);
      if (pick.color !== token('onPrimary') && !styleExceptions.has(`${relativePath}#${block.name}`)) {
        failures.push(`${relativePath}:${block.line} ${block.name}: white text paired with ${fill.name} ${fill.value} (readableOn picks ${pick.color} ${pick.ratio.toFixed(2)}:1)`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Coral text on light surfaces (DESIGN_LANGUAGE.md 2.3 / 2.4).
//
// `colors.actionPrimary` is a fill colour. As text / icon / underline it is
// only ~2:1 on light pages, so light surfaces must use `actionPrimaryInk`.
// Known night surfaces keep the lighter coral, because it is legible on dark.
// ---------------------------------------------------------------------------
const CORAL_LITERALS = new Set(['#FF9A8B', '#FFA18A', '#EE8D7D', '#C96E63', '#FF8A78']);
const KNOWN_EXCEPTIONS = new Map([
  ['app/src/bodySignal/BodyDataFeature.tsx#link', 'night surface: coral link on pageNight'],
  ['app/src/bodySignal/BodySignalActivityView.tsx#linkText', 'night surface: coral link on pageNight'],
  ['app/src/bodySignal/BodySignalSleepView.tsx#link', 'night surface: coral link on pageNight'],
  ['app/src/bodySignal/BodySignalSummaryCard.tsx#kicker', 'night surface: coral kicker on pageNight'],
  ['app/src/bodySignal/SleepHeartRateSection.tsx#link', 'night surface: coral link on pageNight'],
  ['app/src/screens/TodayTimelineScreen.tsx#notePlace', 'night surface: coral note label on pageNight'],
  ['app/src/screens/TodayTimelineScreen.tsx#noteTime', 'night surface: coral note time on pageNight'],
]);

function coralTextValue(value) {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed === 'colors.actionPrimary') return 'colors.actionPrimary';
  const literal = /^'#([0-9a-f]{6})'$/i.exec(trimmed);
  if (literal && CORAL_LITERALS.has(`#${literal[1].toUpperCase()}`)) return `#${literal[1].toUpperCase()}`;
  return null;
}

let lightCoralChecks = 0;
const usedExceptions = new Set();
for (const file of sourceFiles) {
  const relativePath = relative(repoRoot, file).split('\\').join('/');
  for (const block of styleBlocks(readFileSync(file, 'utf8'))) {
    const color = coralTextValue(styleProperty(block.body, 'color'));
    const underline = coralTextValue(styleProperty(block.body, 'textDecorationColor'));
    if (!color && !underline) continue;
    lightCoralChecks += 1;
    const key = `${relativePath}#${block.name}`;
    if (KNOWN_EXCEPTIONS.has(key)) {
      usedExceptions.add(key);
      continue;
    }
    const value = color ?? underline;
    failures.push(`${relativePath}:${block.line} ${block.name}: coral text ${value} on a light surface (use colors.actionPrimaryInk)`);
  }
}
for (const key of KNOWN_EXCEPTIONS.keys()) {
  if (!usedExceptions.has(key)) failures.push(`stale KNOWN_EXCEPTIONS entry: ${key}`);
}

if (failures.length) {
  console.error(`contrast audit failed:\n- ${failures.join('\n- ')}`);
  process.exitCode = 1;
} else {
  const worst = pairs
    .map(([fgName, bgName]) => {
      const bg = bgName === '#FFFFFF' ? '#FFFFFF' : token(bgName);
      return { label: `${fgName}/${bgName}`, ratio: contrast(token(fgName), bg) };
    })
    .sort((left, right) => left.ratio - right.ratio)[0];
  console.log(`contrast audit: ${pairs.length} token pairs pass; ${fillTokens.size} fill tokens readable; ${filledTextChecks} filled-text styles checked; ${lightCoralChecks} coral text styles checked (${usedExceptions.size} documented night exceptions); lowest ${worst.label} ${worst.ratio.toFixed(2)}:1; ${audited.length} migrated files clean`);
  if (lowLiteralFills.length) {
    console.log(`  note: ${lowLiteralFills.length} literal fill(s) have no 4.5:1 candidate; readableOn still picks the higher one:`);
    for (const row of [...new Set(lowLiteralFills)]) console.log(`    ${row}`);
  }
}
