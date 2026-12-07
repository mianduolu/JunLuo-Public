#!/usr/bin/env node
// Page-surface audit: every screen root must declare one of the three allowed
// page surfaces (DESIGN_LANGUAGE.md 2.1 / 6). Registered exceptions are pages
// that paint a sky/immersive background through BackgroundSurface instead.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appDir, '..');

// Sky / immersive / delegated roots. Each entry documents why the root is not
// one of the three flat surfaces.
const EXCEPTIONS = new Map([
  ['HomeScreen.tsx', 'sky background (BackgroundSurface)'],
  ['ChatScreen.tsx', 'sky background (BackgroundSurface)'],
  ['FocusScreen.tsx', 'sky background (BackgroundSurface)'],
  ['CoReadingScreen.tsx', 'registered immersive root exception'],
  ['TodayTimelineScreen.tsx', 'sky background (BackgroundSurface)'],
  ['PeriodScreen.tsx', 'sky background (BackgroundSurface) with body-data night panels'],
  ['BodyScreen.tsx', 'sky background (BackgroundSurface); body data paints its own night page'],
  ['TheaterScreen.tsx', 'sky background (BackgroundSurface); theater content is transparent'],
  ['ShiyingScreen.tsx', 'sky background (BackgroundSurface); palette follows live sky readability'],
  ['BodySignalActivityScreen.tsx', 'delegates to BodySignalActivityView'],
  ['BodySignalSleepScreen.tsx', 'delegates to BodySignalSleepView'],
  ['ScheduleScreen.tsx', 'root surface declared in schedule/ScheduleScreen.styles.ts'],
  ['GoalManagerScreen.tsx', 'embedded schedule panel, not a routed page'],
  ['HabitManagerScreen.tsx', 'embedded schedule panel, not a routed page'],
  ['WeekReviewScreen.tsx', 'embedded schedule panel, not a routed page'],
]);

const walk = (dir) => {
  const out = [];
  for (const name of readdirSync(resolve(repoRoot, dir))) {
    const p = join(dir, name);
    if (statSync(resolve(repoRoot, p)).isDirectory()) out.push(...walk(p));
    else if (p.endsWith('.tsx')) out.push(p);
  }
  return out;
};

const files = walk('app/src/screens').filter((p) => {
  const text = readFileSync(resolve(repoRoot, p), 'utf8');
  return /export (?:function|const) \w+Screen/.test(text);
});

const offenders = [];
const missingRoot = [];
for (const path of files) {
  const name = path.split(/[\\/]/).pop();
  const text = readFileSync(resolve(repoRoot, path), 'utf8');
  if (EXCEPTIONS.has(name)) continue;
  const usesPageToken = /colors\.page(?:Light|Warm|Night)/.test(text);
  if (!usesPageToken) {
    offenders.push(`${name} (no pageLight/pageWarm/pageNight)`);
    continue;
  }
  // The root style (`page`, `root`, `screen` or `pageRoot`) must carry the token.
  const root = /\b(?:page|root|screen|pageRoot)\s*:\s*\{([^}]*)\}/.exec(text);
  if (!root) missingRoot.push(`${name} (no root style object)`);
  else if (!/backgroundColor\s*:\s*colors\.page(?:Light|Warm|Night)/.test(root[1])) {
    offenders.push(`${name} (root style has no page surface)`);
  }
}

if (missingRoot.length) {
  console.log(`WARN unparsed root styles: ${missingRoot.join(', ')}`);
}
if (offenders.length) {
  console.error(`page-surface audit failed:\n- ${offenders.join('\n- ')}`);
  process.exitCode = 1;
} else {
  console.log(`page-surface audit: ${files.length - EXCEPTIONS.size} screens on pageLight/pageWarm/pageNight; ${EXCEPTIONS.size} registered exceptions`);
  for (const [name, reason] of EXCEPTIONS) console.log(`  exception ${name.padEnd(32)} ${reason}`);
}
