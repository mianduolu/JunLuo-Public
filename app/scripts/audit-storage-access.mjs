#!/usr/bin/env node
// Static gate for direct storage access (DEVELOPMENT_PLAN W1-c).
//
// Background: 399 files under app/src issue storage reads/writes. Until the
// repository layer in src/data/ exists, this script freezes today's access
// counts per file so that new direct access is a conscious decision.
//
// What counts as direct access:
//   - AsyncStorage import from @react-native-async-storage/async-storage
//   - import of a sync `*StorageBridge` module, including bridges aliased to
//     `AsyncStorage` (a bridge still means the caller reads/writes storage)
//   - any `AsyncStorage|StorageBridge.getItem|setItem|removeItem|mergeItem|
//     multiGet|multiSet|multiRemove|getAllKeys|clear` call
//   - expo-sqlite import, `openDatabase` / `openDatabaseAsync`
//   - SQL executed through a database handle: `.prepareAsync|getAllAsync|
//     getFirstAsync|getEachAsync|runAsync|execAsync|withTransactionAsync|
//     withExclusiveTransactionAsync`
//   - the literal `RKStorage`
//
// Deliberately NOT counted (documented exceptions in STORAGE_MAP.md):
//   - expo-secure-store / src/storage/secretStore.ts (credentials)
//   - expo-file-system (large media, owned by backup/)
//
// Usage:
//   node scripts/audit-storage-access.mjs            # check against baseline
//   node scripts/audit-storage-access.mjs --write    # ratchet baseline down/up
//   node scripts/audit-storage-access.mjs --inventory  # Markdown table for STORAGE_MAP.md
//
// Exit code 1 when any file exceeds its baseline count or a new file appears.

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appDir, '..');
const srcDir = join(appDir, 'src');
const baselinePath = join(appDir, 'scripts/storage-access-baseline.json');

const AS_IMPORT = /from\s+['"]@react-native-async-storage\/async-storage['"]/g;
const AS_BRIDGE_IMPORT = /from\s+['"][^'"]*StorageBridge['"]/g;
const AS_CALL =
  /\b\w*(?:AsyncStorage|StorageBridge)\s*\.\s*(?:getItem|setItem|removeItem|mergeItem|multiGet|multiSet|multiRemove|getAllKeys|clear)\s*\(/g;
const SQL_IMPORT = /from\s+['"]expo-sqlite['"]/g;
const SQL_OPEN = /\bopenDatabase(?:Async)?\s*\(/g;
const SQL_CALL =
  /\.(?:prepareAsync|getAllAsync|getFirstAsync|getEachAsync|runAsync|execAsync|withTransactionAsync|withExclusiveTransactionAsync)\s*\(/g;
const RK_STORAGE = /RKStorage/g;

const KINDS = [
  ['async-storage', [AS_IMPORT, AS_BRIDGE_IMPORT, AS_CALL]],
  ['sqlite', [SQL_IMPORT, SQL_OPEN, SQL_CALL]],
  ['rk-storage', [RK_STORAGE]],
];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

// Blank out comments while keeping newlines and character offsets, so sample
// line numbers stay correct. `[^:]` keeps `https://` inside strings intact.
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (match, prefix) => prefix + ' '.repeat(match.length - prefix.length));
}

function countMatches(text, regex) {
  const matches = text.match(regex);
  return matches ? matches.length : 0;
}

function sampleLines(text, limit = 3) {
  const hits = [];
  for (const [, patterns] of KINDS) {
    for (const pattern of patterns) {
      pattern.lastIndex = 0;
      for (const match of text.matchAll(pattern)) {
        const start = text.lastIndexOf('\n', match.index) + 1;
        const end = text.indexOf('\n', match.index);
        hits.push({
          line: text.slice(0, start).split('\n').length,
          text: text.slice(start, end === -1 ? undefined : end).trim().slice(0, 100),
        });
      }
    }
  }
  hits.sort((a, b) => a.line - b.line);
  const seen = new Set();
  return hits.filter((hit) => (seen.has(hit.line) ? false : seen.add(hit.line))).slice(0, limit);
}

function scan() {
  const files = new Map();
  const kinds = { 'async-storage': 0, sqlite: 0, 'rk-storage': 0 };
  for (const absolute of walk(srcDir)) {
    const text = stripComments(readFileSync(absolute, 'utf8'));
    const perKind = KINDS.map(([name, patterns]) => [
      name,
      patterns.reduce((sum, pattern) => sum + countMatches(text, pattern), 0),
    ]);
    const total = perKind.reduce((sum, [, n]) => sum + n, 0);
    if (total === 0) continue;
    const key = relative(repoRoot, absolute).replace(/\\/g, '/');
    files.set(key, { total, kinds: Object.fromEntries(perKind), text });
    for (const [name, n] of perKind) kinds[name] += n;
  }
  return { files, kinds };
}

function totals(files) {
  let access = 0;
  for (const { total } of files.values()) access += total;
  return { files: files.size, access };
}

const { files, kinds } = scan();
const current = totals(files);
const write = process.argv.includes('--write');

// --- --inventory: regenerate the table in src/theme/STORAGE_MAP.md ---------

const DOMAIN_FOLDERS = {
  memory: ['memory'],
  chat: ['chat', 'letters'],
  schedule: ['schedule', 'focus'],
  expense: ['expense'],
  bodySignal: ['bodySignal', 'period'],
  sync: ['sync'],
  ai: ['ai', 'shiying', 'theater', 'proactive', 'runtime'],
  tools: ['tools'],
  settings: ['theme', 'navigation', 'types', 'hooks', 'utils', 'backgrounds', 'weather', 'fonts'],
};
const DOMAINS = ['memory', 'chat', 'schedule', 'expense', 'bodySignal', 'sync', 'ai', 'tools', 'settings', 'other'];

function domainOf(key) {
  const rel = key.replace(/^app\/src\//, '');
  const [top] = rel.split('/');
  const base = rel.split('/').pop();
  if (top === 'screens') {
    if (/Sleep|Schedule|Todo|Focus/.test(base)) return 'schedule';
    if (/Expense|Wallet/.test(base)) return 'expense';
    if (/Memory/.test(base)) return 'memory';
    if (/Chat/.test(base)) return 'chat';
    if (/Body|Period|Health/.test(base)) return 'bodySignal';
    if (/Tool/.test(base)) return 'tools';
    if (/Setting|Preference|Ai/.test(base)) return 'settings';
    return 'other';
  }
  for (const [domain, folders] of Object.entries(DOMAIN_FOLDERS)) {
    if (folders.includes(top)) return domain;
  }
  return 'other';
}

function roleOf(key) {
  const rel = key.replace(/^app\/src\//, '');
  const base = rel.split('/').pop();
  if (rel.startsWith('screens/') || /Screen\.tsx$/.test(base)) return 'page';
  if (base.endsWith('.tsx')) return 'component';
  if (/(Store|Storage)\.ts$/.test(base)) return 'store';
  if (/(Database|Schema|Sqlite|sqlite|Migration|Backup|backup|Apply|Capture|Port|Bridge|Derivation|Probe)\.ts$/.test(base)) return 'adapter';
  return 'module';
}
const ROLE_LABEL = { page: '页面', component: '组件', store: 'store', adapter: '适配', module: '模块' };

function printInventory() {
  const rows = [...files.entries()].map(([key, { total, kinds: perKind }]) => ({
    key,
    total,
    as: perKind['async-storage'],
    sql: perKind.sqlite,
    domain: domainOf(key),
    role: roleOf(key),
  }));
  console.log('| 领域 | 文件数 | 访问次数 | AsyncStorage | SQLite | 角色分布 | 访问最多的文件 |');
  console.log('|---|---|---|---|---|---|---|');
  for (const domain of DOMAINS) {
    const group = rows.filter((row) => row.domain === domain);
    if (group.length === 0) continue;
    const roles = {};
    for (const row of group) roles[row.role] = (roles[row.role] ?? 0) + 1;
    const roleText = Object.entries(roles)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([role, count]) => `${ROLE_LABEL[role]} ${count}`)
      .join(' · ');
    const top = group
      .slice()
      .sort((a, b) => b.total - a.total)
      .slice(0, 3)
      .map((row) => `${row.key.replace(/^app\/src\//, '')} (${row.total})`)
      .join('<br>');
    console.log(
      `| ${domain} | ${group.length} | ${group.reduce((s, r) => s + r.total, 0)} | ${group.reduce((s, r) => s + r.as, 0)} | ${group.reduce((s, r) => s + r.sql, 0)} | ${roleText} | ${top} |`,
    );
  }
  console.log(`| 合计 | ${current.files} | ${current.access} | ${kinds['async-storage']} | ${kinds.sqlite} | | |`);
}

if (process.argv.includes('--inventory')) {
  printInventory();
  process.exit(0);
}

if (write) {
  const baseline = {
    generatedAt: new Date().toISOString(),
    rule: 'Direct storage access per file. Counts include AsyncStorage calls, AsyncStorage/*StorageBridge imports, expo-sqlite imports + openDatabase + SQL statement calls, and RKStorage. See STORAGE_MAP.md and scripts/audit-storage-access.mjs.',
    totalFiles: current.files,
    totalAccess: current.access,
    byKind: kinds,
    files: Object.fromEntries([...files.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([file, { total }]) => [file, total])),
  };
  writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`wrote ${relative(repoRoot, baselinePath)}`);
  console.log(`  ${current.files} files, ${current.access} accesses (async-storage ${kinds['async-storage']}, sqlite ${kinds.sqlite}, rk-storage ${kinds['rk-storage']})`);
  process.exit(0);
}

if (!existsSync(baselinePath)) {
  console.error(`missing baseline: ${relative(repoRoot, baselinePath)}`);
  console.error('run `node scripts/audit-storage-access.mjs --write` to create it');
  process.exit(1);
}

const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
const baselineFiles = baseline.files ?? {};
const baselineTotal = Number(baseline.totalAccess ?? 0);

console.log('storage access gate');
console.log(`  current  ${current.files} files, ${current.access} accesses (async-storage ${kinds['async-storage']}, sqlite ${kinds.sqlite})`);
console.log(`  baseline ${baseline.totalFiles ?? Object.keys(baselineFiles).length} files, ${baselineTotal} accesses`);

const violations = [];
const reduced = [];
for (const [file, { total, text }] of [...files.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
  const base = Number(baselineFiles[file] ?? 0);
  if (total > base) {
    violations.push({ file, base, total, kind: baselineFiles[file] === undefined ? 'new' : 'increase', text });
  } else if (total < base) {
    reduced.push({ file, base, total });
  }
}
const cleared = Object.keys(baselineFiles).filter((file) => !files.has(file));

if (violations.length > 0) {
  console.log(`\nFAIL: ${violations.length} file(s) add direct storage access`);
  for (const violation of violations) {
    const label = violation.kind === 'new' ? 'new file' : 'increase';
    console.log(`  [${label}] ${violation.file}: ${violation.base} -> ${violation.total}`);
    for (const sample of sampleLines(violation.text)) {
      console.log(`      ${sample.line}: ${sample.text}`);
    }
  }
  console.log('\nRoute the access through a domain store / src/data repo instead.');
  console.log('If the growth is intentional, review it and run `npm run audit:storage-access -- --write`.');
}

if (reduced.length > 0 || cleared.length > 0) {
  const reduction = reduced.reduce((sum, { base, total }) => sum + (base - total), 0);
  console.log(
    `\n${reduced.length} file(s) below baseline (-${reduction} accesses), ${cleared.length} baseline file(s) gone.`,
  );
  console.log('Run `npm run audit:storage-access -- --write` to ratchet the baseline down.');
}

if (violations.length > 0) {
  process.exit(1);
}
console.log('\nPASS: no new direct storage access.');
