#!/usr/bin/env node
// Header audit: sub-page headers must be the shared AppHeader (or a registered
// variant). Custom header implementations are reported as exceptions.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appDir, '..');

// Registered exceptions. A routed screen may only be here if it is an
// immersive screen with its own top chrome (chat/home/focus) or delegates.
const SCREEN_EXCEPTIONS = new Map([
  ['HomeScreen.tsx', 'home greeting chrome (registered immersive exception)'],
  ['ChatScreen.tsx', 'chat app bar is the registered exception'],
  ['FocusScreen.tsx', 'focus immersive chrome'],
  ['BodySignalActivityScreen.tsx', 'delegates to BodySignalActivityView (AppHeader)'],
  ['BodySignalSleepScreen.tsx', 'delegates to BodySignalSleepView (AppHeader)'],
  ['CoReadingScreen.tsx', 'delegates to ReadingLibraryView (AppHeader)'],
  ['BodyScreen.tsx', 'delegates to BodyDataFeature (AppHeader)'],
  ['TheaterScreen.tsx', 'delegates to TheaterFeature (custom immersive chrome, registered)'],
  ['ShiyingScreen.tsx', 'delegates to ShiyingFeature (AppHeader)'],
]);

// Non-screen components that own a page-level header. They must either use
// AppHeader or be listed here with a migration note.
const COMPONENT_HEADERS = [
  { path: 'app/src/bodySignal/BodyDataFeature.tsx', status: 'AppHeader', note: 'body-data night header' },
  { path: 'app/src/posts/BaiyunPostsPanel.tsx', status: 'AppHeader', note: 'correspondence feed' },
  { path: 'app/src/chat/ChatDrawer.tsx', status: 'drawer', note: 'drawer panel, not a page header' },
];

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
let covered = 0;
for (const path of files) {
  const name = path.split(/[\\/]/).pop();
  if (SCREEN_EXCEPTIONS.has(name)) continue;
  const text = readFileSync(resolve(repoRoot, path), 'utf8');
  if (text.includes('<AppHeader')) {
    covered++;
    continue;
  }
  offenders.push(`${name} (no <AppHeader>, not registered)`);
}

const componentLines = [];
for (const entry of COMPONENT_HEADERS) {
  const text = readFileSync(resolve(repoRoot, entry.path), 'utf8');
  const usesHeader = text.includes('<AppHeader');
  if (!usesHeader && entry.status !== 'drawer' && !entry.status.startsWith('P')) {
    offenders.push(`${entry.path} (custom header, not registered)`);
  }
  componentLines.push(`${entry.path.split('/').pop().padEnd(28)} ${usesHeader ? 'AppHeader' : entry.status} — ${entry.note}`);
}

if (offenders.length) {
  console.error(`header-variant audit failed:\n- ${offenders.join('\n- ')}`);
  process.exitCode = 1;
} else {
  console.log(`header-variant audit: ${covered}/${files.length - SCREEN_EXCEPTIONS.size} routed sub screens use AppHeader; ${SCREEN_EXCEPTIONS.size} registered exceptions`);
  for (const [name, reason] of SCREEN_EXCEPTIONS) console.log(`  exception ${name.padEnd(30)} ${reason}`);
  for (const line of componentLines) console.log(`  component ${line}`);
}
