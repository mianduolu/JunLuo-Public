#!/usr/bin/env node
// 横向 chip / segment 换行审计（HOME_REDESIGN.md 四）。
//
// 规范：横向 chip / tab 行必须 flexWrap: 'wrap'，或者放进可横向滚动的
// ScrollView；不允许因为宽度不足把尾部 chip 切掉。
//
// 本审计先只输出“需处理”清单，不判违规（退出码恒为 0）。原因是现有页面
// 里仍有已知的尾部裁切（记忆页“时间轴”、身体日记“多”等），一次性全部
// 转红会淹没真正的新增问题。清单稳定后可以再升级为硬约束。
//
// 启发式边界：
// - 只扫描 src/screens/**/*.tsx 的页面文件；
// - 只识别 StyleSheet.create 里声明了 flexDirection: 'row' 的容器；
// - “多个 chip”按容器附近出现的 <Chip> 或 styles.chip / segment / pill /
//   tag / filter 计数 ≥ 2 估算；
// - 容器附近出现 <ScrollView horizontal> 视为安全。
// 误报在下面的 ALLOWED 表里登记并写明理由（只登记真误报，真问题必须改样式）；
// 登记项不再命中时会打印 STALE，方便清理过期条目。

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appDir, '..');
const screensDir = resolve(appDir, 'src/screens');

function walk(dir, out = []) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (name.endsWith('.tsx')) out.push(path);
  }
  return out;
}

function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function lineAt(text, index) {
  return text.slice(0, index).split(/\r?\n/).length;
}

const CHIP_RE = /<Chip\b|\bstyles\.(?:chip|chipText|segment|pill|tag|filter)\b/g;
const ROW_RE = /([A-Za-z_$][\w$]*)\s*:\s*\{([^{}]*)\}/g;
const HORIZONTAL_SCROLL_RE = /<ScrollView[^>]*\bhorizontal\b/;

const files = walk(screensDir);
const needsAttention = [];
const scannedRows = new Set();

for (const file of files) {
  const raw = readFileSync(file, 'utf8');
  const text = stripComments(raw);
  const styleStart = text.indexOf('StyleSheet.create(');
  if (styleStart < 0) continue;

  for (const match of text.matchAll(ROW_RE)) {
    if (match.index < styleStart) continue;
    const name = match[1];
    const body = match[2];
    if (!/flexDirection\s*:\s*['"]row['"]/.test(body)) continue;
    const hasWrap = /flexWrap\s*:\s*['"]wrap['"]/.test(body);
    const usage = text.indexOf(`styles.${name}`);
    if (usage < 0) continue;
    scannedRows.add(`${file}:${name}`);

    const windowText = text.slice(Math.max(0, usage - 700), Math.min(text.length, usage + 1800));
    const chipCount = (windowText.match(CHIP_RE) ?? []).length;
    if (chipCount < 2) continue;
    const horizontalScroll = HORIZONTAL_SCROLL_RE.test(windowText);
    if (hasWrap || horizontalScroll) continue;

    needsAttention.push({
      file: relative(repoRoot, file).split('\\').join('/'),
      line: lineAt(raw, usage),
      name,
      chipCount,
    });
  }
}

needsAttention.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.name.localeCompare(b.name));

// 已人工复核的例外：命中启发式，但不是“一排 chip 需要换行”的容器。
// key = `${仓库相对路径}:${styles 名}`。只登记真误报；真问题必须改样式。
const ALLOWED = new Map([
  [
    'app/src/screens/CameraObservationHistoryScreen.tsx:timelineHeader',
    '记录时间 + 前后置徽标，一行两段两端对齐，不是 chip 行',
  ],
  [
    'app/src/screens/PeriodScreen.tsx:customSymptomRow',
    '自定义症状输入框 + “加入”按钮，不是 chip 行',
  ],
  [
    'app/src/screens/schedule/DailyChallengeEditSheet.tsx:header',
    '弹层标题 + × 关闭按钮，不是 chip 行',
  ],
  [
    'app/src/screens/schedule/GoalEditSheet.tsx:goalDateRow',
    '目标日期按钮 + “清除”，不是 chip 行',
  ],
  [
    'app/src/screens/schedule/HabitEditSheet.tsx:modalHeader',
    '弹层标题 + × 关闭按钮，不是 chip 行',
  ],
  [
    'app/src/screens/schedule/HabitEditSheet.tsx:habitCountRow',
    '次数步进器（− / 次数 / ＋），不是 chip 行',
  ],
  [
    'app/src/screens/schedule/HabitEditSheet.tsx:scheduleLinkSection',
    '说明文案 + Switch 开关，不是 chip 行',
  ],
  [
    'app/src/screens/schedule/TaskEditSheet.tsx:modalHeader',
    '弹层标题 + × 关闭按钮，不是 chip 行',
  ],
  [
    'app/src/screens/schedule/TaskEditSheet.tsx:fieldRow',
    '日期 + 估时输入行；chip 样式来自上方优先级行，被 ±700 字符窗口误捕',
  ],
]);

const remaining = [];
const allowedHits = [];
for (const item of needsAttention) {
  const key = `${item.file}:${item.name}`;
  if (ALLOWED.has(key)) allowedHits.push({ ...item, reason: ALLOWED.get(key) });
  else remaining.push(item);
}
const matchedKeys = new Set(allowedHits.map((item) => `${item.file}:${item.name}`));
const staleKeys = [...ALLOWED.keys()].filter((key) => !matchedKeys.has(key));

console.log(`chip-wrap 审计：扫描 ${files.length} 个页面文件、${scannedRows.size} 个横向容器`);
console.log(`  需处理：${remaining.length} 个（已登记例外 ${allowedHits.length} 个，清单模式，退出码 0，不判违规）`);
for (const item of remaining) {
  console.log(
    `  NEED  ${item.file}:${item.line}  styles.${item.name}  `
    + `附近 ${item.chipCount} 个 chip/segment，无 flexWrap 或横向 ScrollView`,
  );
}
if (!remaining.length) console.log('  没有发现需要处理的横向 chip 行。');
for (const item of allowedHits) {
  console.log(`  OK    ${item.file}:${item.line}  styles.${item.name}  ${item.reason}`);
}
for (const key of staleKeys) {
  console.log(`  STALE ${key}  已登记例外不再命中，请删除该条登记`);
}
console.log('\n处理方式：给容器加 flexWrap: \'wrap\'，或把 chip 行放进 <ScrollView horizontal>。');
