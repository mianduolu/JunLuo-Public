#!/usr/bin/env node
// 首页禁止滚动审计（HOME_REDESIGN.md 三）。
//
// 首页只有三层：问候卡 → 四区入口 → 主动作。任何 ScrollView / FlatList /
// SectionList 都会让页面重新变成可滚动的一条长表，因此这里把它们当硬违规。
//
// 同时锁定自适应几何：
// - flex 1.1 / 2.2 的垂直分配；
// - 主动作 56dp 固定触摸目标；
// - 宽高比 0.62 的 2×2 / 1×4 分支；
// - 图标 min(cellW, cellH) × 0.42；
// - 可用高度 < 520dp 的紧凑规则与 40dp 图标下限；
// - 区名单行缩放，minimumFontScale ≥ 0.8。
//
// 只读源码，不连设备。失败时退出码 1。

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const homePath = resolve(appDir, 'src/screens/HomeScreen.tsx');
const entriesPath = resolve(appDir, 'src/navigation/entries.ts');

const home = readFileSync(homePath, 'utf8');
const entries = readFileSync(entriesPath, 'utf8');

// 注释里的说明不应触发禁用词；只检查真正的组件与代码。
const stripComments = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');

const code = stripComments(home);
const results = [];

function check(label, passed, detail) {
  results.push({ detail, label, passed });
}

const forbidden = ['ScrollView', 'FlatList', 'SectionList'];
const foundForbidden = forbidden.filter((name) => new RegExp(`\\b${name}\\b`).test(code));
check(
  '首页根容器禁止滚动组件',
  foundForbidden.length === 0,
  foundForbidden.length
    ? `HomeScreen.tsx 仍包含 ${foundForbidden.join(' / ')}`
    : '无 ScrollView / FlatList / SectionList',
);

check(
  '垂直分配使用 flex 1.1 / 2.2',
  /flex:\s*1\.1\b/.test(code) && /flex:\s*2\.2\b/.test(code),
  '问候卡 flex 1.1、四区 flex 2.2',
);

check(
  '主动作固定 56dp',
  /HOME_ACTION_HEIGHT\s*=\s*56\b/.test(code) && /height:\s*HOME_ACTION_HEIGHT/.test(code),
  'HOME_ACTION_HEIGHT = 56 且作为主动作高度',
);

check(
  '使用 useWindowDimensions 计算宽高比分支',
  /useWindowDimensions\s*\(/.test(code)
    && /HOME_WIDE_ASPECT_RATIO\s*=\s*0\.62\b/.test(code)
    && /width\s*\/\s*height\s*>=\s*HOME_WIDE_ASPECT_RATIO/.test(code),
  'width / height >= 0.62 时走横排',
);

check(
  '窄屏 2×2、宽屏 1×4',
  /const columns = wide \? 4 : 2;/.test(code)
    && /const rows = wide \? 1 : 2;/.test(code)
    && /flexWrap:\s*wide \? 'nowrap' : 'wrap'/.test(code),
  'columns/rows/flexWrap 均由 wide 分支决定',
);

check(
  '图标尺寸 = min(cellW, cellH) × 0.42',
  /HOME_ZONE_ICON_RATIO\s*=\s*0\.42\b/.test(code)
    && /Math\.min\(cellW, cellH\) \* HOME_ZONE_ICON_RATIO/.test(code),
  '图标不写死尺寸，由测量的格子计算',
);

check(
  '可用高度 < 520dp 的紧凑规则',
  /HOME_COMPACT_HEIGHT\s*=\s*520\b/.test(code)
    && /HOME_ICON_FLOOR\s*=\s*40\b/.test(code)
    && /compactHeight \? 1 : 2/.test(code)
    && /compactHeight \? HOME_ICON_FLOOR : 0/.test(code),
  '隐藏副文案/提示、状态限 1 行、图标保底 40dp',
);

check(
  '区名单行缩放且 minimumFontScale ≥ 0.8',
  /numberOfLines=\{1\}/.test(code)
    && /adjustsFontSizeToFit/.test(code)
    && /minimumFontScale=\{0\.8\}/.test(code),
  '区名不会换行溢出',
);

const zoneTargets = ['chat', 'life', 'now', 'settings'];
const missingTargets = zoneTargets.filter(
  (target) => !new RegExp(`target:\\s*'${target}'`).test(stripComments(entries)),
);
check(
  '四区路由：白云/生活/此刻/我的',
  missingTargets.length === 0,
  missingTargets.length ? `entries.ts 缺少 ${missingTargets.join(', ')}` : 'chat / life / now / settings',
);

const failed = results.filter((item) => !item.passed);
console.log(`首页禁止滚动审计：${results.length - failed.length}/${results.length} 项通过`);
for (const item of results) console.log(`  ${item.passed ? 'PASS' : 'FAIL'}  ${item.label}：${item.detail}`);
if (failed.length) {
  console.error(`\n首页禁止滚动审计失败：${failed.length} 项违规`);
  process.exitCode = 1;
} else {
  console.log('\n通过：首页保持一屏、无滚动组件。');
}
