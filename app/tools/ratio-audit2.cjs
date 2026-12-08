// Second pass: vertical fragility and scroll coverage.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const walk = (d, out = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', 'assets'].includes(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx?|jsx?)$/.test(e.name)) out.push(p);
  }
  return out;
};
const files = walk(src);
const text = new Map(files.map((f) => [f, fs.readFileSync(f, 'utf8')]));

// numeric heights between 100 and 500 (vertical fragility)
const heights = [];
for (const [f, t] of text) {
  t.split('\n').forEach((line, i) => {
    const m = line.match(/\bheight:\s*(\d{3,4})\b/);
    if (m && Number(m[1]) >= 120 && Number(m[1]) <= 500) heights.push({ f: path.relative(root, f), line: i + 1, v: Number(m[1]) });
  });
}
heights.sort((a, b) => b.v - a.v);
console.log('fixed numeric heights 120-500:', heights.length);
for (const h of heights.slice(0, 12)) console.log(`  ${h.v}\t${h.f}:${h.line}`);

// screens: scrollable or not
const screens = files.filter((f) => /src[\\/]screens[\\/]|src[\\/](memory|reading|theater|shiying|bodySignal|focus|chat)[\\/].*Screen\.tsx$/.test(f));
const scroll = screens.filter((f) => /<ScrollView|<FlatList|<SectionList/.test(text.get(f)));
console.log(`\nscreen files: ${screens.length}, with scroll container: ${scroll.length}`);
const noScroll = screens.filter((f) => !/<ScrollView|<FlatList|<SectionList/.test(text.get(f)));
console.log('no scroll container:');
for (const f of noScroll) console.log('  ' + path.relative(root, f));

// hero/mascot fixed blocks
const heroish = [];
for (const [f, t] of text) {
  if (/(hero|illustration|mascot|portrait|banner)/i.test(t) && /height:\s*\d{2,4}/.test(t)) heroish.push(path.relative(root, f));
}
console.log('\nfiles with hero/illustration + fixed height:', heroish.length);
for (const f of heroish.slice(0, 10)) console.log('  ' + f);
