// Duplication / structure metrics for the architecture review. Read-only.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const walk = (d, out = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'assets') continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx?|jsx?)$/.test(e.name)) out.push(p);
  }
  return out;
};
const files = walk(src);
const text = new Map(files.map((f) => [f, fs.readFileSync(f, 'utf8')]));
const rel = (f) => path.relative(root, f).replace(/\\/g, '/');
const hits = (re) => [...text.entries()].filter(([, t]) => re.test(t)).map(([f]) => f);

const report = [];
const row = (label, list) => report.push([label, list.length, list]);

row('files defining chip styles', hits(/\n\s{0,6}chip\w*:\s*\{/));
row('files defining segment styles', hits(/\n\s{0,6}segment\w*:\s*\{/));
row('files using <Modal', hits(/<Modal\b/));
row('files with bottom sheets / panels', hits(/BottomSheet|ActionSheet|SheetModal|PanelShell/));
row('files with date/time pickers', hits(/DateTimePicker|DayPicker|WheelPicker|CalendarStrip/));
row('files using <Switch', hits(/<Switch\b/));
row('files touching sqlite/storage', hits(/expo-sqlite|openDatabase|RKStorage|AsyncStorage/));
row('files calling model APIs', hits(/chat\/completions|streamChat|callModel|responses\/v1/));

for (const [label, n] of report) console.log(`${String(n).padStart(3)}  ${label}`);
console.log(`\ntotal source files: ${files.length}`);

// Locality: biggest files
const sizes = files.map((f) => [f, text.get(f).split('\n').length]).sort((a, b) => b[1] - a[1]);
console.log('\n-- 15 largest source files (lines) --');
for (const [f, n] of sizes.slice(0, 15)) console.log(`${String(n).padStart(5)}  ${rel(f)}`);

const over1k = sizes.filter(([, n]) => n > 1000);
console.log(`\nfiles > 1000 lines: ${over1k.length} (${over1k.reduce((a, [, n]) => a + n, 0)} lines)`);
console.log(`total source lines: ${sizes.reduce((a, [, n]) => a + n, 0)}`);

// Feature-ish in-page sections (components named *Feature / *Section / *Panel / *Card)
const featureFiles = files.filter((f) => /(Feature|Section|Panel|Card)\.tsx$/.test(f));
console.log(`\nin-page feature/section/panel/card components: ${featureFiles.length}`);

// Area map: top-level folders under src
const areas = new Map();
for (const f of files) {
  const parts = path.relative(src, f).split(path.sep);
  const area = parts.length === 1 ? '(root)' : parts[0];
  const cur = areas.get(area) || { files: 0, lines: 0 };
  cur.files += 1;
  cur.lines += text.get(f).split('\n').length;
  areas.set(area, cur);
}
console.log('\n-- areas --');
for (const [area, v] of [...areas.entries()].sort((a, b) => b[1].lines - a[1].lines)) {
  console.log(`${String(v.files).padStart(4)} files ${String(v.lines).padStart(6)} lines  ${area}`);
}
