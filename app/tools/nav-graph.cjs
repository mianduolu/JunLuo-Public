// Navigation graph: which screens each home entry can reach.
// Read-only. Parses App.tsx render branches and per-component navigate() calls.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const appPath = path.join(root, 'App.tsx');
const srcDir = path.join(root, 'src');

const exts = ['', '.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts'];
const resolveSpec = (fromFile, spec) => {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const e of exts) {
    const p = base + e;
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
};

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'assets' || e.name === '__tests__') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx?|jsx?)$/.test(e.name)) out.push(p);
  }
  return out;
};

const read = (p) => fs.readFileSync(p, 'utf8');
const imports = (file) => {
  const map = new Map();
  const text = read(file);
  for (const m of text.matchAll(/import\s+(?:{([^}]+)}|(\w+))?\s*,?\s*(?:{([^}]+)})?\s*from\s+'([^']+)'/g)) {
    const [, named1, def, named2, spec] = m;
    const target = resolveSpec(file, spec);
    if (!target) continue;
    if (def) map.set(def, target);
    for (const group of [named1, named2]) {
      if (!group) continue;
      for (const part of group.split(',')) {
        const name = part.trim().split(/\s+as\s+/).pop();
        if (name) map.set(name, target);
      }
    }
  }
  return map;
};

// 1) App.tsx branch -> component
const appText = read(appPath);
const appImports = imports(appPath);
const screenFile = new Map();
const branchRe = /screen\s*===\s*'([a-z0-9-]+)'/g;
const hits = [...appText.matchAll(branchRe)];
hits.forEach((m, i) => {
  const start = m.index;
  const end = i + 1 < hits.length ? hits[i + 1].index : appText.length;
  const chunk = appText.slice(start, end);
  // Skip layout wrappers; take the first component that resolves to a local file.
  for (const comp of chunk.matchAll(/<\s*([A-Z]\w+)/g)) {
    const file = appImports.get(comp[1]);
    if (file) { if (!screenFile.has(m[1])) screenFile.set(m[1], file); break; }
  }
});

// 2) component graph: file -> navigate targets in itself + its local imports
const navRe = /navigate\(\s*'([a-z0-9-]+)'\s*\)/g;
const edgesCache = new Map();
const fileTargets = (file, depth = 0) => {
  const key = `${file}:${depth}`;
  if (edgesCache.has(key)) return edgesCache.get(key);
  const out = new Set();
  const text = read(file);
  for (const m of text.matchAll(navRe)) out.add(m[1]);
  if (depth < 2) {
    for (const target of imports(file).values()) {
      if (target.startsWith(srcDir)) for (const t of fileTargets(target, depth + 1)) out.add(t);
    }
  }
  edgesCache.set(key, out);
  return out;
};

const screenEdges = new Map();
for (const [screen, file] of screenFile) screenEdges.set(screen, fileTargets(file));

const entries = [
  ['往来', 'letter'], ['记忆', 'memory'], ['与你', 'period'], ['记账', 'expense'],
  ['日程', 'schedule'], ['共读', 'co-reading'], ['专注', 'focus'],
  ['现在该做', 'today-timeline'], ['聊天', 'chat'],
];

const reach = (start) => {
  const depth = { [start]: 0 };
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift();
    for (const next of screenEdges.get(cur) || []) {
      if (next === start || next in depth) continue;
      depth[next] = depth[cur] + 1;
      queue.push(next);
    }
  }
  delete depth[start];
  return depth;
};

const owned = new Map();
let total = 0;
console.log('entry\tscreen\tsub-pages\tdepth\tsub-page list');
for (const [label, screen] of entries) {
  const d = reach(screen);
  const pages = Object.keys(d);
  total += pages.length;
  for (const p of pages) {
    if (!owned.has(p)) owned.set(p, new Set());
    owned.get(p).add(label);
  }
  console.log(`${label}\t${screen}\t${pages.length}\t${Math.max(0, ...Object.values(d))}\t${pages.join(' ') || '-'}`);
}

console.log('\n== reachable from more than one entry ==');
for (const [p, owners] of [...owned.entries()].filter(([, o]) => o.size > 1).sort((a, b) => b[1].size - a[1].size)) {
  console.log(`${p}\t${[...owners].join('/')}`);
}

const reached = new Set(owned.keys());
console.log('\n== only reachable outside the nine entries ==');
console.log([...screenFile.keys()].filter((s) => s !== 'home' && !reached.has(s)).join(' ') || '(none)');
console.log(`\nscreens mapped: ${screenFile.size}/37, edges: ${[...screenEdges.values()].reduce((a, s) => a + s.size, 0)}`);
