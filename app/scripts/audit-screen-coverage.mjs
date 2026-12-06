#!/usr/bin/env node
// Direct filesystem audit: every screen component, its header style and raw hex count.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.tsx$/.test(path)) out.push(path);
  }
  return out;
}
const screens = walk(join(appDir, 'src/screens')).sort();
const rows = [];
for (const file of screens) {
  const text = readFileSync(file, 'utf8');
  // Only files that actually render a screen-ish root.
  if (!/export function \w+Screen|export const \w+Screen/.test(text)) continue;
  // Some screens delegate their header to a shared view component.
  const delegatesToHeader = ['BodySignalActivityView', 'BodySignalSleepView', 'ReadingLibraryView'];
  const delegates = delegatesToHeader.some(v => text.includes(v));
  const header = text.includes('<AppHeader') || delegates ? 'AppHeader(delegated)'
    : /styles\.header|styles\.boardHeader|styles\.topBar/.test(text) ? 'CUSTOM'
    : 'NONE';
  const surface = text.includes('colors.page') ? 'token'
    : /backgroundColor:\s*'#[0-9A-Fa-f]{6}'/.test(text) ? 'raw-hex' : 'n/a';
  const hex = (text.match(/#[0-9A-Fa-f]{6}/g) || []).length;
  rows.push({ file: relative(appDir, file).replace(/\\/g, '/').replace('app/src/screens/', ''), header, surface, hex });
}
console.log('file'.padEnd(42), 'header'.padEnd(10), 'surface'.padEnd(9), 'hex');
for (const r of rows) console.log(r.file.padEnd(42), r.header.padEnd(10), r.surface.padEnd(9), r.hex);
const EXCEPTIONS = ['ChatScreen.tsx', 'HomeScreen.tsx', 'FocusScreen.tsx'];
console.log('\nDocumented immersive/home exceptions:', EXCEPTIONS.join(', '));
console.log('\nTOTAL screen files:', rows.length);
const onHeader = rows.filter(r => r.header.startsWith('AppHeader'));
console.log('AppHeader (incl. delegated):', onHeader.length);
console.log('CUSTOM header:', rows.filter(r => r.header === 'CUSTOM').length);
console.log('NO header:', rows.filter(r => r.header === 'NONE').length);
console.log('\nCUSTOM/NONE files:');
for (const r of rows.filter(r => r.header !== 'AppHeader')) console.log(' ', r.file, `[${r.header}]`);
