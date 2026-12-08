#!/usr/bin/env node
/**
 * asset-atlas.cjs — quantitative inventory + composability analysis for
 * app/assets/vector/** (vtracer output, hand-drawn PNG -> layered SVG).
 *
 * What it does
 *   1. Parses every SVG (viewBox, bytes, path count, fills, colour families).
 *   2. Parses every path `d` properly (M/L/H/V/C/S/Q/T/A, absolute + relative)
 *      so we get a real bounding box, a nine-grid region and a size estimate.
 *   3. Flags "small" paths (d < 200 chars) — eyes, mouths, blush, tears,
 *      hearts, stars — i.e. the parts that could become reusable layers.
 *   4. Rasterises each file (96x96) to build a body mask (modal fill colour)
 *      and a silhouette mask, then computes pairwise IoU inside each category.
 *      This answers "is the torso the same?" with numbers instead of vibes.
 *   5. Rasterises each small path alone, normalised into a 24x24 shape
 *      descriptor, and clusters them translation-invariantly -> "same shape,
 *      different position" clusters.
 *   6. Emits JSON facts, auto tables and per-category contact sheets
 *      (with filename labels) under screenshots/after-unify/assets/.
 *
 * Usage
 *   node app/tools/asset-atlas.cjs
 *   node app/tools/asset-atlas.cjs --no-render       # text metrics only
 *   ASSET_ATLAS_SHARP=/path/to/sharp node app/tools/asset-atlas.cjs
 *
 * sharp is intentionally NOT a repo dependency (it is only needed to make the
 * preview sheets / raster similarity numbers). The script looks for it in
 * node_modules, then env ASSET_ATLAS_SHARP (path to the module directory or to
 * a node_modules folder). Without sharp the SVG/path metrics still run and the
 * raster-dependent sections are reported as skipped.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const VECTOR_DIR = path.join(REPO_ROOT, 'app', 'assets', 'vector');
const OUT_DIR = path.join(REPO_ROOT, 'screenshots', 'after-unify', 'assets');

const ARGS = new Set(process.argv.slice(2));
const NO_RENDER = ARGS.has('--no-render');

// ---------------------------------------------------------------- utilities

function loadSharp() {
  const tries = [];
  tries.push('sharp');
  if (process.env.ASSET_ATLAS_SHARP) {
    tries.push(process.env.ASSET_ATLAS_SHARP);
    tries.push(path.join(process.env.ASSET_ATLAS_SHARP, 'sharp'));
  }
  tries.push(path.join(REPO_ROOT, 'app', 'node_modules', 'sharp'));
  tries.push(path.join(REPO_ROOT, 'node_modules', 'sharp'));
  for (const t of tries) {
    try {
      // eslint-disable-next-line import/no-dynamic-require, global-require
      return require(t);
    } catch (_) {
      /* keep looking */
    }
  }
  return null;
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function mean(list) {
  if (!list.length) return 0;
  return list.reduce((a, b) => a + b, 0) / list.length;
}

function median(list) {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function round(n, digits = 2) {
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

function pct(n, total) {
  if (!total) return '0%';
  return `${Math.round((n / total) * 100)}%`;
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

function rgbToHsl([r, g, b]) {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === R) h = ((G - B) / d + (G < B ? 6 : 0)) / 6;
  else if (max === G) h = ((B - R) / d + 2) / 6;
  else h = ((R - G) / d + 4) / 6;
  return [h * 360, s, l];
}

/** Human label for a colour, used to talk about "blue outline", "pink blush". */
function colorName(hex) {
  const rgb = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(rgb);
  if (l > 0.955 && s < 0.25) return 'white';
  if (l < 0.22) return 'near-black';
  if (s < 0.12) return l > 0.6 ? 'light-grey' : 'grey';
  if (h < 15 || h >= 345) return s > 0.45 ? 'red' : 'warm-pink';
  if (h < 40) return s > 0.5 ? 'orange' : 'salmon';
  if (h < 70) return l > 0.8 ? 'cream' : 'yellow';
  if (h < 160) return 'green';
  if (h < 200) return 'cyan';
  if (h < 250) return l < 0.55 ? 'slate-blue' : 'blue';
  if (h < 290) return 'violet';
  return 'pink';
}

/**
 * Coarse colour class used to keep shape clusters honest: a dark eye outline
 * must never be clustered with a pink blush just because both are small blobs.
 */
function colorClass(hex) {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  if (l > 0.9 && s < 0.25) return 'white';
  if (l < 0.38) return 'dark';
  if (s < 0.14) return 'grey';
  if (h >= 190 && h < 260) return 'blue';
  if (h < 55 || h >= 315) return 'warm';
  return 'other';
}

function isWarmAccent(hex) {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  if (s < 0.18 || l < 0.15) return false;
  return h < 45 || h >= 320;
}

function colorDistance(a, b) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return Math.sqrt((A[0] - B[0]) ** 2 + (A[1] - B[1]) ** 2 + (A[2] - B[2]) ** 2);
}

/**
 * Greedy agglomerative merge of near-identical fills. vtracer quantises each
 * drawing independently, so #F2F8FF / #F1F7FF / #F5F9FE are one colour family.
 */
function colorFamilies(entries, threshold = 16) {
  const sorted = [...entries].sort((a, b) => b.paths - a.paths);
  const families = [];
  for (const e of sorted) {
    let hit = null;
    for (const f of families) {
      if (colorDistance(f.hex, e.hex) <= threshold) {
        hit = f;
        break;
      }
    }
    if (hit) {
      hit.paths += e.paths;
      hit.members.push(e.hex);
    } else {
      families.push({ hex: e.hex, name: colorName(e.hex), paths: e.paths, members: [e.hex] });
    }
  }
  families.sort((a, b) => b.paths - a.paths);
  return families;
}

// ------------------------------------------------------------ path parsing

const TOKEN_RE = /[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g;
const ARITY = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 };

/**
 * Minimal SVG path walker. Returns a bounding box that includes curve control
 * points (a superset of the true curve box, which is exact enough for region
 * classification) plus the subpath start points.
 */
function parsePath(d) {
  const tokens = d.match(TOKEN_RE) || [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let cmd = '';
  let prevC = '';
  let ctrlX = 0;
  let ctrlY = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let arcs = 0;
  let nums = 0;

  const add = (x, y) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  const num = () => Number(tokens[i++]);

  while (i < tokens.length) {
    const t = tokens[i];
    if (/[a-zA-Z]/.test(t)) {
      cmd = t;
      i += 1;
    } else if (!cmd) {
      i += 1;
      continue;
    }
    const upper = cmd.toUpperCase();
    if (upper === 'Z') {
      cx = sx;
      cy = sy;
      prevC = 'Z';
      continue;
    }
    const arity = ARITY[upper];
    if (!arity) {
      i += 1;
      continue;
    }
    if (i + arity > tokens.length) break;
    const p = [];
    for (let k = 0; k < arity; k += 1) p.push(num());
    nums += arity;
    const rel = cmd !== upper;

    if (upper === 'M') {
      const x = rel ? cx + p[0] : p[0];
      const y = rel ? cy + p[1] : p[1];
      cx = x;
      cy = y;
      sx = x;
      sy = y;
      add(x, y);
      prevC = 'M';
      ctrlX = x;
      ctrlY = y;
      cmd = rel ? 'l' : 'L'; // implicit lineto for repeated moveto params
      continue;
    }
    if (upper === 'L') {
      const x = rel ? cx + p[0] : p[0];
      const y = rel ? cy + p[1] : p[1];
      add(x, y);
      cx = x;
      cy = y;
      prevC = 'L';
      continue;
    }
    if (upper === 'H') {
      const x = rel ? cx + p[0] : p[0];
      add(x, cy);
      cx = x;
      prevC = 'H';
      continue;
    }
    if (upper === 'V') {
      const y = rel ? cy + p[0] : p[0];
      add(cx, y);
      cy = y;
      prevC = 'V';
      continue;
    }
    if (upper === 'C') {
      const x1 = rel ? cx + p[0] : p[0];
      const y1 = rel ? cy + p[1] : p[1];
      const x2 = rel ? cx + p[2] : p[2];
      const y2 = rel ? cy + p[3] : p[3];
      const x = rel ? cx + p[4] : p[4];
      const y = rel ? cy + p[5] : p[5];
      add(x1, y1);
      add(x2, y2);
      add(x, y);
      ctrlX = x2;
      ctrlY = y2;
      cx = x;
      cy = y;
      prevC = 'C';
      continue;
    }
    if (upper === 'S') {
      const x1 = prevC === 'C' || prevC === 'S' ? 2 * cx - ctrlX : cx;
      const y1 = prevC === 'C' || prevC === 'S' ? 2 * cy - ctrlY : cy;
      const x2 = rel ? cx + p[0] : p[0];
      const y2 = rel ? cy + p[1] : p[1];
      const x = rel ? cx + p[2] : p[2];
      const y = rel ? cy + p[3] : p[3];
      add(x1, y1);
      add(x2, y2);
      add(x, y);
      ctrlX = x2;
      ctrlY = y2;
      cx = x;
      cy = y;
      prevC = 'S';
      continue;
    }
    if (upper === 'Q') {
      const x1 = rel ? cx + p[0] : p[0];
      const y1 = rel ? cy + p[1] : p[1];
      const x = rel ? cx + p[2] : p[2];
      const y = rel ? cy + p[3] : p[3];
      add(x1, y1);
      add(x, y);
      ctrlX = x1;
      ctrlY = y1;
      cx = x;
      cy = y;
      prevC = 'Q';
      continue;
    }
    if (upper === 'T') {
      const x1 = prevC === 'Q' || prevC === 'T' ? 2 * cx - ctrlX : cx;
      const y1 = prevC === 'Q' || prevC === 'T' ? 2 * cy - ctrlY : cy;
      const x = rel ? cx + p[0] : p[0];
      const y = rel ? cy + p[1] : p[1];
      add(x1, y1);
      add(x, y);
      ctrlX = x1;
      ctrlY = y1;
      cx = x;
      cy = y;
      prevC = 'T';
      continue;
    }
    if (upper === 'A') {
      const x = rel ? cx + p[5] : p[5];
      const y = rel ? cy + p[6] : p[6];
      add(x, y);
      cx = x;
      cy = y;
      prevC = 'A';
      arcs += 1;
      continue;
    }
  }

  const ok = Number.isFinite(minX) && Number.isFinite(minY);
  return {
    bbox: ok ? { minX, minY, maxX, maxY } : null,
    start: { x: sx, y: sy },
    numbers: nums,
    arcs,
  };
}

// -------------------------------------------------------------- SVG parsing

const PATH_RE = /<path\b([^>]*?)\/?>/g;
const ATTR_RE = /([a-zA-Z-]+)="([^"]*)"/g;

function parseSvg(text) {
  const vbMatch = text.match(/viewBox="([^"]+)"/);
  let viewBox = null;
  if (vbMatch) {
    const v = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (v.length === 4 && v.every(Number.isFinite)) {
      viewBox = { x: v[0], y: v[1], w: v[2], h: v[3] };
    }
  }
  const paths = [];
  let m;
  PATH_RE.lastIndex = 0;
  while ((m = PATH_RE.exec(text))) {
    const attrs = {};
    let a;
    ATTR_RE.lastIndex = 0;
    while ((a = ATTR_RE.exec(m[1]))) attrs[a[1]] = a[2];
    if (!attrs.d) continue;
    // vtracer always emits fill="" per path; hand-authored icons may use
    // fill="none" + stroke, in which case the stroke is the visible ink colour.
    const fillAttr = attrs.fill ? attrs.fill.toUpperCase() : '';
    const strokeAttr = attrs.stroke ? attrs.stroke.toUpperCase() : null;
    const ink = fillAttr && fillAttr !== 'NONE' ? fillAttr : strokeAttr || '#000000';
    paths.push({
      d: attrs.d,
      fill: ink,
      rawFill: fillAttr || null,
      stroke: strokeAttr,
      strokeWidth: attrs['stroke-width'] || null,
    });
  }
  return { viewBox, paths, width: viewBox ? viewBox.w : null };
}

function regionOf(bboxCenter, viewBox) {
  const { x, y, w, h } = viewBox;
  const rx = (bboxCenter.x - x) / w;
  const ry = (bboxCenter.y - y) / h;
  const col = rx < 1 / 3 ? 'L' : rx < 2 / 3 ? 'C' : 'R';
  const row = ry < 1 / 3 ? 'T' : ry < 2 / 3 ? 'M' : 'B';
  return `${col}${row}`;
}

// --------------------------------------------------------------- raster ops

function alphaBits(buf, width, height, threshold = 128) {
  const bits = new Uint8Array(width * height);
  for (let p = 0; p < width * height; p += 1) {
    bits[p] = buf[p * 4 + 3] >= threshold ? 1 : 0;
  }
  return bits;
}

function iou(a, b) {
  let inter = 0;
  let union = 0;
  for (let p = 0; p < a.length; p += 1) {
    if (a[p] || b[p]) union += 1;
    if (a[p] && b[p]) inter += 1;
  }
  return union ? inter / union : 0;
}

function maskArea(mask) {
  let n = 0;
  for (let p = 0; p < mask.length; p += 1) n += mask[p];
  return n;
}

function modalColor(buf, width, height) {
  const hist = new Map();
  for (let p = 0; p < width * height; p += 1) {
    if (buf[p * 4 + 3] < 200) continue;
    const key = `${buf[p * 4]},${buf[p * 4 + 1]},${buf[p * 4 + 2]}`;
    hist.set(key, (hist.get(key) || 0) + 1);
  }
  let best = null;
  let bestN = 0;
  for (const [key, n] of hist) {
    if (n > bestN) {
      bestN = n;
      best = key;
    }
  }
  if (!best) return null;
  return [Number(best.split(',')[0]), Number(best.split(',')[1]), Number(best.split(',')[2])];
}

function toHex([r, g, b]) {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

// ---------------------------------------------------------------- classify

const CATEGORY_META = {
  'baiyun-status': { label: '白云状态', group: 'status' },
  'black-cloud-status': { label: '黑云状态', group: 'status' },
  'entry-icons': { label: '入口图标', group: 'icon' },
  portraits: { label: '肖像', group: 'portrait' },
  'voice-call': { label: '通话按钮', group: 'ui' },
  'hand-authored': { label: '其它：手工图标（非 vtracer）', group: 'hand' },
  other: { label: '其它', group: 'other' },
};

function classify(rel, origin) {
  const parts = rel.split('/');
  const dir = parts.slice(0, -1).join('/');
  const base = path.basename(rel, '.svg');
  if (origin === 'hand') return 'hand-authored';
  if (dir === 'images/baiyun-status') return 'baiyun-status';
  if (dir === 'images/black-cloud-status') return 'black-cloud-status';
  if (dir === 'images' && /^icon-/.test(base)) return 'entry-icons';
  if (dir === 'images' && /portrait/.test(base)) return 'portraits';
  if (dir === 'voice-call') return 'voice-call';
  return 'other';
}

// ------------------------------------------------------------------- walker

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(abs, out);
    else if (entry.isFile() && entry.name.endsWith('.svg')) out.push(abs);
  }
  return out;
}

// --------------------------------------------------------------------- main

async function main() {
  const sharp = NO_RENDER ? null : loadSharp();
  const files = walk(VECTOR_DIR)
    .map((abs) => path.relative(VECTOR_DIR, abs).split(path.sep).join('/'))
    .sort();

  const byCategory = new Map();
  const records = [];
  const pathDB = [];

  for (const rel of files) {
    const abs = path.join(VECTOR_DIR, rel);
    const buf = fs.readFileSync(abs);
    const text = buf.toString('utf8');
    const { viewBox, paths } = parseSvg(text);
    const origin = /visioncortex VTracer/.test(text) ? 'vtracer' : 'hand';
    const category = classify(rel, origin);
    if (!byCategory.has(category)) byCategory.set(category, []);
    byCategory.get(category).push(rel);

    const vb = viewBox || { x: 0, y: 0, w: 1, h: 1 };
    const vbArea = vb.w * vb.h;
    const rows = [];
    const fillCount = new Map();
    let largeCount = 0;
    let arcCount = 0;
    let contentBox = null;

    for (let idx = 0; idx < paths.length; idx += 1) {
      const p = paths[idx];
      const parsed = parsePath(p.d);
      arcCount += parsed.arcs;
      const fill = p.fill || '#000000';
      fillCount.set(fill, (fillCount.get(fill) || 0) + 1);
      const bb = parsed.bbox;
      let row = null;
      if (bb) {
        const bw = bb.maxX - bb.minX;
        const bh = bb.maxY - bb.minY;
        const area = bw * bh;
        row = {
          i: idx,
          dLen: p.d.length,
          fill,
          // region per the brief: coarse placement of a path by where its `d` starts.
          region: regionOf(parsed.start, vb),
          regionC: regionOf({ x: (bb.minX + bb.maxX) / 2, y: (bb.minY + bb.maxY) / 2 }, vb),
          bw: round(bw, 1),
          bh: round(bh, 1),
          areaPct: round(area / vbArea, 4),
          small: p.d.length < 200,
          large: area / vbArea >= 0.5,
          cx: round((bb.minX + bb.maxX) / 2, 1),
          cy: round((bb.minY + bb.maxY) / 2, 1),
          bbox: { minX: round(bb.minX, 1), minY: round(bb.minY, 1), maxX: round(bb.maxX, 1), maxY: round(bb.maxY, 1) },
        };
        if (row.large) largeCount += 1;
        if (!contentBox) contentBox = { minX: bb.minX, minY: bb.minY, maxX: bb.maxX, maxY: bb.maxY };
        else {
          contentBox.minX = Math.min(contentBox.minX, bb.minX);
          contentBox.minY = Math.min(contentBox.minY, bb.minY);
          contentBox.maxX = Math.max(contentBox.maxX, bb.maxX);
          contentBox.maxY = Math.max(contentBox.maxY, bb.maxY);
        }
        const entry = { file: rel, category, index: idx, ...row, d: p.d };
        rows.push(entry);
        pathDB.push(entry);
      }
    }

    const fills = [...fillCount.keys()];
    const families = colorFamilies([...fillCount.entries()].map(([hex, n]) => ({ hex, paths: n })));
    // The torso/paper is the single path that covers the biggest share of the
    // canvas — more reliable than the modal raster colour, which can be stolen
    // by a large blush (baiyun/shy) or a big shadow.
    const bodyPath = rows.reduce((best, r) => (!best || r.areaPct > best.areaPct ? r : best), null);
    const torsoPaths = bodyPath
      ? rows.filter((r) => colorDistance(r.fill, bodyPath.fill) <= 18 && r.areaPct >= 0.01).map((r) => r.i)
      : [];
    const accentPaths = rows
      .filter((r) => isWarmAccent(r.fill) && r.areaPct >= 0.0004 && r.areaPct <= 0.05)
      .map((r) => ({ index: r.i, region: r.region, areaPct: r.areaPct, fill: r.fill, name: colorName(r.fill), dLen: r.dLen }));

    const rec = {
      rel,
      category,
      origin,
      viewBox: `0 0 ${vb.w} ${vb.h}`,
      w: vb.w,
      h: vb.h,
      bytes: buf.length,
      sha256: sha256(buf),
      paths: paths.length,
      smallPaths: rows.filter((r) => r.small).length,
      smallOrTiny: rows.filter((r) => r.small || r.areaPct < 0.05).length,
      largePaths: largeCount,
      uniqueFills: fills.length,
      colorFamilies: families.length,
      families: families.map((f) => ({ hex: f.hex, name: f.name, paths: f.paths })),
      fillList: [...fillCount.entries()].map(([hex, n]) => ({ hex, name: colorName(hex), paths: n })),
      bodyFill: bodyPath ? bodyPath.fill : null,
      bodyFillName: bodyPath ? colorName(bodyPath.fill) : null,
      bodyAreaPct: bodyPath ? bodyPath.areaPct : 0,
      torsoPaths,
      accentPaths,
      faceMix: rows
        .filter((r) => /M$/.test(r.regionC || ''))
        .reduce((acc, r) => {
          const c = colorClass(r.fill);
          acc[c] = (acc[c] || 0) + 1;
          return acc;
        }, {}),
      facePartCount: rows.filter((r) => /M$/.test(r.regionC || '') && r.small).length,
      regions: rows.reduce((acc, r) => {
        acc[r.region] = (acc[r.region] || 0) + 1;
        return acc;
      }, {}),
      contentBox: contentBox
        ? {
            minX: round(contentBox.minX, 1),
            minY: round(contentBox.minY, 1),
            maxX: round(contentBox.maxX, 1),
            maxY: round(contentBox.maxY, 1),
            w: round(contentBox.maxX - contentBox.minX, 1),
            h: round(contentBox.maxY - contentBox.minY, 1),
            fillRatio: round(
              ((contentBox.maxX - contentBox.minX) * (contentBox.maxY - contentBox.minY)) / vbArea,
              3,
            ),
          }
        : null,
      pathsDetail: rows.map(({ d, ...rest }) => rest),
    };
    rec.arcs = arcCount;
    records.push(rec);
  }

  // ------------------------------------------------------------ duplicate scan
  const byHash = new Map();
  for (const r of records) {
    if (!byHash.has(r.sha256)) byHash.set(r.sha256, []);
    byHash.get(r.sha256).push(r.rel);
  }
  const duplicates = [...byHash.entries()].filter(([, list]) => list.length > 1).map(([hash, list]) => ({ hash, files: list }));

  // exact duplicate *path* data across files (identical traced component)
  const byPathHash = new Map();
  for (const p of pathDB) {
    const h = sha256(p.d);
    if (!byPathHash.has(h)) byPathHash.set(h, { d: p.d, dLen: p.dLen, fill: p.fill, fillName: colorName(p.fill), areaPct: p.areaPct, region: p.region, files: new Set() });
    byPathHash.get(h).files.add(p.file);
  }
  const sharedExactPaths = [...byPathHash.values()]
    .filter((v) => v.files.size > 1)
    .map((v) => ({ ...v, files: [...v.files].sort() }))
    .sort((a, b) => b.files.length - a.files.length || b.areaPct - a.areaPct);

  // ------------------------------------------------- raster similarity + parts
  let renderInfo = { available: false };
  const partClusters = [];

  if (sharp) {
    const renderCache = new Map();
    const rasters = new Map();
    const SIZE = 96;
    const SUPER = 160;

    /** Crop a mask to its alpha bbox and fit it into out×out (aspect kept). */
    const normalizeMask = (mask, w, h, out) => {
      let x0 = w;
      let y0 = h;
      let x1 = -1;
      let y1 = -1;
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          if (!mask[y * w + x]) continue;
          if (x < x0) x0 = x;
          if (y < y0) y0 = y;
          if (x > x1) x1 = x;
          if (y > y1) y1 = y;
        }
      }
      const res = new Uint8Array(out * out);
      if (x1 < x0) return res;
      const cw = x1 - x0 + 1;
      const ch = y1 - y0 + 1;
      const scale = Math.min(out / cw, out / ch);
      const dw = Math.max(1, Math.round(cw * scale));
      const dh = Math.max(1, Math.round(ch * scale));
      const ox = Math.floor((out - dw) / 2);
      const oy = Math.floor((out - dh) / 2);
      for (let dy = 0; dy < dh; dy += 1) {
        const sy = y0 + Math.min(ch - 1, Math.floor((dy / dh) * ch));
        for (let dx = 0; dx < dw; dx += 1) {
          const sx = x0 + Math.min(cw - 1, Math.floor((dx / dw) * cw));
          if (mask[sy * w + sx]) res[(oy + dy) * out + ox + dx] = 1;
        }
      }
      return res;
    };

    const renderFile = async (rec) => {
      if (rasters.has(rec.rel)) return rasters.get(rec.rel);
      const abs = path.join(VECTOR_DIR, rec.rel);
      // viewBox-aligned raster (absolute placement matters for overlays)
      const { data } = await sharp(fs.readFileSync(abs), { density: 96 })
        .resize(SUPER, SUPER, { fit: 'fill' })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const alpha = new Uint8Array(SUPER * SUPER);
      for (let p = 0; p < SUPER * SUPER; p += 1) alpha[p] = data[p * 4 + 3] >= 128 ? 1 : 0;
      const modal = modalColor(data, SUPER, SUPER);
      // Prefer the colour of the largest path (the torso); fall back to modal.
      const bodyRgb = rec.bodyFill ? hexToRgb(rec.bodyFill) : modal;
      const body = new Uint8Array(SUPER * SUPER);
      if (bodyRgb) {
        for (let p = 0; p < SUPER * SUPER; p += 1) {
          if (data[p * 4 + 3] < 180) continue;
          const d =
            (data[p * 4] - bodyRgb[0]) ** 2 + (data[p * 4 + 1] - bodyRgb[1]) ** 2 + (data[p * 4 + 2] - bodyRgb[2]) ** 2;
          body[p] = d <= 30 * 30 ? 1 : 0;
        }
      }
      const out = {
        alpha,
        body,
        alphaN: normalizeMask(alpha, SUPER, SUPER, SIZE),
        bodyN: normalizeMask(body, SUPER, SUPER, SIZE),
        bodyHex: bodyRgb ? toHex(bodyRgb) : null,
        bodyAreaPct: round(maskArea(body) / (SUPER * SUPER), 3),
        silhouetteAreaPct: round(maskArea(alpha) / (SUPER * SUPER), 3),
        bodyShareOfInk: round(maskArea(body) / Math.max(1, maskArea(alpha)), 3),
      };
      rasters.set(rec.rel, out);
      return out;
    };

    for (const rec of records) {
      const r = await renderFile(rec);
      rec.raster = {
        bodyHex: r.bodyHex,
        bodyName: r.bodyHex ? colorName(r.bodyHex) : null,
        bodyAreaPct: r.bodyAreaPct,
        silhouetteAreaPct: r.silhouetteAreaPct,
        bodyShareOfInk: r.bodyShareOfInk,
      };
      if (rec.category === 'baiyun-status' || rec.category === 'black-cloud-status') {
        rec.raster.bodyPct = round(r.bodyShareOfInk * 100, 1);
      }
    }

    // Torso shape mask: render *only* the largest path (the body silhouette),
    // then crop to its bbox and fit it into 96x96. Colour-independent, so a
    // white cloud and a black cloud can be compared directly.
    const torsoMasks = new Map();
    for (const rec of records) {
      const parts = pathDB.filter((p) => p.file === rec.rel);
      if (!parts.length) continue;
      const biggest = parts.reduce((a, b) => (b.areaPct > a.areaPct ? b : a), parts[0]);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${rec.w} ${rec.h}"><path d="${biggest.d}" fill="#000000"/></svg>`;
      // eslint-disable-next-line no-await-in-loop
      const { data } = await sharp(Buffer.from(svg))
        .resize(SUPER, SUPER, { fit: 'fill' })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const mask = new Uint8Array(SUPER * SUPER);
      for (let p = 0; p < SUPER * SUPER; p += 1) mask[p] = data[p * 4 + 3] >= 128 ? 1 : 0;
      torsoMasks.set(rec.rel, { mask: normalizeMask(mask, SUPER, SUPER, SIZE), index: biggest.index, areaPct: biggest.areaPct });
      rec.torsoShape = {
        pathIndex: biggest.index,
        pathAreaPct: round(biggest.areaPct, 3),
        fill: biggest.fill,
        region: biggest.region,
      };
    }

    // pairwise similarity inside each category
    const similarity = {};

    const groupsFrom = (rels, threshold, getMask) => {
      const parent = rels.map((_, i) => i);
      const find = (i) => {
        while (parent[i] !== i) {
          parent[i] = parent[parent[i]];
          i = parent[i];
        }
        return i;
      };
      for (let a = 0; a < rels.length; a += 1) {
        for (let b = a + 1; b < rels.length; b += 1) {
          const va = iou(getMask(rels[a]), getMask(rels[b]));
          if (va >= threshold) {
            const ra = find(a);
            const rb = find(b);
            if (ra !== rb) parent[rb] = ra;
          }
        }
      }
      const buckets = new Map();
      rels.forEach((rel, i) => {
        const root = find(i);
        if (!buckets.has(root)) buckets.set(root, []);
        buckets.get(root).push(path.basename(rel, '.svg'));
      });
      return [...buckets.values()].sort((x, y) => y.length - x.length);
    };

    for (const [category, rels] of byCategory) {
      if (rels.length < 2) continue;
      const pairs = [];
      for (let a = 0; a < rels.length; a += 1) {
        for (let b = a + 1; b < rels.length; b += 1) {
          const ra = rasters.get(rels[a]);
          const rb = rasters.get(rels[b]);
          pairs.push({
            a: path.basename(rels[a], '.svg'),
            b: path.basename(rels[b], '.svg'),
            silhouette: round(iou(ra.alphaN, rb.alphaN), 3),
            body: round(iou(ra.bodyN, rb.bodyN), 3),
            torso: round(iou(torsoMasks.get(rels[a]).mask, torsoMasks.get(rels[b]).mask), 3),
            silhouetteVB: round(iou(ra.alpha, rb.alpha), 3),
          });
        }
      }
      const bodyScores = pairs.map((p) => p.body);
      const silScores = pairs.map((p) => p.silhouette);
      const torsoScores = pairs.map((p) => p.torso);
      const silVB = pairs.map((p) => p.silhouetteVB);
      const sortedByBody = [...pairs].sort((x, y) => y.torso - x.torso);
      const stats = (l) => ({
        min: round(Math.min(...l), 3),
        median: round(median(l), 3),
        mean: round(mean(l), 3),
        max: round(Math.max(...l), 3),
      });
      similarity[category] = {
        n: rels.length,
        pairs: pairs.length,
        // normalised = content bbox cropped + aspect kept -> pure shape identity
        torso: stats(torsoScores),
        body: stats(bodyScores),
        silhouette: stats(silScores),
        // raw viewBox alignment = what you get if you just stack the SVGs
        silhouetteVB: stats(silVB),
        top: sortedByBody.slice(0, 8),
        bottom: sortedByBody.slice(-5).reverse(),
        // connected components at several thresholds
        torsoGroups: [0.8, 0.85, 0.9, 0.95].map((t) => {
          const groups = groupsFrom(rels, t, (r) => torsoMasks.get(r).mask);
          return { threshold: t, count: groups.length, sizes: groups.map((g) => g.length), groups };
        }),
        bodyGroups: [0.85, 0.9].map((t) => {
          const groups = groupsFrom(rels, t, (r) => rasters.get(r).bodyN);
          return { threshold: t, count: groups.length, sizes: groups.map((g) => g.length), groups };
        }),
      };

      // near-duplicate drawings (same art, tiny quantisation differences)
      const nearDup = pairs
        .filter((p) => p.body >= 0.97 && p.silhouette >= 0.97)
        .map((p) => ({ a: p.a, b: p.b, body: p.body, silhouette: p.silhouette }));
      if (nearDup.length) similarity[category].nearDuplicates = nearDup;
    }

    // same mood, white cloud vs black cloud: is the black form a recolour?
    const baiyunRels = byCategory.get('baiyun-status') || [];
    const blackRels = byCategory.get('black-cloud-status') || [];
    const crossForm = [];
    for (const rel of baiyunRels) {
      const mood = path.basename(rel, '.svg');
      const twin = blackRels.find((r) => path.basename(r, '.svg') === mood);
      if (!twin) continue;
      const ra = rasters.get(rel);
      const rb = rasters.get(twin);
      crossForm.push({
        mood,
        torso: round(iou(torsoMasks.get(rel).mask, torsoMasks.get(twin).mask), 3),
        body: round(iou(ra.bodyN, rb.bodyN), 3),
        silhouette: round(iou(ra.alphaN, rb.alphaN), 3),
        silhouetteVB: round(iou(ra.alpha, rb.alpha), 3),
        bodyHexA: ra.bodyHex,
        bodyHexB: rb.bodyHex,
      });
    }
    const crossSil = crossForm.map((c) => c.silhouette);
    const crossTorso = crossForm.map((c) => c.torso);
    const stats = (l) => ({
      min: round(Math.min(...l), 3),
      median: round(median(l), 3),
      mean: round(mean(l), 3),
      max: round(Math.max(...l), 3),
    });
    renderInfo.crossForm = {
      pairs: crossForm.sort((a, b) => b.torso - a.torso),
      torso: stats(crossTorso),
      silhouette: stats(crossSil),
    };
    renderInfo.similarity = similarity;

    // --------------------------------------------------- part descriptors
    const renderPartMask = async (entry, size = 32) => {
      const bb = entry.bbox;
      const padW = entry.bw * 0.02 + 0.5;
      const padH = entry.bh * 0.02 + 0.5;
      const x = bb.minX - padW;
      const y = bb.minY - padH;
      const w = Math.max(entry.bw + padW * 2, 0.5);
      const h = Math.max(entry.bh + padH * 2, 0.5);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}"><path d="${entry.d}" fill="#000000"/></svg>`;
      const key = `part|${entry.file}|${entry.index}`;
      if (renderCache.has(key)) return renderCache.get(key);
      const { data } = await sharp(Buffer.from(svg))
        .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const mask = new Uint8Array(size * size);
      for (let p = 0; p < mask.length; p += 1) mask[p] = data[p * 4 + 3] >= 40 ? 1 : 0;
      const res = { mask, size, ink: maskArea(mask) / mask.length };
      renderCache.set(key, res);
      return res;
    };

    const GROUP_OF = {
      'baiyun-status': 'status',
      'black-cloud-status': 'status',
      'entry-icons': 'icon',
      portraits: 'portrait',
      'voice-call': 'ui',
      'hand-authored': 'hand',
      other: 'other',
    };

    const candidates = pathDB.filter((p) => p.category !== 'other' && (p.small || p.areaPct < 0.05) && p.areaPct > 0.00002);
    const enriched = [];
    for (const c of candidates) {
      const rec = records.find((r) => r.rel === c.file);
      const desc = await renderPartMask(c);
      enriched.push({
        ...c,
        ...desc,
        aspect: c.bw / Math.max(c.bh, 0.01),
        relSize: (c.bw * c.bh) / (rec.w * rec.w),
        cclass: colorClass(c.fill),
        group: GROUP_OF[c.category],
      });
    }
    enriched.sort((a, b) => b.relSize - a.relSize);

    // Greedy, translation-invariant shape clustering. Descriptors are rendered
    // from each path's own bbox, so identical shapes in different places match.
    const buildClusters = (threshold, pool = enriched) => {
      const list = [];
      for (const cand of pool) {
        let best = null;
        let bestIou = 0;
        for (const cl of list) {
          if (cl.rep.cclass !== cand.cclass) continue;
          if (cl.rep.group !== cand.group) continue;
          const ratio = cand.aspect / cl.rep.aspect;
          if (ratio < 0.75 || ratio > 1.33) continue;
          const sizeRatio = cand.relSize / Math.max(cl.rep.relSize, 1e-9);
          if (sizeRatio < 0.35 || sizeRatio > 2.8) continue;
          const sim = iou(cand.mask, cl.rep.mask);
          if (sim > bestIou) {
            bestIou = sim;
            best = cl;
          }
        }
        if (best && bestIou >= threshold) best.members.push(cand);
        else list.push({ rep: cand, members: [cand] });
      }
      return list;
    };

    const clusters = buildClusters(0.9);
    const clusterSweep = [0.95, 0.9, 0.85, 0.8].map((t) => {
      const list = buildClusters(t);
      const multi = list.filter((cl) => new Set(cl.members.map((m) => m.file)).size >= 2);
      const multi3 = multi.filter((cl) => new Set(cl.members.map((m) => m.file)).size >= 3);
      const covered = multi.reduce((a, cl) => a + cl.members.length, 0);
      const byGroup = {};
      for (const cl of multi3) {
        for (const m of cl.members) {
          byGroup[m.group] = (byGroup[m.group] || 0) + 1;
        }
      }
      return {
        threshold: t,
        clusters: list.length,
        multiFileClusters: multi.length,
        multiFile3Clusters: multi3.length,
        coverage: round(covered / enriched.length, 3),
        coveredPartsByGroup: byGroup,
      };
    });

    // Face-band parts for the cloud sets: this is the pool a style system would
    // actually borrow from (eyes / mouths / blush), not hair fragments.
    const statusPool = enriched.filter(
      (e) => e.group === 'status' && e.regionC && /M$/.test(e.regionC) && e.cclass !== 'white' && e.small,
    );
    const statusClusters = buildClusters(0.8, statusPool)
      .map((cl) => ({ ...cl, fileCount: new Set(cl.members.map((m) => m.file)).size }))
      .filter((cl) => cl.fileCount >= 3)
      .sort((a, b) => b.fileCount - a.fileCount || b.members.length - a.members.length);

    renderInfo.statusPartPool = {
      candidates: statusPool.length,
      clusters: statusClusters.length,
      reusable: statusClusters.map((cl) => ({
        files: cl.fileCount,
        occurrences: cl.members.length,
        colorClass: cl.rep.cclass,
        regions: cl.members.reduce((acc, m) => {
          acc[m.region] = (acc[m.region] || 0) + 1;
          return acc;
        }, {}),
        samples: cl.members.slice(0, 4).map((m) => ({ file: m.file, fill: m.fill, areaPct: round(m.areaPct, 4) })),
      })),
    };

    clusters.sort((a, b) => b.members.length - a.members.length);
    clusters.forEach((cl, idx) => {
      const files = new Set(cl.members.map((m) => m.file));
      const regions = {};
      const colors = {};
      for (const m of cl.members) {
        regions[m.region] = (regions[m.region] || 0) + 1;
        colors[m.fill] = (colors[m.fill] || 0) + 1;
      }
      partClusters.push({
        id: idx + 1,
        occurrences: cl.members.length,
        files: files.size,
        families: [...new Set(cl.members.map((m) => colorName(m.fill)))],
        colorClasses: [...new Set(cl.members.map((m) => m.cclass))],
        regionHistogram: regions,
        colorHistogram: colors,
        repAreaPct: round(cl.rep.areaPct, 4),
        samples: cl.members.slice(0, 6).map((m) => ({
          file: m.file,
          index: m.index,
          region: m.region,
          fill: m.fill,
          areaPct: round(m.areaPct, 4),
          dLen: m.dLen,
        })),
        byCategory: [...new Set(cl.members.map((m) => m.category))],
        rep: cl.rep,
      });
      cl.members.forEach((m) => {
        const rec = records.find((r) => r.rel === m.file);
        if (!rec.partClusters) rec.partClusters = [];
        rec.partClusters.push(idx + 1);
      });
    });

    Object.assign(renderInfo, {
      available: true,
      size: SIZE,
      candidates: enriched.length,
      clusters: clusters.length,
      reusableClusters: partClusters.filter((c) => c.files >= 3).length,
      clusterSweep,
    });

    // ------------------------------------------------ contact sheets + parts
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const sheets = [];

    const sheetFor = async (category, title) => {
      const rels = byCategory.get(category) || [];
      if (!rels.length) return null;
      const cols = Math.min(6, rels.length);
      const rows = Math.ceil(rels.length / cols);
      const cellW = 196;
      const cellH = 216;
      const headerH = 64;
      const W = cols * cellW;
      const H = headerH + rows * cellH;
      const composites = [];
      for (let i = 0; i < rels.length; i += 1) {
        const rec = records.find((r) => r.rel === rels[i]);
        const px = (i % cols) * cellW + 8;
        const py = headerH + Math.floor(i / cols) * cellH + 6;
        const png = await sharp(fs.readFileSync(path.join(VECTOR_DIR, rels[i])), { density: 96 })
          .resize(168, 168, {
            fit: 'contain',
            background: { r: 255, g: 255, b: 255, alpha: 0 },
          })
          .png()
          .toBuffer();
        composites.push({ input: png, left: px + 6, top: py + 4 });
        composites.push({
          input: Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${168}" height="${168}"><rect x="0.5" y="0.5" width="167" height="167" fill="none" stroke="#E2E4EA" stroke-width="1"/></svg>`,
          ),
          left: px + 6,
          top: py + 4,
        });
      }
      const labels = rels
        .map((rel, i) => {
          const rec = records.find((r) => r.rel === rel);
          const x = (i % cols) * cellW + cellW / 2;
          const y = headerH + Math.floor(i / cols) * cellH + 194;
          const name = path.basename(rel, '.svg');
          return `<text x="${x}" y="${y}" font-family="Arial, Helvetica, sans-serif" font-size="12.5" fill="#2B2E36" text-anchor="middle">${name}</text>
<text x="${x}" y="${y + 13}" font-family="Arial, Helvetica, sans-serif" font-size="10" fill="#7A7F8C" text-anchor="middle">${rec.paths}p / ${rec.uniqueFills}c / ${Math.round(rec.bytes / 1024)}KB</text>`;
        })
        .join('');
      const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">

<text x="16" y="30" font-family="Arial, Helvetica, sans-serif" font-size="17" font-weight="600" fill="#1E2127">${title}</text>
<text x="16" y="50" font-family="Arial, Helvetica, sans-serif" font-size="11.5" fill="#7A7F8C">${rels.length} files · p = paths, c = unique fills · rendered from assets/vector</text>
${labels}
</svg>`;
      const base = sharp({ create: { width: W, height: H, channels: 4, background: '#FBFAF7' } });
      const file = path.join(OUT_DIR, `${category}.png`);
      await base.composite([...composites, { input: Buffer.from(overlay), left: 0, top: 0 }]).png().toFile(file);
      const entry = { category, title, file: `screenshots/after-unify/assets/${category}.png`, files: rels.length, cols, rows };
      sheets.push(entry);
      return entry;
    };

    const SHEET_TITLES = {
      'baiyun-status': 'Baiyun (white cloud) — 24 mood states',
      'black-cloud-status': 'Black cloud — 24 mood states',
      'entry-icons': 'Entry icons — home grid glyphs',
      portraits: 'Portraits — me + you',
      'voice-call': 'Voice call — buttons + avatar',
      'hand-authored': 'Hand-authored icons (not vtracer output)',
    };
    for (const [category, title] of Object.entries(SHEET_TITLES)) {
      // eslint-disable-next-line no-await-in-loop
      await sheetFor(category, title);
    }

    // component sheet: face-band parts of the cloud states, threshold 0.8
    const top = statusClusters.slice(0, 24);
    if (top.length) {
      const cols = 6;
      const rows = Math.ceil(top.length / cols);
      const cellW = 190;
      const cellH = 200;
      const headerH = 74;
      const W = cols * cellW;
      const H = headerH + rows * cellH;
      const comps = [];
      for (let i = 0; i < top.length; i += 1) {
        const rep = top[i].rep;
        const pad = rep.bw * 0.12 + 1;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${rep.bbox.minX - pad} ${rep.bbox.minY - pad} ${rep.bw + pad * 2} ${rep.bh + pad * 2}"><path d="${rep.d}" fill="${rep.fill}"/></svg>`;
        const png = await sharp(Buffer.from(svg))
          .resize(140, 140, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .png()
          .toBuffer();
        const px = (i % cols) * cellW + 10;
        const py = headerH + Math.floor(i / cols) * cellH + 8;
        comps.push({ input: png, left: px + 15, top: py });
      }
      const tileBg = [];
      for (let i = 0; i < top.length; i += 1) {
        const px = (i % cols) * cellW + 25;
        const py = headerH + Math.floor(i / cols) * cellH + 8;
        tileBg.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140"><rect width="140" height="140" rx="8" fill="#EDEFF3"/></svg>`), left: px, top: py });
      }
      const labels = top
        .map((cl, i) => {
          const x = (i % cols) * cellW + cellW / 2;
          const y = headerH + Math.floor(i / cols) * cellH + 166;
          const regions = Object.entries(
            cl.members.reduce((acc, m) => {
              acc[m.regionC] = (acc[m.regionC] || 0) + 1;
              return acc;
            }, {}),
          )
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([k, v]) => `${k}:${v}`)
            .join(' ');
          const sample = path.basename(cl.rep.file, '.svg');
          return `<text x="${x}" y="${y}" font-family="Arial, Helvetica, sans-serif" font-size="12" fill="#2B2E36" text-anchor="middle">${cl.rep.cclass} · ${cl.fileCount} states / ${cl.members.length} paths</text>
<text x="${x}" y="${y + 13}" font-family="Arial, Helvetica, sans-serif" font-size="9.5" fill="#7A7F8C" text-anchor="middle">${regions} · e.g. ${sample}</text>`;
        })
        .join('');
      const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<text x="16" y="28" font-family="Arial, Helvetica, sans-serif" font-size="17" font-weight="600" fill="#1E2127">Cloud face parts — shape families (IoU ≥ 0.8, translation-invariant)</text>
<text x="16" y="47" font-family="Arial, Helvetica, sans-serif" font-size="11.5" fill="#7A7F8C">one representative per cluster · 32×32 mask descriptors · no two states share an identical part, these are nearest relatives</text>
<text x="16" y="64" font-family="Arial, Helvetica, sans-serif" font-size="11.5" fill="#7A7F8C">${statusClusters.length} families cover ${statusClusters.reduce((a, c) => a + c.members.length, 0)} of ${statusPool.length} face-band small paths across the 48 cloud states</text>
${labels}
</svg>`;
      await sharp({ create: { width: W, height: H, channels: 4, background: '#FBFAF7' } })
        .composite([...tileBg, ...comps, { input: Buffer.from(overlay), left: 0, top: 0 }])
        .png()
        .toFile(path.join(OUT_DIR, 'components.png'));
      sheets.push({
        category: 'components',
        title: 'Cloud face parts — shape families',
        file: 'screenshots/after-unify/assets/components.png',
        files: top.length,
        cols,
        rows,
      });
    }

    // torso matrix sheets: largest-path mask IoU inside each cloud set
    for (const cat of ['baiyun-status', 'black-cloud-status']) {
      const rels = byCategory.get(cat) || [];
      if (!rels.length) continue;
      const cell = 40;
      const pad = 104;
      const W = pad + rels.length * cell + 14;
      const H = pad + rels.length * cell + 14;
      const cells = [];
      for (let a = 0; a < rels.length; a += 1) {
        for (let b = 0; b < rels.length; b += 1) {
          const v = a === b ? 1 : iou(torsoMasks.get(rels[a]).mask, torsoMasks.get(rels[b]).mask);
          const shade = Math.round(243 - v * 205);
          const color = `rgb(${shade},${shade + 3},${Math.min(255, shade + 9)})`;
          cells.push(`<rect x="${pad + b * cell}" y="${pad + a * cell}" width="${cell - 1}" height="${cell - 1}" fill="${color}"/>`);
        }
      }
      const labels = rels
        .map((rel, i) => {
          const n = path.basename(rel, '.svg');
          return `<text x="${pad - 5}" y="${pad + i * cell + 24}" font-family="Arial" font-size="8.5" fill="#2B2E36" text-anchor="end">${n}</text>
<text x="${pad + i * cell + 22}" y="${pad - 6}" font-family="Arial" font-size="8.5" fill="#2B2E36" transform="rotate(-62 ${pad + i * cell + 22} ${pad - 6})">${n}</text>`;
        })
        .join('');
      const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<text x="12" y="24" font-family="Arial" font-size="14" font-weight="600" fill="#1E2127">${cat} — torso (largest path) shape IoU, content-normalised</text>
<text x="12" y="42" font-family="Arial" font-size="10.5" fill="#7A7F8C">darker = more shared body shape · 1.0 on the diagonal · off-diagonal blobs show the pose families</text>
${cells.join('')}
${labels}
</svg>`;
      const file = `${cat === 'baiyun-status' ? 'baiyun' : 'black-cloud'}-torso-iou.png`;
      await sharp({ create: { width: W, height: H, channels: 4, background: '#FFFFFF' } })
        .composite([{ input: Buffer.from(overlay), left: 0, top: 0 }])
        .png()
        .toFile(path.join(OUT_DIR, file));
      sheets.push({
        category: 'torso-iou',
        title: `${cat} torso IoU matrix`,
        file: `screenshots/after-unify/assets/${file}`,
        files: rels.length,
      });
    }

    // ------------------------------------------------- layer split demonstration
    // Approximate decomposition: "face band" = path whose bbox centre sits in the
    // middle row and is short/小. Everything else is treated as torso + props.
    const demoStates = [
      ['baiyun-status', 'calm'],
      ['baiyun-status', 'shy'],
      ['baiyun-status', 'surprised'],
      ['black-cloud-status', 'calm'],
    ];
    {
      const cellW = 250;
      const cellH = 286;
      const cols = 3;
      const headerH = 104;
      const W = cols * cellW;
      const H = headerH + demoStates.length * cellH;
      const comps = [];
      const panelTitles = ['full drawing', 'torso layer', 'those parts only'];
      for (let row = 0; row < demoStates.length; row += 1) {
        const [cat, name] = demoStates[row];
        const rec = records.find((r) => r.rel.endsWith(`${cat}/${name}.svg`));
        if (!rec) continue;
        const text = fs.readFileSync(path.join(VECTOR_DIR, rec.rel), 'utf8');
        const parsed = parseSvg(text);
        const faceIdx = new Set(
          rec.pathsDetail.filter((p) => /M$/.test(p.regionC || '') && p.areaPct < 0.045).map((p) => p.i),
        );
        const allIdx = new Set(parsed.paths.map((_, i) => i));
        const torsoIdx = new Set([...allIdx].filter((i) => !faceIdx.has(i)));
        const sets = [allIdx, torsoIdx, faceIdx];
        for (let col = 0; col < 3; col += 1) {
          const body = parsed.paths
            .map((p, i) => (sets[col].has(i) ? `<path d="${p.d}" fill="${p.fill || '#000000'}"/>` : ''))
            .join('');
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${rec.w} ${rec.h}">${body}</svg>`;
          // eslint-disable-next-line no-await-in-loop
          const png = await sharp(Buffer.from(svg))
            .resize(214, 214, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .png()
            .toBuffer();
          const px = col * cellW + 18;
          const py = headerH + row * cellH + 8;
          comps.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="214" height="214"><rect width="214" height="214" rx="10" fill="${col === 2 ? '#EDEFF3' : '#FFFFFF'}"/><rect x="0.5" y="0.5" width="213" height="213" rx="10" fill="none" stroke="#E2E4EA"/></svg>`), left: px, top: py });
          comps.push({ input: png, left: px, top: py });
          comps.push({
            input: Buffer.from(
              `<svg xmlns="http://www.w3.org/2000/svg" width="214" height="18"><text x="107" y="13" font-family="Arial" font-size="10.5" fill="#4A4F5C" text-anchor="middle">${panelTitles[col]}</text></svg>`,
            ),
            left: px,
            top: py + 216,
          });
          if (col === 0) {
            comps.push({
              input: Buffer.from(
                `<svg xmlns="http://www.w3.org/2000/svg" width="${cellW}" height="20"><text x="18" y="15" font-family="Arial" font-size="12" font-weight="600" fill="#1E2127">${name} · ${cat.replace('-status', '')}</text></svg>`,
              ),
              left: col * cellW,
              top: py + 234,
            });
          }
        }
      }
      const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<text x="16" y="30" font-family="Arial" font-size="17" font-weight="600" fill="#1E2127">Layer split test — what survives if you cut the face out</text>
<text x="16" y="50" font-family="Arial" font-size="11.5" fill="#7A7F8C">middle column keeps body / outline / ears / curls; right column = every path whose bbox centre is in the middle band and covers &lt; 4.5% of the canvas</text>
<text x="16" y="68" font-family="Arial" font-size="11.5" fill="#7A7F8C">this is an approximation, not a real layer map: vtracer stacks shading fragments, so a "part" is a group of paths, never a single one</text>
<text x="18" y="94" font-family="Arial" font-size="10.5" fill="#8A8F9C">· cut points are visible as holes / breaks at the neckline and cheeks ·</text>
</svg>`;
      await sharp({ create: { width: W, height: H, channels: 4, background: '#FBFAF7' } })
        .composite([...comps, { input: Buffer.from(overlay), left: 0, top: 0 }])
        .png()
        .toFile(path.join(OUT_DIR, 'layer-split-demo.png'));
      sheets.push({
        category: 'layer-split-demo',
        title: 'Layer split test',
        file: 'screenshots/after-unify/assets/layer-split-demo.png',
        files: demoStates.length,
      });
    }

    // ------------------------------------------------------ face close-up sheet
    {
      const cloudStates = [...(byCategory.get('baiyun-status') || []), ...(byCategory.get('black-cloud-status') || [])];
      const cols = 8;
      const rows = Math.ceil(cloudStates.length / cols);
      const cellW = 178;
      const cellH = 190;
      const headerH = 62;
      const W = cols * cellW;
      const H = headerH + rows * cellH;
      const comps = [];
      for (let i = 0; i < cloudStates.length; i += 1) {
        const rel = cloudStates[i];
        const rec = records.find((r) => r.rel === rel);
        const big = await sharp(fs.readFileSync(path.join(VECTOR_DIR, rel)), { density: 150 })
          .resize(360, 360, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .png()
          .toBuffer({ resolveWithObject: true });
        const crop = await sharp(big.data)
          .extract({ left: Math.round(360 * 0.16), top: Math.round(360 * 0.2), width: Math.round(360 * 0.68), height: Math.round(360 * 0.5) })
          .resize(160, 160, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .png()
          .toBuffer();
        const px = (i % cols) * cellW + 9;
        const py = headerH + Math.floor(i / cols) * cellH + 6;
        comps.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" rx="8" fill="#FFFFFF"/><rect x="0.5" y="0.5" width="159" height="159" rx="8" fill="none" stroke="#E2E4EA"/></svg>`), left: px, top: py });
        comps.push({ input: crop, left: px, top: py });
        comps.push({
          input: Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="16"><text x="80" y="12" font-family="Arial" font-size="9.5" fill="#4A4F5C" text-anchor="middle">${path.basename(rel, '.svg')} · ${rel.includes('black') ? 'black' : 'white'}</text></svg>`,
          ),
          left: px,
          top: py + 162,
        });
      }
      const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<text x="16" y="30" font-family="Arial" font-size="17" font-weight="600" fill="#1E2127">Face close-ups — 48 cloud states (the pool an expression library would be built from)</text>
<text x="16" y="50" font-family="Arial" font-size="11.5" fill="#7A7F8C">same crop for every file; visible differences = eyes / brows / mouth / blush / tears / props</text>
</svg>`;
      await sharp({ create: { width: W, height: H, channels: 4, background: '#FBFAF7' } })
        .composite([...comps, { input: Buffer.from(overlay), left: 0, top: 0 }])
        .png()
        .toFile(path.join(OUT_DIR, 'faces.png'));
      sheets.push({
        category: 'faces',
        title: 'Face close-ups',
        file: 'screenshots/after-unify/assets/faces.png',
        files: cloudStates.length,
      });
    }

    renderInfo.sheets = sheets;
  }
  // ----------------------------------------------------------------- summary
  const summary = {};
  for (const [category, rels] of byCategory) {
    const recs = records.filter((r) => r.category === category);
    summary[category] = {
      label: CATEGORY_META[category] ? CATEGORY_META[category].label : category,
      count: recs.length,
      avgPaths: round(mean(recs.map((r) => r.paths)), 1),
      avgSmallPaths: round(mean(recs.map((r) => r.smallPaths)), 1),
      avgUniqueFills: round(mean(recs.map((r) => r.uniqueFills)), 1),
      avgColorFamilies: round(mean(recs.map((r) => r.colorFamilies)), 1),
      avgBytes: Math.round(mean(recs.map((r) => r.bytes))),
      totalBytes: recs.reduce((a, r) => a + r.bytes, 0),
      viewBoxes: [...new Set(recs.map((r) => r.viewBox))],
      pathRange: [Math.min(...recs.map((r) => r.paths)), Math.max(...recs.map((r) => r.paths))],
      uniqueFillsRange: [Math.min(...recs.map((r) => r.uniqueFills)), Math.max(...recs.map((r) => r.uniqueFills))],
    };
    void rels;
  }

  const report = {
    generatedAt: new Date().toISOString(),
    root: 'app/assets/vector',
    fileCount: records.length,
    totalBytes: records.reduce((a, r) => a + r.bytes, 0),
    summary,
    duplicates,
    sharedExactPaths: sharedExactPaths.slice(0, 20),
    sharedExactPathCount: sharedExactPaths.length,
    render: renderInfo,
    partClusters: partClusters.map(({ rep, ...rest }) => rest),
    files: records,
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'asset-atlas.json'), JSON.stringify(report, null, 2), 'utf8');

  // auto markdown tables (copy-ready; ASSET_ATLAS.md keeps the analysis)
  const md = [];
  md.push('## Per-category summary (generated)\n');
  md.push('| 分类 | 数量 | 平均 path | 平均小 path | 平均唯一色 | 平均色族 | 平均字节 | viewBox | path 范围 |');
  md.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |');
  for (const [category, s] of Object.entries(summary)) {
    md.push(
      `| ${category} (${s.label}) | ${s.count} | ${s.avgPaths} | ${s.avgSmallPaths} | ${s.avgUniqueFills} | ${s.avgColorFamilies} | ${s.avgBytes} | ${s.viewBoxes.slice(0, 3).join(', ')}${s.viewBoxes.length > 3 ? '…' : ''} | ${s.pathRange[0]}–${s.pathRange[1]} |`,
    );
  }
  md.push('');
  md.push('## Per-file metrics (generated)\n');
  md.push('| file | cat | viewBox | bytes | paths | small | fills | families | regions |');
  md.push('| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |');
  for (const r of records) {
    const regions = Object.entries(r.regions)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}:${v}`)
      .join(' ');
    md.push(
      `| ${r.rel} | ${r.category} | ${r.viewBox} | ${r.bytes} | ${r.paths} | ${r.smallPaths} | ${r.uniqueFills} | ${r.colorFamilies} | ${regions} |`,
    );
  }
  md.push('');
  fs.writeFileSync(path.join(OUT_DIR, 'atlas-tables.md'), md.join('\n'), 'utf8');

  // ------------------------------------------------------------------ stdout
  console.log(`files: ${records.length}  bytes: ${(report.totalBytes / 1024).toFixed(0)} KB`);
  console.log(`duplicates (identical bytes): ${duplicates.length}  groups`);
  if (duplicates.length) for (const d of duplicates) console.log(`  dup ${d.files.join(' == ')}`);
  console.log(`identical path data reused across files: ${sharedExactPaths.length} groups`);
  for (const [category, s] of Object.entries(summary)) {
    console.log(
      `${category.padEnd(20)} n=${String(s.count).padStart(2)} paths=${s.avgPaths} small=${s.avgSmallPaths} fills=${s.avgUniqueFills} fam=${s.avgColorFamilies} bytes=${s.avgBytes} vb=${s.viewBoxes.length}`,
    );
  }
  if (renderInfo.available) {
    console.log(`raster: candidates=${renderInfo.candidates} clusters=${renderInfo.clusters} reusable=${renderInfo.reusableClusters}`);
    console.log('cluster sweep:');
    for (const s of renderInfo.clusterSweep) {
      console.log(`  IoU>=${s.threshold}: clusters=${s.clusters} multi-file=${s.multiFileClusters} (>=3 files ${s.multiFile3Clusters}) coverage=${(s.coverage * 100).toFixed(0)}%`);
    }
    console.log('torso shape groups (largest-path mask IoU):');
    for (const [category, sim] of Object.entries(renderInfo.similarity)) {
      const at = sim.torsoGroups.find((t) => t.threshold === 0.9);
      const at85 = sim.torsoGroups.find((t) => t.threshold === 0.85);
      console.log(
        `  ${category.padEnd(20)} torso med=${sim.torso.median} max=${sim.torso.max} | groups@0.85=${at85.count}[${at85.sizes.join(',')}] @0.9=${at.count}`,
      );
    }
    console.log('cross-form (baiyun vs black-cloud, same mood): torso', JSON.stringify(renderInfo.crossForm.torso), 'sil', JSON.stringify(renderInfo.crossForm.silhouette));
    console.log('top @0.9 clusters (cross-file path groups, exact-ish):');
    for (const c of partClusters.filter((x) => x.files >= 3).slice(0, 15)) {
      console.log(
        `  #${c.id} x${c.occurrences} in ${c.files} files  ${c.families.join('/')}  regions=${Object.keys(c.regionHistogram).join(',')}`,
      );
    }
  } else {
    console.log('raster sections skipped (sharp not available)');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
