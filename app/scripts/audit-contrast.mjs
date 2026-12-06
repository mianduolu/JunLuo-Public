#!/usr/bin/env node
// Contrast audit for the unified surfaces (DESIGN_LANGUAGE.md 2.4).
// - Checks the semantic text/background token pairs.
// - Checks that migrated screens do not reintroduce faint placeholders or
//   whole-button opacity for disabled states.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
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
  console.log(`contrast audit: ${pairs.length} token pairs pass; lowest ${worst.label} ${worst.ratio.toFixed(2)}:1; ${audited.length} migrated files clean`);
}
