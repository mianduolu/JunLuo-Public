#!/usr/bin/env node
'use strict';
/**
 * Renders the hand-authored character SVGs into one labelled contact sheet and
 * validates them. Read-only with respect to the assets: only writes the PNG.
 *
 *   node app/tools/render-character-samples.cjs [--src <dir>] [--out <file>]
 *
 * Default source: app/assets/vector/images/hand-authored
 * Default output: screenshots/after-unify/assets/characters.png
 *
 * Uses `sharp` from app/node_modules (already installed). If sharp is missing
 * the script exits with a clear message instead of silently skipping.
 */

const fs = require('fs');
const path = require('path');

function loadSharp() {
  const candidates = [
    'sharp',
    path.resolve(__dirname, '..', 'node_modules', 'sharp'),
    process.env.CHARACTER_SAMPLES_SHARP,
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      return require(c);
    } catch {
      /* try next */
    }
  }
  throw new Error(
    'sharp not found. Install it in app/ or set CHARACTER_SAMPLES_SHARP to a node_modules dir that has sharp.'
  );
}

const root = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? path.resolve(args[i + 1]) : fallback;
};

const SRC = argOf('--src', path.join(root, 'app', 'assets', 'vector', 'images', 'hand-authored'));
const OUT = argOf('--out', path.join(root, 'screenshots', 'after-unify', 'assets', 'characters.png'));

const GROUPS = [
  {
    title: 'Three-layer icon sets (cloud / hamster / prop / composed)',
    rows: [
      ['gift-cloud', 'gift-hamster', 'gift-prop', 'gift-composed'],
      ['with-you-cloud', 'with-you-hamster', 'with-you-prop', 'with-you-composed'],
      ['wallet-cloud', 'wallet-hamster', 'wallet-prop', 'wallet-composed'],
    ],
  },
  {
    title: 'Hamster poses (one file per cloud state)',
    rows: [
      ['hamster-idle', 'hamster-happy', 'hamster-thinking', 'hamster-surprised'],
      ['hamster-delighted', 'hamster-pressed', null, null],
    ],
  },
];

const COLS = 4;
const TILE = 170;
const GAP = 14;
const MARGIN = 26;
const LABEL_H = 26;
const TITLE_H = 34;

const NAME_COLOR = '#3C4557';
const MUTED = '#7A8296';
const BG = '#FBFCFE';
const CARD = '#FFFFFF';
const CARD_STROKE = '#E3E8F0';

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ---------------------------------------------------------------- validation

function validate(file, raw) {
  const problems = [];
  const name = path.basename(file);
  const m = raw.match(/viewBox\s*=\s*"([^"]+)"/);
  if (!m) {
    problems.push(`${name}: missing viewBox`);
  } else {
    const v = m[1].trim().split(/[\s,]+/).map(Number);
    if (v.length !== 4 || v.some((n) => !Number.isFinite(n))) {
      problems.push(`${name}: viewBox is not 4 numbers (${m[1]})`);
    } else if (v[2] !== v[3]) {
      problems.push(`${name}: viewBox is not square (${v[2]}x${v[3]})`);
    }
  }
  if (/<image\b/i.test(raw)) problems.push(`${name}: contains <image>`);
  if (/xlink:href|href\s*=\s*"(?!#)/i.test(raw)) problems.push(`${name}: external reference (href)`);
  if (/<script\b/i.test(raw)) problems.push(`${name}: contains <script>`);
  if (/url\(\s*['"]?https?:/i.test(raw)) problems.push(`${name}: remote url()`);
  if (/\bfont-family\b/i.test(raw)) problems.push(`${name}: uses font-family (should be pure vector)`);
  return problems;
}

// ---------------------------------------------------------------- rendering

function tileSvg(label, width, height) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
      `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${CARD}" stroke="${CARD_STROKE}"/>` +
      `<text x="${width / 2}" y="${height - 8}" text-anchor="middle" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="11" fill="${MUTED}">${esc(
        label
      )}</text>` +
      `</svg>`
  );
}

async function main() {
  const sharp = loadSharp();
  if (!fs.existsSync(SRC)) throw new Error(`source dir not found: ${SRC}`);

  const files = fs
    .readdirSync(SRC)
    .filter((f) => f.toLowerCase().endsWith('.svg'))
    .sort();
  if (files.length === 0) throw new Error(`no SVG files in ${SRC}`);

  const problems = [];
  const rendered = new Map();
  let totalBytes = 0;

  for (const f of files) {
    const full = path.join(SRC, f);
    const raw = fs.readFileSync(full, 'utf8');
    totalBytes += Buffer.byteLength(raw);
    problems.push(...validate(full, raw));
    try {
      const buf = await sharp(full, { density: 384 })
        .resize(TILE * 2, TILE * 2, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .resize(TILE, TILE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();
      rendered.set(path.parse(f).name, buf);
    } catch (e) {
      problems.push(`${f}: sharp could not parse/render (${e.message})`);
    }
  }

  // layout
  const sheetW = MARGIN * 2 + COLS * TILE + (COLS - 1) * GAP;
  const sheetH =
    MARGIN +
    GROUPS.reduce(
      (h, g, i) => h + TITLE_H + g.rows.length * (TILE + LABEL_H + GAP) + (i < GROUPS.length - 1 ? 18 : 0),
      0
    ) +
    MARGIN;

  const composites = [];
  let y = MARGIN;

  GROUPS.forEach((group) => {
    composites.push({
      input: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}" height="${TITLE_H}">` +
          `<text x="${MARGIN}" y="19" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="15" font-weight="600" fill="${NAME_COLOR}">${esc(
            group.title
          )}</text></svg>`
      ),
      left: 0,
      top: y,
    });
    y += TITLE_H;

    for (const row of group.rows) {
      row.forEach((name, col) => {
        const x = MARGIN + col * (TILE + GAP);
        if (!name) return;
        const buf = rendered.get(name);
        composites.push({ input: tileSvg(name, TILE, TILE + LABEL_H), left: x, top: y });
        if (buf) {
          composites.push({ input: buf, left: x, top: y, blend: 'over' });
        } else {
          composites.push({
            input: Buffer.from(
              `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}"><text x="${
                TILE / 2
              }" y="${TILE / 2}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="12" fill="#C0392B">missing</text></svg>`
            ),
            left: x,
            top: y,
          });
        }
      });
      y += TILE + LABEL_H + GAP;
    }
    y += 18;
  });

  // title block
  const header = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}" height="60">` +
      `<text x="${MARGIN}" y="26" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="20" font-weight="700" fill="${NAME_COLOR}">Hand-authored character assets · CHR-1</text>` +
      `<text x="${MARGIN}" y="47" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="12" fill="${MUTED}">${files.length} SVG · ${(
        totalBytes / 1024
      ).toFixed(1)} KB total · shared 96×96 viewBox · coral #FFA18A / blue #B2D9FF · transparent background</text>` +
      `</svg>`
  );

  const finalH = sheetH + 60;
  await sharp({
    create: { width: sheetW, height: finalH, channels: 4, background: BG },
  })
    .composite([{ input: header, left: 0, top: 0 }, ...composites.map((c) => ({ ...c, top: c.top + 60 }))])
    .png()
    .toFile(OUT);

  console.log(`contact sheet: ${OUT}`);
  console.log(`  ${sheetW}x${finalH}, ${files.length} svg, ${(totalBytes / 1024).toFixed(1)} KB`);
  if (problems.length) {
    console.log('\nVALIDATION PROBLEMS:');
    for (const p of problems) console.log('  ! ' + p);
    process.exitCode = 1;
  } else {
    console.log('validation: all SVG parse with sharp, square viewBox, no <image>, no external refs');
  }
  console.log(
    '\nrendered:\n' +
      files
        .map((f) => '  ' + f + '  ' + (fs.statSync(path.join(SRC, f)).size / 1024).toFixed(1) + ' KB')
        .join('\n')
  );
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
