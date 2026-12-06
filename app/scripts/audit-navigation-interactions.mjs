#!/usr/bin/env node
// Inventory navigation calls, screen render branches and UI transition entry points.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(path)) out.push(path);
  }
  return out;
}
const files = walk(join(appDir, 'src')).concat([join(appDir, 'App.tsx'), join(appDir, 'index.ts')]);

const literal = /\bnavigate\(\s*'([a-z0-9-]+)'\s*\)/g;
const dynamic = /\bnavigate\(\s*([a-zA-Z_$][\w$.]*)\s*\)/g;
const branches = /\bscreen\s*===\s*'([a-z0-9-]+)'/g;
const screenUnion = /export type ScreenName =([\s\S]*?);/;
const navTypes = readFileSync(join(appDir, 'src/types/navigation.ts'), 'utf8');

const byFile = new Map();
const targets = new Map();
const dynamicSites = [];
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const rel = relative(appDir, file).replace(/\\/g, '/');
  for (const m of text.matchAll(literal)) {
    if (!byFile.has(rel)) byFile.set(rel, []);
    byFile.get(rel).push({ target: m[1], line: text.slice(0, m.index).split('\n').length });
    targets.set(m[1], (targets.get(m[1]) || 0) + 1);
  }
  for (const m of text.matchAll(dynamic)) {
    if (['true', 'false', 'null'].includes(m[1])) continue;
    dynamicSites.push({ file: rel, line: text.slice(0, m.index).split('\n').length, arg: m[1] });
  }
}

const appText = readFileSync(join(appDir, 'App.tsx'), 'utf8');
const rendered = [...new Set([...appText.matchAll(branches)].map(m => m[1]))].sort();
const unionText = navTypes.match(screenUnion)?.[1] ?? '';
const declared = [...unionText.matchAll(/'([a-z0-9-]+)'/g)].map(m => m[1]);

const transitionHooks = new Map();
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const rel = relative(appDir, file).replace(/\\/g, '/');
  const count = (text.match(/set[A-Z][\w]*(?:Visible|Open|Sheet|Modal|Expanded)\s*\(/g) || []).length;
  if (count) transitionHooks.set(rel, count);
}

console.log('SUMMARY');
console.log('  declared screens:', declared.length);
console.log('  rendered branches:', rendered.length);
console.log('  literal navigate calls:', [...byFile.values()].reduce((n, a) => n + a.length, 0));
console.log('  literal targets:', targets.size);
console.log('  dynamic navigate sites:', dynamicSites.length);
console.log('\nLITERAL NAVIGATE BY SOURCE FILE');
for (const [file, calls] of [...byFile.entries()].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`  ${String(calls.length).padStart(3)} ${file}`);
}
console.log('\nTARGET FREQUENCY');
for (const [target, count] of [...targets.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(count).padStart(3)} ${target}`);
}
console.log('\nDYNAMIC NAVIGATE SITES');
for (const site of dynamicSites) console.log(`  ${site.file}:${site.line}  navigate(${site.arg})`);
console.log('\nRENDERED SCREENS');
console.log('  ' + rendered.join(', '));
console.log('\nUI TRANSITION STATE TOGGLES (top 25 files)');
for (const [file, count] of [...transitionHooks.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) {
  console.log(`  ${String(count).padStart(3)} ${file}`);
}
