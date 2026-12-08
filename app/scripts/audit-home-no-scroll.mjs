#!/usr/bin/env node
// 首页禁止滚动审计（HOME_REDESIGN.md 三）。
//
// 首页只有三层：问候卡 → 四区入口 → 主动作。任何 ScrollView / FlatList /
// SectionList 都会让页面重新变成可滚动的一条长表，因此这里把它们当硬违规。
//
// 同时锁定自适应几何：
// - flex 1.1 / 2.2 的垂直分配；
// - 主动作 56dp 固定触摸目标；
// - 宽 > 高 才走 1×4，否则 2×2；
// - 图标 min(cellW, cellH) × 0.42；
// - 可用高度 < 520dp 的紧凑规则与 40dp 图标下限；
// - 区名与主按钮固定字号（区名 ≥ 15、按钮 ≥ 18），且都不许用
//   adjustsFontSizeToFit 把字压小。
//
// 只读源码，不连设备。失败时退出码 1。

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const homePath = resolve(appDir, 'src/screens/HomeScreen.tsx');
const entriesPath = resolve(appDir, 'src/navigation/entries.ts');
const tokensPath = resolve(appDir, 'src/theme/tokens.ts');
const characterButtonPath = resolve(appDir, 'src/ui/CharacterButton.tsx');

const home = readFileSync(homePath, 'utf8');
const entries = readFileSync(entriesPath, 'utf8');
const tokens = readFileSync(tokensPath, 'utf8');
const characterButton = readFileSync(characterButtonPath, 'utf8');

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
  '使用 useWindowDimensions 且宽 > 高才走横排',
  /useWindowDimensions\s*\(/.test(code)
    && /const wide = width > height;/.test(code),
  'wide 由 width > height 决定（竖屏一律 2×2）',
);

check(
  '竖屏 2×2、横屏/方形 1×4',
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

// 区名 / 主按钮的字号：解析 styles.<name> 的 fontSize，或它 spread 的
// typeTokens.<token>。字号被换小、换成更小的 token、或加 adjustsFontSizeToFit
// 把字压小，都会失败。
const typeSizes = {};
for (const match of tokens.matchAll(/(\w+):\s*\{\s*fontSize:\s*(\d+)/g)) {
  typeSizes[match[1]] = Number(match[2]);
}
const styleBody = (name) => code.match(new RegExp(`\\n  ${name}: \\{([\\s\\S]*?)\\n  \\},`))?.[1] ?? '';
const fontSizeOf = (name) => {
  const body = styleBody(name);
  const direct = body.match(/fontSize:\s*(\d+)/);
  if (direct) return Number(direct[1]);
  const tokenUse = body.match(/\.\.\.typeTokens\.(\w+)/);
  return tokenUse ? typeSizes[tokenUse[1]] ?? null : null;
};
// 取使用该 style 的 <Text ...> 开标签，检查是否单行、是否偷偷缩放。
const textTagOf = (styleName) => {
  const at = code.indexOf(`style={styles.${styleName}}`);
  if (at < 0) return '';
  const start = code.lastIndexOf('<Text', at);
  const end = code.indexOf('>', at);
  return start < 0 || end < 0 ? '' : code.slice(start, end);
};
const zoneLabelSize = fontSizeOf('zoneLabel');
const chatTextSize = fontSizeOf('chatText');
const zoneLabelTag = textTagOf('zoneLabel');
const chatTextTag = textTagOf('chatText');
check(
  '区名与主按钮为固定字号（区名 ≥ 15、按钮 ≥ 18）',
  zoneLabelSize !== null && zoneLabelSize >= 15
    && chatTextSize !== null && chatTextSize >= 18
    && zoneLabelTag.includes('numberOfLines={1}')
    && chatTextTag.includes('numberOfLines={1}')
    && !zoneLabelTag.includes('adjustsFontSizeToFit')
    && !chatTextTag.includes('adjustsFontSizeToFit'),
  `区名 ${zoneLabelSize ?? '未解析'}dp、按钮 ${chatTextSize ?? '未解析'}dp，均单行且不缩放`,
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

// 九种原手绘图标必须全部回到首页：四区大图标 + 小图标行合计 ≥ 9 种不同
// `icon-*.svg`，且 HomeScreen 真的把它们映射进了按钮（不能只写在数据里）。
const requiredIcons = [
  'icon-chat-bubble',
  'icon-memory',
  'icon-correspondence',
  'icon-wallet',
  'icon-schedule',
  'icon-gift',
  'icon-focus',
  'icon-timeline',
  'icon-profile-gear',
];
const zonesBlock = stripComments(entries).match(/export const HOME_ZONES[\s\S]*?\n\];/)?.[0] ?? '';
const zoneIcons = [...zonesBlock.matchAll(/\bicon:\s*'([^']+)'/g)].map((match) => match[1]);
const subIcons = [...zonesBlock.matchAll(/subIcons:\s*\[([^\]]*)\]/g)]
  .flatMap((match) => [...match[1].matchAll(/'([^']+)'/g)].map((name) => name[1]));
const visibleIcons = new Set([...zoneIcons, ...subIcons]);
const missingVisibleIcons = requiredIcons.filter((name) => !visibleIcons.has(name));
check(
  '首页四区合计 ≥ 9 种不同原图标',
  visibleIcons.size >= 9 && missingVisibleIcons.length === 0,
  missingVisibleIcons.length
    ? `entries.ts 缺少 ${missingVisibleIcons.join(', ')}`
    : `${visibleIcons.size} 种：${[...visibleIcons].join(' / ')}`,
);

const unmappedIcons = requiredIcons.filter((name) => !code.includes(`'${name}'`));
check(
  '九种图标全部在 HomeScreen 映射并渲染',
  unmappedIcons.length === 0,
  unmappedIcons.length
    ? `HomeScreen.tsx 未引用 ${unmappedIcons.join(', ')}`
    : 'HOME_ZONE_ICONS 覆盖九种图标',
);

check(
  '四区继续用自定义图标（不再退回云团 + 道具）',
  /icon=\{HOME_ZONE_ICONS\[zone\.icon\]\}/.test(code)
    && /subIcons=\{zone\.subIcons\.map/.test(code)
    && !/character=\{/.test(code)
    && !/zoneProps/.test(code),
  'CharacterButton 接收 icon / subIcons，且不再传 character / prop',
);

check(
  '小图标行 28–36dp 且可换行',
  /HOME_SUB_ICON_MIN\s*=\s*28\b/.test(code)
    && /HOME_SUB_ICON_MAX\s*=\s*36\b/.test(code)
    && /flexWrap:\s*'wrap'/.test(characterButton),
  '小图标尺寸夹在 28–36dp，行内 flexWrap 防止窄屏溢出',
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
