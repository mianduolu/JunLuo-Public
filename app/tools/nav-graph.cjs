// Navigation graph: which screens each home entry can reach.
// Read-only. Sources of truth:
//   - src/types/navigation.ts   -> the 37 ScreenName routes
//   - src/navigation/entries.ts -> the nine home entries + SUB_PAGES (direct edges)
//   - App.tsx                   -> route -> screen component
//   - src/**                    -> navigate() calls, incl. indirect ones
//
// What this tool resolves (and how):
//   1. literal calls           navigate('chat')
//   2. local constant args     const target = 'chat'; navigate(target)
//   3. object-property args    featureButtons = [{ target: 'letter' }]; navigate(target)
//   4. wrapper functions       const closeAndNavigate = (t) => { closeDrawer(); navigate(t); }
//                              edges come from closeAndNavigate('x') call sites
//   5. prop propagation        <Child navigate={navigate} /> and navigation
//                              containers such as drawer={{ navigate: (t) => ... }};
//                              followed down the component tree to depth 3
//   6. App-level callbacks     onOpenBodyData={openBodyData} where openBodyData is a
//                              local useCallback that ends in navigate('period')
//
// Anything still not statically decidable is printed as "未解析"; nothing is invented.
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const appPath = path.join(root, 'App.tsx');
const srcDir = path.join(root, 'src');
const MAX_PROP_DEPTH = 3;

const read = (p) => fs.readFileSync(p, 'utf8');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// ---------------------------------------------------------------- file helpers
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

// ------------------------------------------------------------- char scanning
// Balanced scan from an opening char, ignoring strings/comments. Returns the
// index of the matching close, or -1.
function scanBalanced(text, openIndex, open, close) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) return i; }
  }
  return -1;
}

// All { ... } pairs, with string/comment awareness (JS + JSX).
function bracePairs(text, from = 0) {
  const pairs = [];
  const stack = [];
  let i = from;
  let quote = null;
  let lineComment = false;
  let blockComment = false;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (lineComment) { if (c === '\n') lineComment = false; i++; continue; }
    if (blockComment) { if (c === '*' && n === '/') { blockComment = false; i += 2; continue; } i++; continue; }
    if (quote) {
      if (c === '\\') { i += 2; continue; }
      if (c === quote) quote = null;
      i++; continue;
    }
    if (c === '/' && n === '/') { lineComment = true; i += 2; continue; }
    if (c === '/' && n === '*') { blockComment = true; i += 2; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; i++; continue; }
    if (c === '{') stack.push(i);
    else if (c === '}') {
      const open = stack.pop();
      if (open !== undefined) pairs.push([open, i, i - open]);
    }
    i++;
  }
  return pairs;
}

// JSX opening tags for capitalised components only.
function scanTags(text) {
  const tags = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '<') { i++; continue; }
    const m = /^<([A-Z][\w$]*)/.exec(text.slice(i, i + 120));
    if (!m) { i++; continue; }
    const prev = text[i - 1];
    const after = text[i + m[0].length];
    const prevOk = i === 0 || /[\s({[>;,=]/.test(prev);
    const afterOk = after === undefined || /[\s>/]/.test(after);
    if (!prevOk || !afterOk) { i++; continue; }
    const tag = readTag(text, i);
    if (!tag) { i++; continue; }
    tags.push(tag);
    i = tag.end;
  }
  return tags;
}

function readTag(text, start) {
  let i = start + 1;
  const nameMatch = /^[A-Za-z][\w$]*/.exec(text.slice(i));
  if (!nameMatch) return null;
  const name = nameMatch[0];
  i += name.length;
  const attrStart = i;
  let depth = 0;
  let quote = null;
  while (i < text.length) {
    const c = text[i];
    if (quote) {
      if (c === '\\') { i += 2; continue; }
      if (c === quote) quote = null;
      i++; continue;
    }
    if (c === "'" || c === '"' || c === '`') { quote = c; i++; continue; }
    if (c === '{') { depth++; i++; continue; }
    if (c === '}') { depth--; i++; continue; }
    if (depth === 0 && c === '>') {
      const attrsText = text.slice(attrStart, i);
      return { name, attrsText, start, end: i + 1, selfClosing: /\/\s*$/.test(attrsText) };
    }
    i++;
  }
  return null;
}

function parseAttrs(attrsText) {
  const attrs = [];
  let i = 0;
  const skipWs = () => { while (i < attrsText.length && /\s/.test(attrsText[i])) i++; };
  while (i < attrsText.length) {
    skipWs();
    if (i >= attrsText.length) break;
    if (attrsText.startsWith('...', i)) {
      // JSX spread: skip the whole expression.
      const start = attrsText.indexOf('{', i);
      if (start < 0) break;
      const end = scanBalanced(attrsText, start, '{', '}');
      i = end < 0 ? attrsText.length : end + 1;
      continue;
    }
    const nm = /^[A-Za-z_][\w$:-]*/.exec(attrsText.slice(i));
    if (!nm) { i++; continue; }
    const name = nm[0];
    i += name.length;
    skipWs();
    if (attrsText[i] !== '=') { attrs.push({ name, expr: null }); continue; }
    i++;
    skipWs();
    const ch = attrsText[i];
    if (ch === '{') {
      const end = scanBalanced(attrsText, i, '{', '}');
      if (end < 0) break;
      attrs.push({ name, expr: attrsText.slice(i + 1, end) });
      i = end + 1;
    } else if (ch === '"' || ch === "'") {
      const end = attrsText.indexOf(ch, i + 1);
      if (end < 0) break;
      attrs.push({ name, expr: attrsText.slice(i + 1, end) });
      i = end + 1;
    } else {
      let j = i;
      while (j < attrsText.length && !/\s/.test(attrsText[j])) j++;
      attrs.push({ name, expr: attrsText.slice(i, j) });
      i = j;
    }
  }
  return attrs;
}

// ---------------------------------------------------------------- route list
const ROUTES = (() => {
  const text = read(path.join(srcDir, 'types/navigation.ts'));
  const match = text.match(/export type ScreenName\s*=\s*([\s\S]*?);/);
  if (!match) throw new Error('cannot read ScreenName from src/types/navigation.ts');
  const routes = [...match[1].matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
  if (new Set(routes).size !== routes.length) throw new Error('duplicate ScreenName');
  return routes;
})();
const ROUTE_SET = new Set(ROUTES);

// ------------------------------------------------------------ entry registry
function loadEntries() {
  const file = path.join(srcDir, 'navigation/entries.ts');
  const ts = require('typescript');
  const js = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: file,
  }).outputText;
  const mod = { exports: {} };
  // entries.ts must stay plain data; runtime imports would break this loader.
  const run = new Function('exports', 'module', 'require', '__filename', '__dirname', js);
  run(mod.exports, mod, (spec) => {
    throw new Error(`entries.ts must not import runtime modules (saw "${spec}")`);
  }, file, path.dirname(file));
  const { HOME_ENTRIES, SUB_PAGES } = mod.exports;
  if (!Array.isArray(HOME_ENTRIES)) throw new Error('entries.ts must export HOME_ENTRIES');
  if (!SUB_PAGES || typeof SUB_PAGES !== 'object') throw new Error('entries.ts must export SUB_PAGES');
  return { HOME_ENTRIES, SUB_PAGES };
}
const { HOME_ENTRIES, SUB_PAGES } = loadEntries();

// ------------------------------------------------------- App.tsx screen map
const appText = read(appPath);
const appImports = imports(appPath);
const renderStart = appText.indexOf('<NavigationContext.Provider');
if (renderStart < 0) throw new Error('cannot locate AppContent render tree in App.tsx');

const aiSectionRoutes = (() => {
  const text = read(path.join(srcDir, 'screens/aiSettingsSections.ts'));
  return [...text.matchAll(/route:\s*'([a-z0-9-]+)'/g)].map((m) => m[1]);
})();

const screenFile = new Map();
const screenTag = new Map();

function componentFilesIn(text) {
  const out = [];
  for (const tag of scanTags(text)) {
    if (!tag.name.endsWith('Screen')) continue;
    const file = appImports.get(tag.name);
    if (file) out.push({ tag, file });
  }
  return out;
}

// For every route, take the smallest enclosing {...} expression that contains a
// screen component. Smallest wins, so an attribute guard is walked outward to
// the conditional block that actually mounts the screen.
for (const route of ROUTES) {
  if (aiSectionRoutes.includes(route)) continue; // handled by isAiSettingsSection below
  const candidates = [];
  const re = new RegExp(`screen\\s*===\\s*'${route.replace(/[-]/g, '\\-')}'`, 'g');
  for (const hit of appText.matchAll(re)) {
    if (hit.index < renderStart) continue;
    const enclosing = bracePairs(appText, renderStart)
      .filter(([open, close]) => open < hit.index && hit.index < close)
      .sort((a, b) => a[2] - b[2])
      .slice(0, 4);
    for (const [open, close] of enclosing) {
      const found = componentFilesIn(appText.slice(open, close));
      if (found.length) { candidates.push(found[0]); break; }
    }
  }
  if (candidates.length) {
    screenFile.set(route, candidates[0].file);
    screenTag.set(route, candidates[0].tag);
  }
}

// Six AI settings sections share one component behind isAiSettingsSection().
const aiBlock = (() => {
  const hit = appText.indexOf('isAiSettingsSection(screen)', renderStart);
  if (hit < 0) return null;
  const enclosing = bracePairs(appText, renderStart)
    .filter(([open, close]) => open < hit && hit < close)
    .sort((a, b) => a[2] - b[2]);
  for (const [, close] of enclosing) {
    const found = componentFilesIn(appText.slice(hit, close));
    if (found.length) return found[0];
  }
  return null;
})();
if (aiBlock) {
  for (const route of aiSectionRoutes) {
    if (!ROUTE_SET.has(route)) continue;
    screenFile.set(route, aiBlock.file);
    screenTag.set(route, aiBlock.tag);
  }
}

// ------------------------------------------------------------- call analysis
const NAV_MEMBER = /\.navigate$/;

function isNavExpr(expr, navRefs) {
  if (!expr) return false;
  const e = expr.trim().replace(/^\((.*)\)$/s, '$1').trim();
  if (/^[A-Za-z_$][\w$]*$/.test(e)) return navRefs.has(e);
  if (NAV_MEMBER.test(e)) return true;
  return false;
}

function literalStringMap(text) {
  const map = new Map();
  for (const m of text.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)[^=\n;]*=\s*'([a-z0-9-]+)'\s*[;\n]/g)) {
    if (ROUTE_SET.has(m[2])) map.set(m[1], m[2]);
  }
  return map;
}

// Bare identifier args: fall back to object-literal properties `key: 'route'`
// declared in the same file (e.g. HomeScreen's featureButtons target field).
function objectLiteralRouteMap(text) {
  const map = new Map();
  for (const m of text.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*'([a-z0-9-]+)'/g)) {
    if (!ROUTE_SET.has(m[2])) continue;
    if (!map.has(m[1])) map.set(m[1], new Set());
    map.get(m[1]).add(m[2]);
  }
  return map;
}

// Function-like spans: `function f(p) {}` and `const f = (p) => ...` / `p => ...`.
function functionSpans(text) {
  const spans = [];
  const pushBody = (name, param, bodyStartMarker) => {
    let bodyStart = bodyStartMarker;
    while (bodyStart < text.length && /\s/.test(text[bodyStart])) bodyStart++;
    let bodyEnd;
    if (text[bodyStart] === '{') bodyEnd = scanBalanced(text, bodyStart, '{', '}');
    else {
      bodyEnd = bodyStart;
      while (bodyEnd < text.length && !/[;\n]/.test(text[bodyEnd])) bodyEnd++;
    }
    if (bodyEnd < 0) return;
    spans.push({ name, param, start: bodyStart, end: bodyEnd, body: text.slice(bodyStart, bodyEnd) });
  };

  for (const m of text.matchAll(/(?:export\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(\s*([A-Za-z_$][\w$]*)\s*(?::[^)]*)?\)\s*\{/g)) {
    pushBody(m[1], m[2], m.index + m[0].length - 1);
  }
  for (const m of text.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:useCallback\s*\(\s*)?\(\s*([A-Za-z_$][\w$]*)\s*(?::[^)]*)?\)\s*=>/g)) {
    pushBody(m[1], m[2], m.index + m[0].length);
  }
  for (const m of text.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:useCallback\s*\(\s*)?([A-Za-z_$][\w$]*)\s*=>/g)) {
    pushBody(m[1], m[2], m.index + m[0].length);
  }
  // Anonymous arrows, used only to suppress param-shaped false "unresolved" calls.
  for (const m of text.matchAll(/(?:\breturn\s+)?\(\s*([A-Za-z_$][\w$]*)\s*(?::[^)]*)?\)\s*=>/g)) {
    pushBody(null, m[1], m.index + m[0].length);
  }
  for (const m of text.matchAll(/(?<![\w$)])\s*([A-Za-z_$][\w$]*)\s*=>/g)) {
    pushBody(null, m[1], m.index + m[0].length);
  }
  return spans;
}

function navCallName(call) {
  return call.trim().replace(/\s+/g, '');
}

const unresolved = new Map();
const heuristics = new Map();
const registryNotes = new Map();

function noteUnresolved(file, text, call, reason) {
  const line = lineOf(text, call.start);
  const snippet = text.slice(call.start, Math.min(text.length, call.close + 1)).replace(/\s+/g, ' ').slice(0, 90);
  const key = `${file}:${line}:${snippet}`;
  if (!unresolved.has(key)) unresolved.set(key, { file, line, snippet, reason });
}

function noteHeuristic(file, text, call, how) {
  const line = lineOf(text, call.start);
  const key = `${file}:${line}`;
  if (!heuristics.has(key)) heuristics.set(key, { file, line, how, snippet: text.slice(call.start, call.close + 1).replace(/\s+/g, ' ') });
}

// OBJ.field args: read the same field from an imported constant table, e.g.
// settings renders open(section.route) over aiSettingsSections.
function importedPropertyRoutes(file, expr) {
  const m = /^[A-Za-z_$][\w$]*\s*\.\s*([A-Za-z_$][\w$]*)$/.exec(expr.trim());
  if (!m) return null;
  const prop = m[1];
  const routes = new Set();
  for (const target of new Set(imports(file).values())) {
    if (!target.startsWith(srcDir)) continue;
    for (const mm of read(target).matchAll(new RegExp(`\\b${prop}\\s*:\\s*'([a-z0-9-]+)'`, 'g'))) {
      if (ROUTE_SET.has(mm[1])) routes.add(mm[1]);
    }
  }
  return routes.size ? [...routes] : null;
}

// --------------------------------------------------------- component analysis
function analyzeFile(file, navNames, depth, trail) {
  const edges = new Set();
  if (depth > MAX_PROP_DEPTH) return edges;
  const visitKey = `${file}|${[...navNames].sort().join(',')}`;
  if (trail.includes(visitKey)) return edges;
  const nextTrail = [...trail, visitKey];

  const text = read(file);
  const navRefs = new Set(navNames);
  // Local aliases of a navigation function, e.g. const go = navigate;
  for (let pass = 0; pass < 2; pass++) {
    for (const m of text.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*[;\n]/g)) {
      if (isNavExpr(m[2], navRefs)) navRefs.add(m[1]);
    }
  }

  const spans = functionSpans(text);
  const paramForwarders = new Map(); // name -> param
  for (const span of spans) {
    if (!span.name) continue;
    if (new RegExp(`(?:[A-Za-z_$][\\w$]*\\s*\\.\\s*navigate|${[...navRefs].join('|')})\\s*\\(\\s*${span.param}\\s*\\)`).test(span.body)) {
      paramForwarders.set(span.name, span.param);
    }
  }

  const constMap = literalStringMap(text);
  const objRoutes = objectLiteralRouteMap(text);
  const forwarderNames = new Set(paramForwarders.keys());

  const resolveArg = (arg) => {
    const a = arg.trim();
    const literals = [...a.matchAll(/'([a-z0-9-]+)'/g)]
      .map((m) => m[1])
      .filter((r) => ROUTE_SET.has(r));
    if (literals.length) return { routes: [...new Set(literals)], kind: 'literal' };
    if (/^[A-Za-z_$][\w$]*$/.test(a)) {
      if (constMap.has(a)) return { routes: [constMap.get(a)], kind: 'const' };
      if (objRoutes.has(a)) return { routes: [...objRoutes.get(a)], kind: 'object-property' };
      return null;
    }
    const imported = importedPropertyRoutes(file, a);
    if (imported) return { routes: imported, kind: 'imported-property' };
    return null;
  };

  // Body spans that own a parameter: calls with exactly that arg are forwarded,
  // not unresolved, because the targets come from the caller.
  const paramOwned = (index) => {
    for (const span of spans) {
      if (span.start <= index && index <= span.end) {
        if (span.param) return span.param;
      }
    }
    return null;
  };

  const callRe = /[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*\s*\(/g;
  for (const m of text.matchAll(callRe)) {
    const name = navCallName(m[0].slice(0, -1));
    const isForwarderCall = forwarderNames.has(name) && !navRefs.has(name);
    if (!isNavExpr(name, navRefs) && !isForwarderCall) continue;
    if (/function\s+$/.test(text.slice(0, m.index))) continue;
    const open = m.index + m[0].length - 1;
    const close = scanBalanced(text, open, '(', ')');
    if (close < 0) continue;
    const call = { start: m.index, open, close, args: text.slice(open + 1, close) };
    const param = paramOwned(m.index);
    if (param && call.args.trim() === param) continue; // resolved at forwarder call sites

    const resolved = resolveArg(call.args);
    if (!resolved) {
      const bare = call.args.trim();
      if (param && new RegExp(`^${param}\\b`).test(bare)) continue;
      if (file === screenFile.get('home') && /^[A-Za-z_$][\w$]*$/.test(bare)) {
        // The home grid reads its targets from a container; the registry is the
        // declared source for those nine values.
        for (const entry of HOME_ENTRIES) edges.add(entry.target);
        const line = lineOf(text, call.start);
        registryNotes.set(`${file}:${line}`, { file, line, arg: bare });
        continue;
      }
      noteUnresolved(file, text, call, bare ? `参数 “${bare}” 无法静态确定` : '参数不是字面量');
      continue;
    }
    if (resolved.kind === 'object-property' || resolved.kind === 'imported-property') {
      noteHeuristic(file, text, call, resolved.kind);
    }
    for (const route of resolved.routes) edges.add(route);
  }

  // Prop propagation down the component tree. Only descend through props that
  // actually carry a navigation function (directly or inside an object like the
  // chat drawer), so unrelated imports are not walked.
  const fileImports = imports(file);
  for (const tag of scanTags(text)) {
    const childFile = fileImports.get(tag.name);
    if (!childFile) continue;
    const childNav = [];
    let carriesContainer = false;
    for (const attr of parseAttrs(tag.attrsText)) {
      if (!attr.expr) continue;
      const expr = attr.expr.trim();
      if (isNavExpr(expr, navRefs)) { childNav.push(attr.name); continue; }
      if (/^\{[\s\S]*\}$/.test(expr) && /\bnavigate\s*:/.test(expr) && /navigate\s*\(/.test(expr)) {
        carriesContainer = true;
        continue;
      }
    }
    if (!childNav.length && !carriesContainer) continue;
    for (const route of analyzeFile(childFile, childNav, depth + 1, nextTrail)) edges.add(route);
  }

  return edges;
}

// ------------------------------------------------------- App callback edges
// A screen prop such as onOpenBodyData={openBodyData} where openBodyData is a
// local useCallback ending in navigate('period') is a real edge from that screen.
const appCallbackEdges = (() => {
  const map = new Map();
  for (const span of functionSpans(appText)) {
    if (!span.name) continue;
    const routes = new Set();
    for (const m of span.body.matchAll(/\bnavigate\s*\(\s*'([a-z0-9-]+)'\s*\)/g)) {
      if (ROUTE_SET.has(m[1])) routes.add(m[1]);
    }
    if (routes.size) map.set(span.name, routes);
  }
  return map;
})();

function appPropEdges(route) {
  const out = new Set();
  const tag = screenTag.get(route);
  if (!tag) return out;
  for (const attr of parseAttrs(tag.attrsText)) {
    if (!attr.expr) continue;
    const expr = attr.expr.trim();
    if (/^[A-Za-z_$][\w$]*$/.test(expr) && appCallbackEdges.has(expr)) {
      for (const r of appCallbackEdges.get(expr)) out.add(r);
      continue;
    }
    if (/=>/.test(expr) || /^\(/.test(expr)) {
      for (const m of expr.matchAll(/'([a-z0-9-]+)'/g)) {
        if (ROUTE_SET.has(m[1])) out.add(m[1]);
      }
    }
  }
  return out;
}

// ----------------------------------------------------------- screen edges
const screenEdges = new Map();
for (const route of ROUTES) {
  const file = screenFile.get(route);
  if (!file) { screenEdges.set(route, new Set()); continue; }
  const edges = analyzeFile(file, ['navigate'], 0, []);
  for (const r of appPropEdges(route)) edges.add(r);
  if (route === 'home') for (const entry of HOME_ENTRIES) edges.add(entry.target);
  edges.delete(route);
  screenEdges.set(route, edges);
}

// --------------------------------------------------------------- reachability
// `home` is the return root: its own outgoing edges are not traversed while
// measuring an entry, otherwise every entry would reach every other entry.
function reach(start) {
  const depth = { [start]: 0 };
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift();
    if (cur === 'home' && cur !== start) continue;
    for (const next of screenEdges.get(cur) || []) {
      if (next === start || next in depth) continue;
      depth[next] = depth[cur] + 1;
      queue.push(next);
    }
  }
  delete depth[start];
  return depth;
}

const owned = new Map();
const reaches = new Map();
for (const entry of HOME_ENTRIES) {
  const d = reach(entry.target);
  reaches.set(entry.key, d);
  for (const p of Object.keys(d)) {
    if (!owned.has(p)) owned.set(p, new Set());
    owned.get(p).add(entry.label);
  }
}

const uniqueFor = (key) => Object.keys(reaches.get(key)).filter((p) => owned.get(p).size === 1);
const shared = [...owned.entries()]
  .filter(([, owners]) => owners.size > 1)
  .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]));

// --------------------------------------------------------------------- output
const pad = (s, n) => String(s).padEnd(n);
console.log(`routes: ${ROUTES.length} (src/types/navigation.ts)`);
console.log(`screens mapped: ${screenFile.size}/${ROUTES.length}`);
console.log('');
console.log('entry\tscreen\tgrid\treach\tdepth\tunique downstream\treachable (depth)');
for (const entry of HOME_ENTRIES) {
  const d = reaches.get(entry.key);
  const pages = Object.keys(d);
  const maxDepth = pages.length ? Math.max(...Object.values(d)) : 0;
  const listed = pages
    .sort((a, b) => d[a] - d[b] || a.localeCompare(b))
    .map((p) => `${p}(${d[p]})`)
    .join(' ');
  console.log(
    `${entry.label}\t${entry.target}\t${entry.group}\t${pages.length}\t${maxDepth}\t`
    + `${uniqueFor(entry.key).join(' ') || '-'}\t${listed || '-'}`,
  );
}

console.log('\n== direct downstream (depth 1) ==');
for (const route of ROUTES) {
  const list = [...screenEdges.get(route)].sort((a, b) => ROUTES.indexOf(a) - ROUTES.indexOf(b));
  console.log(`${pad(route, 26)} ${list.length === 0 ? '(none)' : list.join(' ')}`);
}

console.log('\n== reachable from more than one entry ==');
for (const [p, owners] of shared) console.log(`${pad(p, 26)} ${[...owners].join('/')}`);

const entryTargets = new Set(HOME_ENTRIES.map((e) => e.target));
const unreachable = ROUTES.filter((r) => !owned.has(r) && !entryTargets.has(r));
const entryRootsNotDownstream = [...entryTargets].filter((r) => !owned.has(r));
console.log('\n== routes not downstream of any entry (excluding the nine entry roots) ==');
console.log(unreachable.join(' ') || '(none)');
if (entryRootsNotDownstream.length) {
  console.log(`entry roots with no inbound route from another entry: ${entryRootsNotDownstream.join(' ')}`);
}
console.log(`shared downstream routes (reached by >= 2 entries): ${shared.length}`);

console.log(`\n== unresolved navigation (${unresolved.size}) ==`);
if (!unresolved.size) console.log('(none)');
for (const item of [...unresolved.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
  console.log(`${path.relative(root, item.file)}:${item.line}\t${item.snippet}\t${item.reason}`);
}

console.log(`\n== resolved by constant-table heuristic (${heuristics.size}) ==`);
if (!heuristics.size) console.log('(none)');
for (const item of [...heuristics.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
  console.log(`${path.relative(root, item.file)}:${item.line}\t${item.how}\t${item.snippet}`);
}

console.log(`\n== home grid resolved from entries.ts (${registryNotes.size}) ==`);
if (!registryNotes.size) console.log('(none)');
for (const item of [...registryNotes.values()].sort((a, b) => a.line - b.line)) {
  console.log(`${path.relative(root, item.file)}:${item.line}\t${item.arg} -> ${HOME_ENTRIES.map((e) => e.target).join(' ')}`);
}

// -------------------------------------------------- SUB_PAGES drift + paste
const computedSubPages = {};
for (const route of ROUTES) {
  computedSubPages[route] = [...screenEdges.get(route)].sort((a, b) => ROUTES.indexOf(a) - ROUTES.indexOf(b));
}
const drift = [];
for (const route of ROUTES) {
  const actual = [...(SUB_PAGES[route] || [])].sort((a, b) => ROUTES.indexOf(a) - ROUTES.indexOf(b));
  const expected = computedSubPages[route];
  if (actual.join(' ') !== expected.join(' ')) {
    drift.push(`${route}\n  entries.ts: ${actual.join(' ') || '(none)'}\n  graph:      ${expected.join(' ') || '(none)'}`);
  }
}

console.log('\n== SUB_PAGES drift between entries.ts and graph ==');
console.log(drift.length ? drift.join('\n') : '(none)');

console.log('\n== paste into entries.ts (SUB_PAGES) ==');
for (const route of ROUTES) {
  console.log(`  ${/^[a-z][\w-]*$/.test(route) ? route : `'${route}'`}: [${computedSubPages[route].map((r) => `'${r}'`).join(', ')}],`);
}

const edgeCount = [...screenEdges.values()].reduce((sum, s) => sum + s.size, 0);
console.log(`\nscreens mapped: ${screenFile.size}/${ROUTES.length}, direct edges: ${edgeCount}, unresolved calls: ${unresolved.size}`);

if (screenFile.size !== ROUTES.length || drift.length) process.exitCode = 1;
