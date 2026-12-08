// Architecture progress metrics: design-system adoption, storage spread, sync layout.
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
const rel = (f) => path.relative(root, f).replace(/\\/g, '/');
const inUi = (f) => rel(f).startsWith('src/ui/');

const importsUi = files.filter((f) => /from '(\.\.\/)+ui'/.test(text.get(f)));
const chipOutside = files.filter((f) => !inUi(f) && /\n\s{0,6}chip\w*:\s*\{/.test(text.get(f)));
const segOutside = files.filter((f) => !inUi(f) && /\n\s{0,6}segment\w*:\s*\{/.test(text.get(f)));
const modalRaw = files.filter((f) => /<Modal\b/.test(text.get(f)));
const switchRaw = files.filter((f) => /<Switch\b/.test(text.get(f)));
const pickers = files.filter((f) => /DateTimePicker|DayPicker|WheelPicker|CalendarStrip/.test(text.get(f)));

const syncDir = path.join(src, 'sync');
const syncEntries = fs.readdirSync(syncDir, { withFileTypes: true });
const syncFiles = syncEntries.filter((e) => e.isFile() && /\.(ts|tsx)$/.test(e.name));
const syncDirs = syncEntries.filter((e) => e.isDirectory());
const syncLines = syncFiles.reduce((a, e) => a + fs.readFileSync(path.join(syncDir, e.name), 'utf8').split('\n').length, 0);

const storage = files.filter((f) => /expo-sqlite|openDatabase|RKStorage|AsyncStorage/.test(text.get(f)));
const storageOutsideData = storage.filter((f) => {
  const r = rel(f);
  return !r.startsWith('src/data/') && !r.startsWith('src/sync/');
});
const big = files.filter((f) => text.get(f).split('\n').length > 1000);

console.log(JSON.stringify({
  files: files.length,
  uiPrimitiveFiles: fs.readdirSync(path.join(src, 'ui')).filter((n) => n.endsWith('.tsx') || n.endsWith('.ts')),
  pagesImportingUi: importsUi.length,
  pagesImportingUiList: importsUi.map(rel).slice(0, 40),
  chipStylesOutsideUi: chipOutside.length,
  chipFiles: chipOutside.map(rel),
  segmentStylesOutsideUi: segOutside.length,
  segmentFiles: segOutside.map(rel),
  rawModalFiles: modalRaw.length,
  rawSwitchFiles: switchRaw.length,
  pickerFiles: pickers.length,
  syncFlatFiles: syncFiles.length,
  syncSubdirs: syncDirs.map((d) => d.name),
  syncFlatLines: syncLines,
  storageTouchingFiles: storage.length,
  storageOutsideDataAndSync: storageOutsideData.length,
  filesOver1000Lines: big.length,
}, null, 2));
