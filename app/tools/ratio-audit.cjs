// Screen-ratio adaptation audit: what the layout actually depends on.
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
const count = (re) => [...text.values()].reduce((a, t) => a + (t.match(re) || []).length, 0);
const filesWith = (re) => [...text.entries()].filter(([, t]) => re.test(t)).map(([f]) => path.relative(root, f));

console.log('files scanned:', files.length);
console.log('useWindowDimensions files:', filesWith(/useWindowDimensions/).length);
console.log('Dimensions.get calls:', count(/Dimensions\.get/g));
console.log('useSafeAreaInsets files:', filesWith(/useSafeAreaInsets/).length);
console.log('aspectRatio uses:', count(/aspectRatio\s*:/g));
console.log("width: 'NN%' uses:", count(/width:\s*'\d{1,3}%'/g));
console.log('position absolute uses:', count(/position:\s*'absolute'/g));
console.log('flex: 1 uses:', count(/flex:\s*1\b/g));

// fixed sizes that are big enough to matter on small screens
const big = [];
for (const [f, t] of text) {
  const lines = t.split('\n');
  lines.forEach((line, i) => {
    const m = line.match(/\b(width|height|minWidth|minHeight|maxWidth|maxHeight):\s*(\d{3,4})\b/);
    if (m && Number(m[2]) >= 300) big.push({ file: path.relative(root, f), line: i + 1, prop: m[1], value: Number(m[2]) });
  });
}
big.sort((a, b) => b.value - a.value);
console.log('\nfixed sizes >= 300:', big.length);
for (const b of big.slice(0, 15)) console.log(`  ${b.value}\t${b.prop}\t${b.file}:${b.line}`);

// horizontal paddings that dominate narrow layouts
const pad = [];
for (const [f, t] of text) {
  const lines = t.split('\n');
  lines.forEach((line, i) => {
    const m = line.match(/paddingHorizontal:\s*(\d{2,3})\b/);
    if (m && Number(m[1]) >= 24) pad.push({ file: path.relative(root, f), line: i + 1, value: Number(m[1]) });
  });
}
console.log('\npaddingHorizontal >= 24:', pad.length);

// screens that lock a full-height block
const fullHeight = [];
for (const [f, t] of text) {
  if (/height:\s*'100%'/.test(t)) fullHeight.push(path.relative(root, f));
}
console.log("files using height: '100%':", fullHeight.length);
