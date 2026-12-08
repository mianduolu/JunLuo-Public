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
// one of the three flat surfaces. Exemptions follow SKY_DECISIONS.md §二 决定 5:
// reader-paper (co-reading reader), phone-native-chat (native lock projection),
// theater-fullscreen (full screen modal), night-page (today-timeline / body).
const EXCEPTIONS = new Map([
  ['HomeScreen.tsx', 'sky: full root sky (AppSkyLayer) is the shared background'],
  ['ChatScreen.tsx', 'sky: full root sky; phone-native-chat is a registered exemption'],
  ['FocusScreen.tsx', 'sky: full root sky'],
  ['CoReadingScreen.tsx', 'sky shelf + reader-paper exemption (ReadingReaderView uses theme.page)'],
  ['TodayTimelineScreen.tsx', 'night-page exception: opaque pageNight, no sky scrim'],
  ['PeriodScreen.tsx', 'sky: full root sky; period body-data sub-view uses the body night page'],
  ['BodyScreen.tsx', 'night-page exception: body data paints its own opaque pageNight'],
  ['TheaterScreen.tsx', 'sky: full root sky; theater-fullscreen modal is exempt'],
  ['ShiyingScreen.tsx', 'sky: full root sky; palette follows live sky readability'],
  ['BodySignalActivityScreen.tsx', 'delegates to BodySignalActivityView'],
  ['BodySignalSleepScreen.tsx', 'delegates to BodySignalSleepView'],
  ['ScheduleScreen.tsx', 'root surface declared in schedule/ScheduleScreen.styles.ts'],
  ['GoalManagerScreen.tsx', 'embedded schedule panel, not a routed page'],
  ['HabitManagerScreen.tsx', 'embedded schedule panel, not a routed page'],
  ['WeekReviewScreen.tsx', 'embedded schedule panel, not a routed page'],
]);

// Registered sky pages (src/theme/skyPages.ts) may declare a transparent root
// and paint "top sky + SkyScrim" instead of one of the three solid surfaces.
// Until the page migration (S3–S5) these files still declare page tokens, which
// remains accepted; after migration the transparent root is the valid form.
const SKY_TRANSPARENT_ROOTS = new Set([
  'HomeScreen.tsx', 'ChatScreen.tsx', 'FocusScreen.tsx', 'CoReadingScreen.tsx',
  'MemoryScreen.tsx', 'MemoryDuplicateCleanupScreen.tsx', 'MemoryBrowserScreen.tsx',
  'ExpenseScreen.tsx', 'LetterScreen.tsx', 'FavoritesScreen.tsx', 'ScheduleScreen.tsx',
  'AssistantDiaryScreen.tsx', 'SocialDraftBoxScreen.tsx', 'SettingsScreen.tsx',
  'DeviceSyncSettingsScreen.tsx', 'ToolSettingsScreen.tsx', 'AppearanceSettingsScreen.tsx',
  'AiSettingsScreen.tsx', 'PromptDiagnosticsScreen.tsx', 'VoiceCallSettingsScreen.tsx',
  'CameraPerceptionSettingsScreen.tsx', 'CameraObservationHistoryScreen.tsx',
  'NearbyWorldSettingsScreen.tsx', 'BodySignalScreen.tsx', 'BodySignalActivityScreen.tsx',
  'BodySignalSleepScreen.tsx', 'BackupScreen.tsx', 'SecretPackageScreen.tsx',
  'PeriodScreen.tsx', 'TheaterScreen.tsx', 'ShiyingScreen.tsx',
  'LifeHubScreen.tsx', 'NowHubScreen.tsx',
]);

const TRANSPARENT_ROOT = /backgroundColor\s*:\s*['"]transparent['"]/;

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
const transparentRoots = [];
for (const path of files) {
  const name = path.split(/[\\/]/).pop();
  const text = readFileSync(resolve(repoRoot, path), 'utf8');
  if (EXCEPTIONS.has(name)) continue;
  const usesPageToken = /colors\.page(?:Light|Warm|Night)/.test(text);
  const root = /\b(?:page|root|screen|pageRoot)\s*:\s*\{([^}]*)\}/.exec(text);
  const allowsTransparent = SKY_TRANSPARENT_ROOTS.has(name);
  const isTransparentRoot = Boolean(root && TRANSPARENT_ROOT.test(root[1]));
  if (!usesPageToken) {
    if (allowsTransparent && isTransparentRoot) {
      transparentRoots.push(`${name} (transparent + SkyScrim)`);
      continue;
    }
    offenders.push(`${name} (no pageLight/pageWarm/pageNight, not a registered transparent sky root)`);
    continue;
  }
  // The root style (`page`, `root`, `screen` or `pageRoot`) must carry the token,
  // or be an explicitly transparent registered sky root after migration.
  if (!root) missingRoot.push(`${name} (no root style object)`);
  else if (!/backgroundColor\s*:\s*colors\.page(?:Light|Warm|Night)/.test(root[1])) {
    if (allowsTransparent && isTransparentRoot) {
      transparentRoots.push(`${name} (transparent + SkyScrim)`);
    } else {
      offenders.push(`${name} (root style has no page surface)`);
    }
  }
}

if (missingRoot.length) {
  console.log(`WARN unparsed root styles: ${missingRoot.join(', ')}`);
}
if (offenders.length) {
  console.error(`page-surface audit failed:\n- ${offenders.join('\n- ')}`);
  process.exitCode = 1;
} else {
  console.log(`page-surface audit: ${files.length - EXCEPTIONS.size} screens on pageLight/pageWarm/pageNight; ${transparentRoots.length} transparent sky roots; ${EXCEPTIONS.size} registered exceptions`);
  console.log('  global mode exception: image-background (BackgroundPreferences mode="image") follows the root AppSkyLayer image');
  for (const name of transparentRoots) console.log(`  transparent ${name}`);
  for (const [name, reason] of EXCEPTIONS) console.log(`  exception ${name.padEnd(32)} ${reason}`);
}
