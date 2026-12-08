#!/usr/bin/env node
/**
 * 昼夜天空文字对比静态审计。
 *
 * 规则来源：
 * - app/src/theme/DESIGN_LANGUAGE.md §2.4（正文 ≥4.5:1，大字 ≥3:1）
 * - app/src/theme/DESIGN_LANGUAGE.md §12.1（动态天空页面必须通过昼夜双态）
 * - app/src/theme/DESIGN_LANGUAGE.md §12.2（动态背景上的文字必须按对比度选色，或提供半透明底；
 *   承载未选中 chip / 分段文字的 scrim 也必须让文字在白昼与夜间达到 §2.4 对比要求）
 *
 * 纯静态：只读取源码，不连接设备、不读取数据库与本地诊断。
 *
 * 用法（仓库根目录或 app/ 目录均可）：
 *   node app/scripts/audit-day-night.mjs
 *
 * 退出码：存在未列入 ALLOWLIST 的违规时为 1，否则为 0。
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(SCRIPT_DIR, '..');
const REPO_ROOT = path.resolve(APP_DIR, '..');

/**
 * 例外清单。故意默认为空：不要为了让脚本通过而添加例外。
 * 匹配字段：page / file / style / color 中写出的项必须全部相等。
 * 示例：
 *   { page: 'FocusScreen', style: 'headerTitle', color: '#FFFFFF', reason: '设计已确认…' }
 */
const ALLOWLIST = [];

/**
 * 白昼天空色取值范围。
 *
 * 来源：app/assets/appearance/home-and-chat.json 第 6-10 行（dawn / morning / noon /
 * afternoon / evening）。该 JSON 由 app/src/utils/sky.ts 第 26-31 行装载，
 * 由 app/src/utils/sky.ts 第 39-58 行按时间窗口与 10 分钟渐变计算；
 * app/App.tsx 第 581 行取当前主题，第 588 行取 skyBottomColor。
 * 渐变本身见 app/src/components/SkyBackground.tsx 第 46-53 行。
 */
const DAY_SKY = [
  { period: 'dawn', color: '#A8ACEA', source: 'app/assets/appearance/home-and-chat.json:6' },
  { period: 'dawn', color: '#B4E0FA', source: 'app/assets/appearance/home-and-chat.json:6' },
  { period: 'dawn', color: '#F9EDCA', source: 'app/assets/appearance/home-and-chat.json:6' },
  { period: 'morning', color: '#61CAFF', source: 'app/assets/appearance/home-and-chat.json:7' },
  { period: 'morning', color: '#CBF4EC', source: 'app/assets/appearance/home-and-chat.json:7' },
  { period: 'noon', color: '#70B7FF', source: 'app/assets/appearance/home-and-chat.json:8' },
  { period: 'noon', color: '#D6F7FF', source: 'app/assets/appearance/home-and-chat.json:8' },
  { period: 'afternoon', color: '#A7C6E6', source: 'app/assets/appearance/home-and-chat.json:9' },
  { period: 'afternoon', color: '#F2D0CA', source: 'app/assets/appearance/home-and-chat.json:9' },
  { period: 'afternoon', color: '#F1DCB4', source: 'app/assets/appearance/home-and-chat.json:9' },
  { period: 'evening', color: '#3C4075', source: 'app/assets/appearance/home-and-chat.json:10' },
  { period: 'evening', color: '#F5AE8B', source: 'app/assets/appearance/home-and-chat.json:10' },
  { period: 'evening', color: '#FFF9AD', source: 'app/assets/appearance/home-and-chat.json:10' },
];

/**
 * 夜间天空色取值范围。
 *
 * 来源：app/assets/appearance/home-and-chat.json 第 5、11 行（midnight / night）；
 * 时间窗口见同文件第 14、20-21 行。
 */
const NIGHT_SKY = [
  { period: 'midnight', color: '#1A183D', source: 'app/assets/appearance/home-and-chat.json:5' },
  { period: 'midnight', color: '#202347', source: 'app/assets/appearance/home-and-chat.json:5' },
  { period: 'midnight', color: '#46527A', source: 'app/assets/appearance/home-and-chat.json:5' },
  { period: 'night', color: '#433A6B', source: 'app/assets/appearance/home-and-chat.json:11' },
  { period: 'night', color: '#292257', source: 'app/assets/appearance/home-and-chat.json:11' },
  { period: 'night', color: '#0A7D99', source: 'app/assets/appearance/home-and-chat.json:11' },
];

const FILES = {
  colors: 'app/src/theme/colors.ts',
  focusJournal: 'app/src/focus/FocusJournal.tsx',
  home: 'app/src/screens/HomeScreen.tsx',
  chat: 'app/src/screens/ChatScreen.tsx',
  chatStyles: 'app/src/screens/ChatScreen.styles.ts',
  focus: 'app/src/screens/FocusScreen.tsx',
  todayTimeline: 'app/src/screens/TodayTimelineScreen.tsx',
  period: 'app/src/screens/PeriodScreen.tsx',
  bodyData: 'app/src/bodySignal/BodyDataFeature.tsx',
  theaterFullScreen: 'app/src/theater/TheaterFullScreen.tsx',
  shiying: 'app/src/shiying/ShiyingFeature.tsx',
  appHeader: 'app/src/components/AppHeader.tsx',
  homeReadability: 'app/src/theme/homeReadability.ts',
};

/**
 * 页面清单。
 *
 * skyVisible：
 * - true  根容器透明，动态天空实际可见，按昼夜两组天空色计算。
 * - false 虽然外层使用 BackgroundSurface，但根容器使用不透明固定底色，天空被遮住。
 *
 * overSky：直接压在天空上的文字样式。scrim 表示文字所在容器声明了半透明底，
 * 脚本会先把它合成到天空色上再算对比度。fontSize / fontWeight 用于覆盖
 * 从 tokens 展开、无法静态取到的字号。
 */
const PAGES = [
  {
    page: 'HomeScreen',
    label: '首页',
    file: FILES.home,
    skyVisible: true,
    adaptive: {
      required: true,
      evidence: [
        'getOverlayTextStyle(readability.headerText)',
        'getOverlayTextStyle(readability.exposedLabelText)',
      ],
      note: '时间、日期、功能标签分别叠加 headerTextStyle / exposedLabelTextStyle；固定色被覆盖。',
    },
    adaptiveChecks: [
      { region: 'top', style: 'time', note: '时间 / 日期 / 天气行（页头天空）' },
      { region: 'body', style: 'featureLabel', note: '首页功能标签（页身天空）' },
    ],
    overSky: [],
  },
  {
    page: 'ChatScreen',
    label: '聊天',
    file: FILES.chat,
    colorFiles: [FILES.chat, FILES.chatStyles],
    skyVisible: true,
    adaptive: {
      required: true,
      evidence: [
        'getOverlayTextStyle(backgroundReadability.headerText)',
        'getOverlayTextStyle(backgroundReadability.exposedLabelText)',
      ],
      note: '标题、状态、菜单、空状态和工具文字使用 titleTextStyle / exposedLabelTextStyle；气泡与卡片自带底色。',
    },
    adaptiveChecks: [
      { region: 'top', file: FILES.chatStyles, style: 'title', note: '“白云小姐”标题' },
      { region: 'top', file: FILES.chatStyles, style: 'subtitle', note: '连接状态副标题' },
      { region: 'body', file: FILES.chatStyles, style: 'messageName', note: '消息作者标签（页身天空）' },
      { region: 'body', file: FILES.chatStyles, style: 'emptyText', note: '空状态正文（页身天空）' },
    ],
    overSky: [
      {
        file: FILES.chatStyles,
        style: 'clearText',
        scrim: 'clearButton',
        note: '顶部次级动作“整理回忆 / 自选整理”承载在浅色 scrim 上并使用固定 ink 文字，不再随天空亮度切换为白字。',
      },
    ],
  },
  {
    page: 'FocusScreen',
    label: '一起专注',
    file: FILES.focus,
    skyVisible: true,
    adaptive: {
      required: true,
      evidence: ['getOverlayTextStyle(', 'getSkyTextTone', 'skyHeaderTextStyle', 'skyBodyTextStyle'],
      note: '页头标题用 top 带 tone，计时数字 / 活动条 / 总结标题用 body 带 tone；二者都由 getSkyTextTone 按对比度选色。',
    },
    adaptiveChecks: [
      { region: 'top', style: 'headerTitle', note: '页头“一起专注 / 专注回顾”' },
      { region: 'body', style: 'timer', note: '计时数字' },
      { region: 'body', style: 'activityText', note: '活动条文字' },
      { region: 'body', style: 'summaryTitle', note: '专注总结标题' },
    ],
    // 未选中的 chip / 分段承载在半透明卡上：先把 scrim 合成到每一档天空色，
    // 再计算文字对比度；选中态仍是珊瑚填充，由 audit:selection 负责。
    overSky: [
      {
        style: 'modeText',
        scrim: 'modeSwitch',
        note: '未选中分段“各忙各的 / 陪我做事”：浅色 scrim 上固定 ink 文字；选中态仍是珊瑚填充。',
      },
      {
        style: 'timerModeText',
        scrim: 'timerModeButton',
        note: '未选中计时方式 chip“番茄钟 / 倒计时 / 正计时”；选中态仍是珊瑚填充。',
      },
      {
        style: 'minuteChipText',
        scrim: 'minuteChip',
        note: '倒计时的快捷分钟 chip（15 / 25 / 45）。',
      },
      {
        style: 'categoryChipText',
        scrim: 'categoryChip',
        note: '准备页未选中的分类 chip；chip 自带浅色 scrim，不依赖 noteCard 透出的天空。',
      },
      {
        style: 'pomodoroFieldLabel',
        scrim: 'pomodoroField',
        note: '番茄钟字段标签（专注 / 番茄 / 短休 / 长休）。',
      },
      {
        style: 'pomodoroFieldUnit',
        scrim: 'pomodoroField',
        note: '番茄钟字段单位（分钟 / 个）。',
      },
      {
        style: 'prepareLabel',
        scrim: 'timerModeBlock',
        note: '“计时方式”区块标签：浅色 scrim 上固定 ink 文字，不随天空亮度变白。',
      },
      {
        style: 'sectionTitle',
        scrim: 'historyBlock',
        note: '“专注回顾”区块标题：浅色 scrim 上固定 ink 文字。',
      },
    ],
  },
  {
    page: 'TodayTimelineScreen',
    label: '今日时间轴',
    file: FILES.todayTimeline,
    skyVisible: false,
    fixedBackground: '#1A2038',
    adaptive: {
      required: false,
      evidence: [],
      note: '外层使用 BackgroundSurface，但根容器 styles.root 声明了不透明 colors.pageNight（#1A2038），动态天空实际不可见；页头 tone="dark" 落在 skyHeaderSurface 的夜间柔和底上，由本脚本的“页头契约”统一计算（不再读 AppHeader 的固定字色样式）。',
    },
    overSky: [],
  },
  {
    page: 'PeriodScreen',
    label: '身体日记 / 经期',
    file: FILES.period,
    skyVisible: true,
    adaptive: {
      required: true,
      evidence: ['getOverlayTextStyle(backgroundReadability.headerText)'],
      note: '身体日记的 AppHeader 按 backgroundReadability.headerText 选择 tone（浅天空深字、深天空白字），不再固定 light。',
    },
    overSky: [],
  },
  {
    page: 'BodyDataFeature',
    label: '身体数据夜空视图',
    file: FILES.bodyData,
    skyVisible: false,
    fixedBackground: '#1A2038',
    adaptive: {
      required: false,
      evidence: [],
      note: '固定夜空：styles.page 使用不透明 colors.pageNight（#1A2038），不是动态天空；文字用 surfaceStrong / nightTextMuted / nightCard。',
    },
    overSky: [
      { style: 'heading', note: '夜空头部的区块标题（今天的走动记录 / 最近的主要睡眠）' },
      { style: 'eyebrow', note: '夜空头部的小标签（活动 / 睡眠）' },
      { style: 'note', note: '夜空头部的说明文字' },
    ],
  },
  {
    page: 'TheaterFullScreen',
    label: '剧场全屏阅读 / 编辑（额外发现）',
    file: FILES.theaterFullScreen,
    skyVisible: true,
    adaptive: {
      required: true,
      evidence: ['getOverlayTextStyle(', 'textOnSky', 'backgroundReadability'],
      note: '全屏阅读 / 编辑按 SkyBackground 当前主题计算 getOverlayTextStyle；标题、正文、标签不再使用固定深色。',
    },
    overSky: [],
  },
  {
    page: 'ShiyingScreen',
    label: '拾荧',
    file: FILES.shiying,
    skyVisible: true,
    adaptive: {
      required: true,
      evidence: ['getOverlayTextStyle(backgroundReadability.headerText)', 'getShiyingVisualPalette'],
      note: '拾荧所有文字走 backgroundReadability / visual 调色板（inline color），不存在固定压天空的文字样式；具体对比度仍需逐屏人工复核。',
    },
    overSky: [],
  },
];

// ---------------------------------------------------------------------------
// 源码读取与静态解析
// ---------------------------------------------------------------------------

const fileCache = new Map();

function readSource(relativePath) {
  if (fileCache.has(relativePath)) return fileCache.get(relativePath);
  const absolutePath = path.join(REPO_ROOT, relativePath);
  const source = readFileSync(absolutePath, 'utf8');
  const entry = { source, path: relativePath };
  fileCache.set(relativePath, entry);
  return entry;
}

function lineAt(source, index) {
  let line = 1;
  for (let i = 0; i < index && i < source.length; i += 1) {
    if (source[i] === '\n') line += 1;
  }
  return line;
}

/** 从 { 开始找到配对的 }，跳过字符串与注释。 */
function findMatchingBrace(source, openIndex) {
  if (source[openIndex] !== '{') throw new Error(`expected { at ${openIndex}`);
  let depth = 0;
  let quote = null;
  let lineComment = false;
  let blockComment = false;

  for (let i = openIndex; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];

    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') {
        blockComment = false;
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (char === '\\') {
        i += 1;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '/' && next === '/') {
      lineComment = true;
      i += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      blockComment = true;
      i += 1;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      continue;
    }
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * 按顶层逗号切分对象/样式块，返回 key、原文和位置。
 * 只处理浅层：嵌套对象作为一项原样返回。
 */
function splitTopLevelEntries(source, start, end) {
  const entries = [];
  let entryStart = start;
  let depth = 0;
  let quote = null;
  let lineComment = false;
  let blockComment = false;

  const flush = (stop) => {
    const raw = source.slice(entryStart, stop);
    const trimmed = raw.trim();
    if (!trimmed) return;
    const offset = entryStart + raw.indexOf(trimmed);
    const colon = findTopLevelColon(source, offset, stop);
    if (colon < 0) return; // 跳过 ...spread
    const key = source.slice(offset, colon).trim();
    const valueRaw = source.slice(colon + 1, stop);
    const valueTrimmed = valueRaw.trim();
    if (!key || !valueTrimmed) return;
    const valueStart = colon + 1 + valueRaw.indexOf(valueTrimmed);
    entries.push({
      key,
      raw: valueTrimmed,
      valueStart,
      valueEnd: valueStart + valueTrimmed.length,
      line: lineAt(source, offset),
    });
  };

  for (let i = start; i < end; i += 1) {
    const char = source[i];
    const next = source[i + 1];

    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') {
        blockComment = false;
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '/' && next === '/') {
      lineComment = true;
      i += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      blockComment = true;
      i += 1;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      continue;
    }
    if (char === '{' || char === '[' || char === '(') depth += 1;
    else if (char === '}' || char === ']' || char === ')') depth -= 1;
    else if (char === ',' && depth === 0) {
      flush(i);
      entryStart = i + 1;
    }
  }
  flush(end);
  return entries;
}

function findTopLevelColon(source, start, end) {
  let depth = 0;
  let quote = null;
  for (let i = start; i < end; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      continue;
    }
    if (char === '/' && (next === '/' || next === '*')) break;
    if (char === '{' || char === '[' || char === '(') depth += 1;
    else if (char === '}' || char === ']' || char === ')') depth -= 1;
    else if (char === ':' && depth === 0) return i;
  }
  return -1;
}

/** 解析 StyleSheet.create 中的所有样式名。 */
function parseStyleSheet(source) {
  const styles = new Map();
  const marker = /StyleSheet\.create\s*\(\s*/g;
  let match;
  while ((match = marker.exec(source))) {
    const open = source.indexOf('{', match.index + match[0].length);
    if (open < 0) continue;
    const close = findMatchingBrace(source, open);
    if (close < 0) continue;
    for (const rule of splitTopLevelEntries(source, open + 1, close)) {
      if (!rule.raw.startsWith('{')) continue;
      const ruleClose = findMatchingBrace(source, rule.valueStart);
      if (ruleClose < 0) continue;
      const props = new Map();
      for (const prop of splitTopLevelEntries(source, rule.valueStart + 1, ruleClose)) {
        props.set(prop.key, prop);
      }
      styles.set(rule.key, { name: rule.key, line: rule.line, props });
    }
    marker.lastIndex = close + 1;
  }
  return styles;
}

/** 解析 const name = { key: 'value' } 这类简单调色板。 */
function parseSimplePalette(source, constName) {
  const pattern = new RegExp(`(?:export\\s+)?const\\s+${constName}\\s*=\\s*\\{`);
  const match = pattern.exec(source);
  if (!match) return new Map();
  const open = match.index + match[0].length - 1;
  const close = findMatchingBrace(source, open);
  if (close < 0) return new Map();
  const palette = new Map();
  for (const entry of splitTopLevelEntries(source, open + 1, close)) {
    palette.set(entry.key, entry.raw.replace(/^['"]|['"]$/g, ''));
  }
  return palette;
}

const sourceContexts = new Map();

function getSourceContext(relativePath) {
  if (sourceContexts.has(relativePath)) return sourceContexts.get(relativePath);
  const { source } = readSource(relativePath);
  const context = {
    path: relativePath,
    source,
    styles: parseStyleSheet(source),
  };
  sourceContexts.set(relativePath, context);
  return context;
}

const colorsSource = readSource(FILES.colors).source;
const focusSource = readSource(FILES.focus).source;
const focusJournalSource = readSource(FILES.focusJournal).source;

const palettes = {
  colors: parseSimplePalette(colorsSource, 'colors'),
  focusPalette: parseSimplePalette(focusSource, 'focusPalette'),
  focusJournalPalette: parseSimplePalette(focusJournalSource, 'focusJournalPalette'),
};

// ---------------------------------------------------------------------------
// 颜色与对比度
// ---------------------------------------------------------------------------

function parseColor(value) {
  if (!value) return null;
  const text = value.trim().replace(/^['"]|['"]$/g, '');

  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const digits = hex[1].length === 3
      ? hex[1].split('').map((char) => char + char).join('')
      : hex[1];
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
      a: 1,
    };
  }

  const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(text);
  if (rgba) {
    return {
      r: Number(rgba[1]),
      g: Number(rgba[2]),
      b: Number(rgba[3]),
      a: rgba[4] === undefined ? 1 : Number(rgba[4]),
    };
  }
  return null;
}

function resolveColor(value) {
  if (!value) return null;
  const text = value.trim().replace(/^['"]|['"]$/g, '');
  const literal = parseColor(text);
  if (literal) return literal;

  const reference = /^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)$/.exec(text);
  if (reference && palettes[reference[1]]) {
    const resolved = palettes[reference[1]].get(reference[2]);
    if (resolved) return parseColor(resolved);
  }
  return null;
}

/** 把带 alpha 的前景色合成到不透明背景上。 */
function composite(foreground, background) {
  const alpha = foreground.a ?? 1;
  return {
    r: foreground.r * alpha + background.r * (1 - alpha),
    g: foreground.g * alpha + background.g * (1 - alpha),
    b: foreground.b * alpha + background.b * (1 - alpha),
    a: 1,
  };
}

function toHex(color) {
  const channel = (value) => Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, '0').toUpperCase();
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`;
}

function formatColor(color) {
  if (color.a < 1) {
    return `rgba(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)}, ${Number(color.a.toFixed(2))})`;
  }
  return toHex(color);
}

function relativeLuminance(color) {
  const channel = (value) => {
    const normalized = value / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

function contrastRatio(foreground, background) {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * 大字：fontSize ≥18，或 ≥14 且 fontWeight ≥600。
 * React Native 的 fontSize 使用 dp；这里按设计规范把 18 / 14 粗体当作大字门槛。
 */
function thresholdFor(fontSize, fontWeight) {
  const weight = typeof fontWeight === 'string' && /^\d+$/.test(fontWeight)
    ? Number(fontWeight)
    : fontWeight;
  const bold = weight === 'bold' || (typeof weight === 'number' && weight >= 600);
  if (Number(fontSize) >= 18 || (Number(fontSize) >= 14 && bold)) {
    return { value: 3, label: '大字 ≥3:1' };
  }
  return { value: 4.5, label: '正文 ≥4.5:1' };
}

function numericProp(rule, name) {
  const raw = rule?.props.get(name)?.raw;
  if (!raw) return undefined;
  const value = raw.trim().replace(/^['"]|['"]$/g, '');
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

// ---------------------------------------------------------------------------
// 审计
// ---------------------------------------------------------------------------

function findStyle(context, name) {
  const rule = context.styles.get(name);
  if (rule) return { context, rule };
  return null;
}

function evaluateCheck(page, check) {
  const relativePath = check.file || page.file;
  const context = getSourceContext(relativePath);
  const found = findStyle(context, check.style);
  if (!found) {
    return {
      manual: true,
      message: `找不到样式 ${check.style}（${relativePath}）`,
    };
  }
  const { rule } = found;
  const colorProp = rule.props.get('color');
  if (!colorProp) {
    return {
      manual: true,
      message: `样式 ${check.style} 没有 color 声明（${relativePath}:${rule.line}）`,
    };
  }
  const declaredColor = resolveColor(colorProp.raw);
  if (!declaredColor) {
    return {
      manual: true,
      message: `无法静态解析文字色 ${colorProp.raw}（${relativePath}:${colorProp.line}）`,
    };
  }

  const fontSize = check.fontSize ?? numericProp(rule, 'fontSize') ?? 14;
  const fontWeight = check.fontWeight ?? rule.props.get('fontWeight')?.raw?.replace(/^['"]|['"]$/g, '');
  const threshold = thresholdFor(fontSize, fontWeight);

  let scrim = null;
  let scrimDescription = '背景来自天空';
  if (check.scrim) {
    const scrimRule = findStyle(context, check.scrim);
    if (!scrimRule) {
      return {
        manual: true,
        message: `找不到半透明底 ${check.scrim}（${relativePath}）`,
      };
    }
    const scrimProp = scrimRule.rule.props.get('backgroundColor');
    scrim = scrimProp ? resolveColor(scrimProp.raw) : null;
    if (!scrim) {
      return {
        manual: true,
        message: `无法解析半透明底 ${check.scrim} 的 backgroundColor（${relativePath}:${scrimRule.rule.line}）`,
      };
    }
    scrimDescription = `背景来自天空，先与 ${check.scrim} ${formatColor(scrim)} 合成`;
  }

  const evaluatePalette = (palette) => {
    let worst = null;
    for (const sky of palette) {
      const skyColor = parseColor(sky.color);
      if (!skyColor) continue;
      const background = scrim ? composite(scrim, skyColor) : skyColor;
      const effectiveText = composite(declaredColor, background);
      const ratio = contrastRatio(effectiveText, background);
      if (!worst || ratio < worst.ratio) {
        worst = {
          ratio,
          sky,
          background,
          effectiveText,
        };
      }
    }
    return worst;
  };

  let day;
  let night;
  if (page.skyVisible) {
    day = evaluatePalette(DAY_SKY);
    night = evaluatePalette(NIGHT_SKY);
  } else {
    const fixed = parseColor(page.fixedBackground);
    const effectiveText = composite(declaredColor, fixed);
    const ratio = contrastRatio(effectiveText, fixed);
    const fixedEntry = { period: '固定底色', color: page.fixedBackground, source: `${relativePath}:${rule.line}` };
    day = { ratio, sky: fixedEntry, background: fixed, effectiveText };
    night = day;
    scrimDescription = `背景为固定底色 ${page.fixedBackground}`;
  }

  const dayFails = day && day.ratio < threshold.value;
  const nightFails = night && night.ratio < threshold.value;
  const allowlisted = ALLOWLIST.some((entry) => (
    (!entry.page || entry.page === page.page)
    && (!entry.file || entry.file === relativePath)
    && (!entry.style || entry.style === check.style)
    && (!entry.color || entry.color.toLowerCase() === formatColor(declaredColor).toLowerCase())
  ));

  return {
    manual: false,
    style: check.style,
    file: relativePath,
    line: colorProp.line,
    ruleLine: rule.line,
    declaredColor,
    day,
    night,
    threshold,
    scrim,
    scrimDescription,
    fails: (dayFails || nightFails) && !allowlisted,
    allowlisted,
    note: check.note,
  };
}

function groupSkyPalettes(palette) {
  const groups = new Map();
  for (const entry of palette) {
    if (!groups.has(entry.period)) groups.set(entry.period, []);
    groups.get(entry.period).push(entry);
  }
  return [...groups.values()];
}

/**
 * 复现运行时按对比度选色的结果：对同一主题同一文字带的所有天空采样，
 * 选白字或 ink 中worst-case 更高的一档，再返回该档下的最差采样。
 */
function evaluateAdaptivePalette(palette, region, scrim) {
  const ink = parseColor(palettes.colors.get('ink'));
  const white = parseColor(palettes.colors.get('onPrimary'));
  let worst = null;

  for (const theme of groupSkyPalettes(palette)) {
    const regionEntries = region === 'body' ? theme.slice(1) : theme.slice(0, 1);
    const samples = regionEntries.map((entry) => {
      const skyColor = parseColor(entry.color);
      return {
        entry,
        background: scrim ? composite(scrim, skyColor) : skyColor,
      };
    });

    let darkWorst = Number.POSITIVE_INFINITY;
    let lightWorst = Number.POSITIVE_INFINITY;
    for (const sample of samples) {
      darkWorst = Math.min(darkWorst, contrastRatio(ink, sample.background));
      lightWorst = Math.min(lightWorst, contrastRatio(white, sample.background));
    }
    const tone = lightWorst > darkWorst ? 'light' : 'dark';
    const toneColor = tone === 'light' ? white : ink;

    for (const sample of samples) {
      const ratio = contrastRatio(toneColor, sample.background);
      if (!worst || ratio < worst.ratio) {
        worst = {
          ratio,
          sky: sample.entry,
          background: sample.background,
          effectiveText: toneColor,
          tone,
        };
      }
    }
  }
  return worst;
}

function evaluateAdaptiveCheck(page, check) {
  const relativePath = check.file || page.file;
  const context = getSourceContext(relativePath);
  const found = findStyle(context, check.style);
  if (!found) {
    return {
      manual: true,
      message: `找不到样式 ${check.style}（${relativePath}）`,
    };
  }

  const { rule } = found;
  const fontSize = check.fontSize ?? numericProp(rule, 'fontSize') ?? 14;
  const fontWeight = check.fontWeight ?? rule.props.get('fontWeight')?.raw?.replace(/^['"]|['"]$/g, '');
  const threshold = thresholdFor(fontSize, fontWeight);

  let scrim = null;
  let scrimDescription = '背景来自天空';
  if (check.scrim) {
    const scrimRule = findStyle(context, check.scrim);
    if (!scrimRule) {
      return {
        manual: true,
        message: `找不到半透明底 ${check.scrim}（${relativePath}）`,
      };
    }
    const scrimProp = scrimRule.rule.props.get('backgroundColor');
    scrim = scrimProp ? resolveColor(scrimProp.raw) : null;
    if (!scrim) {
      return {
        manual: true,
        message: `无法解析半透明底 ${check.scrim} 的 backgroundColor（${relativePath}:${scrimRule.rule.line}）`,
      };
    }
    scrimDescription = `背景来自天空，先与 ${check.scrim} ${formatColor(scrim)} 合成`;
  }

  const day = evaluateAdaptivePalette(DAY_SKY, check.region, scrim);
  const night = evaluateAdaptivePalette(NIGHT_SKY, check.region, scrim);
  const dayFails = day && day.ratio < threshold.value;
  const nightFails = night && night.ratio < threshold.value;

  return {
    adaptive: true,
    style: check.style,
    file: relativePath,
    ruleLine: rule.line,
    region: check.region,
    day,
    night,
    threshold,
    scrim,
    scrimDescription,
    fails: Boolean(dayFails || nightFails),
    note: check.note,
  };
}

function formatAdaptiveResult(result) {
  const toneLabel = (tone) => (tone === 'light' ? '白字' : 'ink');
  return [
    `按对比度选色 ${result.region === 'body' ? '页身' : '页头'}带`,
    `白昼 ${result.day.sky.period} ${result.day.sky.color} = ${result.day.ratio.toFixed(2)}:1（${toneLabel(result.day.tone)}，${result.day.ratio >= result.threshold.value ? '通过' : '低于阈值'}）`,
    `夜间 ${result.night.sky.period} ${result.night.sky.color} = ${result.night.ratio.toFixed(2)}:1（${toneLabel(result.night.tone)}，${result.night.ratio >= result.threshold.value ? '通过' : '低于阈值'}）`,
    `阈值 ${result.threshold.label}`,
    `${result.file}:${result.ruleLine}`,
    result.scrimDescription,
  ].join('；');
}

/** 禁止用亮度阈值近似文字黑白；必须使用 contrastRatio / readableOn。 */
function auditToneSelection() {
  const { source, path: relativePath } = readSource(FILES.homeReadability);
  const forbidden = [];
  if (/getHexLuminance/.test(source)) forbidden.push('getHexLuminance');
  if (/\b0\.46\b/.test(source)) forbidden.push('0.46 亮度阈值');
  if (/relativeLuminance\s*\([^)]*\)\s*[<>]=?/.test(source)) forbidden.push('relativeLuminance 阈值比较');
  const usesContrast = /contrastRatio\s*\(/.test(source);
  const usesReadableOn = /readableOn\s*\(/.test(source);
  return { relativePath, forbidden, usesContrast, usesReadableOn };
}

function countColorDeclarations(relativePath) {
  const { source } = readSource(relativePath);
  // 只统计文字色 color:，排除 backgroundColor / borderColor / placeholderTextColor 等（后者为大写 C）。
  const matches = source.match(/(?<![\w$])color\s*:/g);
  return matches ? matches.length : 0;
}
function formatResult(result) {
  const parts = [];
  parts.push(`文字 ${formatColor(result.declaredColor)}`);
  if (result.scrim) {
    parts.push(`${result.scrimDescription}`);
  } else {
    parts.push(result.scrimDescription);
  }

  if (result.declaredColor.a < 1) {
    parts.push(`文字 alpha 合成后 ${toHex(result.day.effectiveText)}`);
  }

  const dayStatus = result.day.ratio >= result.threshold.value ? '通过' : '低于阈值';
  const nightStatus = result.night.ratio >= result.threshold.value ? '通过' : '低于阈值';
  parts.push(
    `白昼 ${result.day.sky.period} ${result.day.sky.color} = ${result.day.ratio.toFixed(2)}:1（${dayStatus}）`,
  );
  parts.push(
    `夜间 ${result.night.sky.period} ${result.night.sky.color} = ${result.night.ratio.toFixed(2)}:1（${nightStatus}）`,
  );
  parts.push(`阈值 ${result.threshold.label}`);
  parts.push(`${result.file}:${result.line}`);
  return parts.join('；');
}

// ---------------------------------------------------------------------------
// 天空登记表 / 纱幕合同（skyPages.ts）
// ---------------------------------------------------------------------------

const REGISTRY_FILE = 'app/src/theme/skyPages.ts';
const NAV_FILE = 'app/src/types/navigation.ts';

function parseSkyRegistry() {
  const { source } = readSource(REGISTRY_FILE);
  const constantMatch = /export const SKY_CONTENT_SCRIM_OPACITY\s*=\s*([\d.]+)/.exec(source);
  const scrimConstant = constantMatch ? Number(constantMatch[1]) : Number.NaN;
  const start = source.indexOf('export const SKY_PAGES');
  const end = source.indexOf('\n] as const', start);
  const block = source.slice(start, end < 0 ? undefined : end);
  const entries = [];
  for (const line of block.split(/\r?\n/)) {
    const screen = /^\s*\{\s*screen:\s*'([^']+)'/.exec(line)?.[1];
    if (!screen) continue;
    const skyRegion = /skyRegion:\s*'([^']+)'/.exec(line)?.[1];
    const scrimRaw = /scrim:\s*(null|[A-Za-z_$][\w$]*|[\d.]+)/.exec(line)?.[1];
    const exempt = /exempt:\s*'([^']+)'/.exec(line)?.[1];
    let scrim;
    if (scrimRaw === undefined) scrim = undefined;
    else if (scrimRaw === 'null') scrim = null;
    else if (Number.isFinite(Number(scrimRaw))) scrim = Number(scrimRaw);
    else if (scrimRaw === 'SKY_CONTENT_SCRIM_OPACITY') scrim = scrimConstant;
    else scrim = Number.NaN;
    entries.push({ screen, skyRegion, scrim, exempt });
  }
  return { scrimConstant, entries, source };
}

function parseNavRoutes() {
  const { source } = readSource(NAV_FILE);
  const union = /export type ScreenName\s*=([\s\S]*?);/.exec(source);
  return union ? [...union[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
}

/** 按 WCAG 重算“纱幕叠在天空上”的最差文字/卡片对比度。 */
function evaluateScrimContract(alpha) {
  // `parseSimplePalette` skips entries immediately preceded by a top-level
  // comment line, so resolve the registry's scrim colour key directly.
  const registrySource = readSource(REGISTRY_FILE).source;
  const scrimColorKey = /export const SKY_CONTENT_SCRIM_COLOR\s*=\s*colors\.([A-Za-z0-9_]+)/.exec(registrySource)?.[1]
    ?? 'pageLight';
  const pageLightMatch = new RegExp(`${scrimColorKey}:\\s*'([^']+)'`).exec(colorsSource);
  const scrimColor = pageLightMatch?.[1] ?? palettes.colors.get(scrimColorKey);
  const text = parseColor(palettes.colors.get('text'));
  const secondary = parseColor(palettes.colors.get('textSecondary'));
  const cardWhite = { r: 255, g: 255, b: 255, a: 0.72 };
  const scrim = parseColor(scrimColor);
  if (!scrim || !text || !secondary) return null;

  let worstText = null;
  let worstSecondary = null;
  let worstCard = null;
  for (const sky of [...DAY_SKY, ...NIGHT_SKY]) {
    const skyColor = parseColor(sky.color);
    if (!skyColor) continue;
    const background = composite({ ...scrim, a: alpha }, skyColor);
    const textRatio = contrastRatio(text, background);
    const secondaryRatio = contrastRatio(secondary, background);
    const cardBackground = composite(cardWhite, background);
    const cardRatio = contrastRatio(secondary, cardBackground);
    if (!worstText || textRatio < worstText.ratio) worstText = { ratio: textRatio, sky, background };
    if (!worstSecondary || secondaryRatio < worstSecondary.ratio) worstSecondary = { ratio: secondaryRatio, sky, background };
    if (!worstCard || cardRatio < worstCard.ratio) worstCard = { ratio: cardRatio, sky, background: cardBackground };
  }
  return { worstText, worstSecondary, worstCard };
}

function auditSkyRegistry() {
  const violations = [];
  const { scrimConstant, entries } = parseSkyRegistry();
  const routes = parseNavRoutes();

  if (!Number.isFinite(scrimConstant)) {
    violations.push(`无法解析 ${REGISTRY_FILE} 的 SKY_CONTENT_SCRIM_OPACITY`);
  }
  const registered = new Set(entries.map((entry) => entry.screen));
  for (const route of routes) {
    if (!registered.has(route)) violations.push(`缺少天空登记：ScreenName '${route}'`);
  }
  for (const entry of entries) {
    if (!routes.includes(entry.screen)) violations.push(`天空登记有多余路由 '${entry.screen}'`);
    if (entry.skyRegion && !['full', 'top-fade', 'none'].includes(entry.skyRegion)) {
      violations.push(`'${entry.screen}' 的 skyRegion '${entry.skyRegion}' 不合法`);
    }
    if (entry.skyRegion !== 'top-fade') continue;
    if (!Number.isFinite(entry.scrim)) {
      violations.push(`'${entry.screen}' 是 top-fade 但 scrim 不是可解析的数字`);
      continue;
    }
    const contract = evaluateScrimContract(entry.scrim);
    if (!contract) {
      violations.push(`'${entry.screen}' 的纱幕合同无法计算`);
      continue;
    }
    if (contract.worstSecondary.ratio < 4.5) {
      violations.push(
        `'${entry.screen}' 纱幕 ${entry.scrim}：textSecondary 最差 ${contract.worstSecondary.ratio.toFixed(2)}:1`
        + `（${contract.worstSecondary.sky.period} ${contract.worstSecondary.sky.color}）< 4.5`,
      );
    }
    if (contract.worstText.ratio < 4.5) {
      violations.push(
        `'${entry.screen}' 纱幕 ${entry.scrim}：text 最差 ${contract.worstText.ratio.toFixed(2)}:1 < 4.5`,
      );
    }
    if (contract.worstCard.ratio < 4.5) {
      violations.push(
        `'${entry.screen}' 纱幕 ${entry.scrim}：surface 卡片上的 textSecondary 最差 ${contract.worstCard.ratio.toFixed(2)}:1 < 4.5`,
      );
    }
  }

  const topFade = entries.filter((entry) => entry.skyRegion === 'top-fade');
  const full = entries.filter((entry) => entry.skyRegion === 'full');
  const none = entries.filter((entry) => entry.skyRegion === 'none');
  const summary = {
    scrimConstant,
    routes: routes.length,
    total: entries.length,
    topFade: topFade.length,
    full: full.length,
    none: none.length,
    sample: (() => {
      const alpha = topFade.find((entry) => Number.isFinite(entry.scrim))?.scrim;
      return Number.isFinite(alpha) ? evaluateScrimContract(alpha) : null;
    })(),
  };
  return { violations, summary };
}

// ---------------------------------------------------------------------------
// 页头契约（SKY-C：Context 下发 tone + AppHeader 自带柔和底）
// ---------------------------------------------------------------------------

const SKY_HEADER_FILE = 'app/src/components/sky/skyHeaderSurface.ts';
const SKY_READABILITY_FILE = 'app/src/components/sky/SkyReadabilityContext.tsx';
const APP_SHELL_FILE = 'app/App.tsx';
const HEADER_MIN_CONTRAST = 4.5;

/** 解析页头底色的不透明度与色相 token（组件内唯一来源）。 */
function parseHeaderPlate() {
  const { source } = readSource(SKY_HEADER_FILE);
  const alphas = new Map();
  const alphaBlock = /SKY_HEADER_PLATE_ALPHA[^{]*\{([\s\S]*?)\}/.exec(source)?.[1] ?? '';
  for (const m of alphaBlock.matchAll(/(light|dark)\s*:\s*([\d.]+)/g)) alphas.set(m[1], Number(m[2]));
  const surfaces = new Map();
  const surfaceBlock = /PLATE_SURFACE[^{]*\{([\s\S]*?)\}/.exec(source)?.[1] ?? '';
  for (const m of surfaceBlock.matchAll(/(light|dark)\s*:\s*colors\.([\w$]+)/g)) surfaces.set(m[1], m[2]);
  return { source, alphas, surfaces };
}

function headerInk(name) {
  // `parseSimplePalette` skips an entry that follows a top-level comment line
  // (e.g. `pageLight` / `pageWarm` sit under one). Read the token source directly.
  const fromSource = new RegExp(`(?:^|\\s)${name}:\\s*'([^']+)'`).exec(colorsSource)?.[1];
  const raw = fromSource ?? palettes.colors.get(name);
  return raw ? parseColor(raw) : null;
}

/** 半透明文字色先合成到底色再算对比度（与 `skyHeaderSurface.ts` 一致）。 */
function inkRatio(ink, background) {
  return contrastRatio(composite(ink, background), background);
}

const HEADER_TITLE_LADDER = { light: ['text'], dark: ['onPrimary'] };
const HEADER_SUBTITLE_LADDER = {
  light: ['textSecondary', 'text'],
  dark: ['nightTextMuted', 'onPrimary'],
};

/** 复现 `pickInk`：按层级取第一个达标的候选，否则取对比度最高者。 */
function resolveHeaderInk(ladder, background) {
  for (const name of ladder) {
    const ink = headerInk(name);
    if (ink && inkRatio(ink, background) >= HEADER_MIN_CONTRAST) {
      return { name, ratio: inkRatio(ink, background) };
    }
  }
  let best = null;
  for (const name of ladder) {
    const ink = headerInk(name);
    if (!ink) continue;
    const ratio = inkRatio(ink, background);
    if (!best || ratio > best.ratio) best = { name, ratio };
  }
  return best;
}

/** 该天空采样下运行时选出的 tone（与 homeReadability 同一规则）。 */
function headerToneForSky(skyColor) {
  const ink = parseColor(palettes.colors.get('ink'));
  const white = parseColor(palettes.colors.get('onPrimary'));
  const darkWorst = contrastRatio(ink, skyColor);
  const lightWorst = contrastRatio(white, skyColor);
  return lightWorst > darkWorst ? 'dark' : 'light';
}

function evaluateHeaderOnSky(plate, tone, skyColor) {
  const hue = headerInk(plate.surfaces.get(tone));
  if (!hue) return null;
  // 运行时把 alpha 量化到 1/255（8 位十六进制），这里同步，避免审计比实际略乐观。
  const alpha = Math.round(plate.alphas.get(tone) * 255) / 255;
  const background = composite({ ...hue, a: alpha }, skyColor);
  return {
    background,
    title: resolveHeaderInk(HEADER_TITLE_LADDER[tone], background),
    subtitle: resolveHeaderInk(HEADER_SUBTITLE_LADDER[tone], background),
  };
}

function evaluateHeaderOnSurface(plate, tone, surfaceColor) {
  if (!surfaceColor) return null;
  return evaluateHeaderOnSky(plate, tone, surfaceColor);
}

function auditSkyHeader() {
  const violations = [];
  const plate = parseHeaderPlate();

  if (plate.alphas.size !== 2 || plate.surfaces.size !== 2) {
    violations.push(`无法解析 ${SKY_HEADER_FILE} 的 SKY_HEADER_PLATE_ALPHA / PLATE_SURFACE`);
  }
  if (!/readableOn\s*\(/.test(plate.source) || !/compositeOver\s*\(/.test(plate.source)) {
    violations.push(`${SKY_HEADER_FILE} 未用 readableOn / compositeOver 从底色推导文字色（禁止写死字色）`);
  }
  if (/\b(?:title|subtitle|glyph)\s*:\s*['"]#/.test(plate.source)) {
    violations.push(`${SKY_HEADER_FILE} 出现写死的页头文字色`);
  }

  // 接线：App 根层提供 Context，AppHeader 消费它，显式 tone 仍然优先。
  const appSource = readSource(APP_SHELL_FILE).source;
  if (!/<SkyReadabilityProvider\b/.test(appSource) || !/value=\{skyReadability\}/.test(appSource)) {
    violations.push(`${APP_SHELL_FILE} 未在根层提供 <SkyReadabilityProvider value={skyReadability}>`);
  }
  if (!readSource(SKY_READABILITY_FILE).source.includes('createContext')) {
    violations.push(`${SKY_READABILITY_FILE} 不是 Context 实现`);
  }
  const headerSource = readSource(FILES.appHeader).source;
  if (!/useSkyReadability\s*\(/.test(headerSource)) {
    violations.push(`${FILES.appHeader} 未消费 SkyReadabilityContext（页头会退回 1.0:1）`);
  }
  if (!/tone\s*\?\?\s*readability\?\.tone/.test(headerSource)) {
    violations.push(`${FILES.appHeader} 没有实现“显式 tone 优先、否则取 Context tone”`);
  }
  if (!/resolveSkyHeaderSurface\s*\(/.test(headerSource)) {
    violations.push(`${FILES.appHeader} 没有渲染自身柔和底（resolveSkyHeaderSurface）`);
  }

  // 每个未显式传 tone 的调用点都落在 Context 覆盖范围内。
  const noToneCallSites = [];
  const walkSrc = (dir) => {
    const out = [];
    const absolute = path.join(REPO_ROOT, dir);
    let names = [];
    try {
      names = readdirSync(absolute);
    } catch {
      return out;
    }
    for (const name of names) {
      const rel = `${dir}/${name}`;
      let stat;
      try {
        stat = statSync(path.join(REPO_ROOT, rel));
      } catch {
        continue;
      }
      if (stat.isDirectory()) out.push(...walkSrc(rel));
      else if (name.endsWith('.tsx')) out.push(rel);
    }
    return out;
  };
  for (const file of walkSrc('app/src')) {
    if (file.endsWith('components/AppHeader.tsx')) continue;
    const { source } = readSource(file);
    for (const match of source.matchAll(/<AppHeader\b([\s\S]*?)\/>/g)) {
      if (/(^|\s)tone=/.test(match[1])) continue;
      noToneCallSites.push(file);
      break;
    }
  }

  // 对比度契约：每个天空采样按它自己选的 tone；再叠到不透明页面表面（Provider 在根层，
  // 日程子屏等会继承 tone，但背后不是天空）。
  const surfaceSamples = [
    { label: 'pageLight', color: headerInk('pageLight') },
    { label: 'pageWarm', color: headerInk('pageWarm') },
    { label: 'pageNight', color: headerInk('pageNight') },
    { label: 'drawerSurface', color: headerInk('drawerSurface') },
    { label: '#FFFFFF', color: parseColor('#FFFFFF') },
  ].filter((entry) => entry.color);

  const day = [];
  const night = [];
  for (const sky of DAY_SKY) {
    const skyColor = parseColor(sky.color);
    if (!skyColor) continue;
    const tone = headerToneForSky(skyColor);
    const result = evaluateHeaderOnSky(plate, tone, skyColor);
    if (!result) continue;
    day.push({ sky, tone, ...result });
  }
  for (const sky of NIGHT_SKY) {
    const skyColor = parseColor(sky.color);
    if (!skyColor) continue;
    const tone = headerToneForSky(skyColor);
    const result = evaluateHeaderOnSky(plate, tone, skyColor);
    if (!result) continue;
    night.push({ sky, tone, ...result });
  }

  const inherited = surfaceSamples.map((entry) => {
    const dark = evaluateHeaderOnSurface(plate, 'dark', entry.color);
    const light = evaluateHeaderOnSurface(plate, 'light', entry.color);
    return { label: entry.label, dark, light };
  });

  const worstOf = (rows, key) => rows.reduce((worst, row) => (!worst || row[key].ratio < worst[key].ratio ? row : worst), null);
  const dayTitle = worstOf(day, 'title');
  const daySubtitle = worstOf(day, 'subtitle');
  const nightTitle = worstOf(night, 'title');
  const nightSubtitle = worstOf(night, 'subtitle');

  for (const [label, rows] of [['白昼', day], ['夜间', night]]) {
    for (const row of rows) {
      if (row.title.ratio < HEADER_MIN_CONTRAST) {
        violations.push(`${label}页头标题：${row.tone} 底叠在 ${row.sky.period} ${row.sky.color} = ${row.title.ratio.toFixed(2)}:1 < 4.5`);
      }
      if (row.subtitle.ratio < HEADER_MIN_CONTRAST) {
        violations.push(`${label}页头副标题：${row.tone} 底叠在 ${row.sky.period} ${row.sky.color} = ${row.subtitle.ratio.toFixed(2)}:1 < 4.5`);
      }
      // 页头底必须厚到承载语义上的次要色；否则副标题被迫退化成正文色，
      // 等于“柔和底”被悄悄削薄（0.86 / 0.55 的回归会在这里被挡住）。
      const intended = HEADER_SUBTITLE_LADDER[row.tone][0];
      if (row.subtitle.name !== intended) {
        violations.push(
          `${label}页头副标题退化为 ${row.subtitle.name}（${row.subtitle.ratio.toFixed(2)}:1）：`
          + `${row.tone} 底的 ${row.sky.period} ${row.sky.color} 承载不住 ${intended}，说明页头底太薄`,
        );
      }
    }
  }
  // 继承 Provider 的不透明页面：Provider 在根层，日程子屏等“继承 tone 但背后不是天空”
  // 的页头也必须达标。tone=light 只会在亮天空出现，因此只检查浅色页面；
  // tone=dark 可能在浅色页面上出现（夜间），也要检查。
  for (const entry of inherited) {
    if (!entry.dark || !entry.light) continue;
    if (entry.label !== 'pageNight') {
      if (entry.light.title.ratio < HEADER_MIN_CONTRAST) {
        violations.push(`页头标题落在不透明 ${entry.label}（tone=light）= ${entry.light.title.ratio.toFixed(2)}:1 < 4.5`);
      }
      if (entry.light.subtitle.ratio < HEADER_MIN_CONTRAST) {
        violations.push(`页头副标题落在不透明 ${entry.label}（tone=light）= ${entry.light.subtitle.ratio.toFixed(2)}:1 < 4.5`);
      }
    }
    if (entry.dark.title.ratio < HEADER_MIN_CONTRAST) {
      violations.push(`页头标题落在不透明 ${entry.label}（tone=dark）= ${entry.dark.title.ratio.toFixed(2)}:1 < 4.5`);
    }
    if (entry.dark.subtitle.ratio < HEADER_MIN_CONTRAST) {
      violations.push(`页头副标题落在不透明 ${entry.label}（tone=dark）= ${entry.dark.subtitle.ratio.toFixed(2)}:1 < 4.5`);
    }
    if (entry.dark.subtitle.name !== HEADER_SUBTITLE_LADDER.dark[0]) {
      violations.push(`页头副标题落在不透明 ${entry.label}（tone=dark）退化为 ${entry.dark.subtitle.name}：页头底太薄`);
    }
    if (entry.label !== 'pageNight' && entry.light.subtitle.name !== HEADER_SUBTITLE_LADDER.light[0]) {
      violations.push(`页头副标题落在不透明 ${entry.label}（tone=light）退化为 ${entry.light.subtitle.name}：页头底太薄`);
    }
  }

  return {
    violations,
    alphas: plate.alphas,
    noToneCallSites,
    day: { title: dayTitle, subtitle: daySubtitle },
    night: { title: nightTitle, subtitle: nightSubtitle },
    inherited: inherited.map((entry) => ({
      label: entry.label,
      darkTitle: entry.dark.title.ratio,
      darkSubtitle: entry.dark.subtitle.ratio,
      lightTitle: entry.light.title.ratio,
      lightSubtitle: entry.light.subtitle.ratio,
    })),
  };
}

function main() {
  console.log('JunLuo 昼夜天空文字对比静态审计');
  console.log('规则：DESIGN_LANGUAGE.md §2.4 / §12.1 / §12.2');
  console.log('天空色来源：app/assets/appearance/home-and-chat.json:5-11；由 app/src/utils/sky.ts:26-58 装载与渐变；app/App.tsx:581-588 使用。');
  console.log('白昼组：dawn / morning / noon / afternoon / evening；夜间组：midnight / night。');
  console.log('');

  let violationPages = 0;
  let passPages = 0;
  let manualPages = 0;

  const toneAudit = auditToneSelection();
  const toneAuditFails = toneAudit.forbidden.length > 0 || !toneAudit.usesContrast || !toneAudit.usesReadableOn;
  console.log(`[${toneAuditFails ? '违规' : '通过'}] 天空文字选色机制（${toneAudit.relativePath}）`);
  console.log(`  · contrastRatio：${toneAudit.usesContrast ? '已使用' : '未使用'}；readableOn：${toneAudit.usesReadableOn ? '已使用' : '未使用'}`);
  if (toneAudit.forbidden.length > 0) {
    console.log(`  · 禁止的亮度阈值近似：${toneAudit.forbidden.join('、')}`);
  } else {
    console.log('  · 未发现 getHexLuminance / 0.46 亮度阈值 / relativeLuminance 比较。');
  }
  console.log('');

  const registryAudit = auditSkyRegistry();
  const registryViolations = registryAudit.violations;
  const registrySummary = registryAudit.summary;
  console.log(`[${registryViolations.length ? '违规' : '通过'}] 天空登记表 / 纱幕合同（${REGISTRY_FILE}）`);
  console.log(`  · 路由 ${registrySummary.routes} 条；登记 ${registrySummary.total} 条（full ${registrySummary.full} / top-fade ${registrySummary.topFade} / none ${registrySummary.none}）`);
  console.log(`  · 共享纱幕 SKY_CONTENT_SCRIM_OPACITY = ${registrySummary.scrimConstant}；top-fade 每条都按自己的 scrim 重算`);
  if (registrySummary.sample) {
    const sample = registrySummary.sample;
    console.log(
      `  · 最差采样：text ${sample.worstText.ratio.toFixed(2)}:1 / textSecondary ${sample.worstSecondary.ratio.toFixed(2)}:1`
      + ` / surface 卡片次要文字 ${sample.worstCard.ratio.toFixed(2)}:1`,
    );
    console.log(`  · 最差天空色：${sample.worstSecondary.sky.period} ${sample.worstSecondary.sky.color}`);
  }
  for (const violation of registryViolations) console.log(`  - ${violation}`);
  console.log('');

  const headerAudit = auditSkyHeader();
  const headerViolations = headerAudit.violations;
  console.log(`[${headerViolations.length ? '违规' : '通过'}] 页头契约（AppHeader 柔和底 + SkyReadabilityContext）`);
  console.log(
    `  · 底色：浅色 tone=${headerAudit.alphas.get('light')} / 深色 tone=${headerAudit.alphas.get('dark')}`
    + '（色相分别取 colors.pageLight / colors.pageNight）',
  );
  if (headerAudit.day.title && headerAudit.night.title) {
    const { day, night } = headerAudit;
    console.log(
      `  · 最差 标题：白昼 ${day.title.title.ratio.toFixed(2)}:1（${day.title.sky.period} ${day.title.sky.color}）`
      + ` / 夜间 ${night.title.title.ratio.toFixed(2)}:1（${night.title.sky.period} ${night.title.sky.color}）`,
    );
    console.log(
      `  · 最差 副标题：白昼 ${day.subtitle.subtitle.ratio.toFixed(2)}:1（${day.subtitle.sky.period} ${day.subtitle.sky.color}）`
      + ` / 夜间 ${night.subtitle.subtitle.ratio.toFixed(2)}:1（${night.subtitle.sky.period} ${night.subtitle.sky.color}）`,
    );
  }
  console.log(
    `  · 未显式传 tone 的 AppHeader 调用点 ${headerAudit.noToneCallSites.length} 处，全部由根层 Context 提供 tone`,
  );
  for (const entry of headerAudit.inherited) {
    console.log(
      `  · 继承 Context 落在不透明 ${entry.label}：tone=dark ${entry.darkTitle.toFixed(2)}:1 / ${entry.darkSubtitle.toFixed(2)}:1；`
      + `tone=light ${entry.lightTitle.toFixed(2)}:1 / ${entry.lightSubtitle.toFixed(2)}:1`,
    );
  }
  for (const violation of headerViolations) console.log(`  - ${violation}`);
  console.log('');

  for (const page of PAGES) {
    const violations = [];
    const manuals = [];
    const passnotes = [];

    for (const check of page.overSky) {
      const result = evaluateCheck(page, check);
      if (result.manual) {
        manuals.push(result.message);
        continue;
      }
      if (result.allowlisted) {
        passnotes.push(`${result.style} 已列入 ALLOWLIST`);
        continue;
      }
      if (result.fails) {
        violations.push(result);
      }
    }

    for (const check of page.adaptiveChecks ?? []) {
      const result = evaluateAdaptiveCheck(page, check);
      if (result.manual) {
        manuals.push(result.message);
        continue;
      }
      if (result.fails) {
        violations.push(result);
      } else {
        passnotes.push(`${result.style} ${result.region === 'body' ? '页身' : '页头'}带：白昼 ${result.day.ratio.toFixed(2)}:1 / 夜间 ${result.night.ratio.toFixed(2)}:1`);
      }
    }

    const colorFiles = page.colorFiles ?? [page.file];
    const colorCount = colorFiles.reduce((total, file) => total + countColorDeclarations(file), 0);
    const adaptiveEvidence = page.adaptive.evidence.filter((snippet) => (
      readSource(page.file).source.includes(snippet)
    ));
    const hasAdaptive = adaptiveEvidence.length > 0;

    let status;
    if (violations.length > 0) {
      status = '违规';
      violationPages += 1;
    } else if (manuals.length > 0) {
      status = '需人工';
      manualPages += 1;
    } else {
      status = '通过';
      passPages += 1;
    }

    const headerBits = [];
    headerBits.push(`${page.page}（${page.label}）`);
    if (page.skyVisible) {
      headerBits.push('动态天空可见');
    } else {
      headerBits.push(`固定底色 ${page.fixedBackground}`);
    }
    headerBits.push(`提取 ${colorCount} 处 color`);
    headerBits.push(`直接压天空 ${page.overSky.length} 处`);
    if (page.overSky.length + (page.adaptiveChecks?.length ?? 0) > 0) {
      headerBits.push(`违规 ${violations.length} 处`);
    }
    if (page.adaptive.required && !hasAdaptive) {
      headerBits.push('未采用按对比度选色');
    } else if (hasAdaptive) {
      headerBits.push('存在按对比度选色机制');
    }
    console.log(`[${status}] ${headerBits.join('；')}`);

    if (page.adaptive.note) {
      console.log(`  · ${page.adaptive.note}`);
    }
    if (page.skyVisible && page.adaptive.required && !hasAdaptive) {
      console.log('  · 未采用按对比度选色（未发现 getOverlayTextStyle / getSkyTextTone / backgroundReadability 等价机制）。');
    }
    const uncheckedCount = Math.max(0, colorCount - page.overSky.length);
    if (uncheckedCount > 0) {
      console.log(`  · 其余 ${uncheckedCount} 处 color 未列入压天空清单（多由卡片/气泡等本地底色承载）；祖先背景无法静态确认时需人工复核。`);
    }

    for (const result of violations) {
      if (result.adaptive) {
        console.log(`  - ${result.style}: ${formatAdaptiveResult(result)}`);
      } else {
        console.log(`  - ${result.style}: ${formatResult(result)}`);
      }
      if (result.note) console.log(`    ${result.note}`);
    }
    for (const message of manuals) {
      console.log(`  ? ${message}`);
    }
    for (const message of passnotes) {
      console.log(`  · ${message}`);
    }
    console.log('');
  }

  console.log(`页面合计 ${PAGES.length}：通过 ${passPages}，违规 ${violationPages}，需人工 ${manualPages}。`);
  if (violationPages > 0 || toneAuditFails || registryViolations.length > 0 || headerViolations.length > 0) {
    console.log('结论：天空文字选色仍在使用亮度阈值，或动态/固定文字/纱幕/页头在白天/夜间天空下低于阈值，退出码 1。');
    process.exitCode = 1;
  } else {
    console.log('结论：天空文字按对比度选色，登记表纱幕与页头柔和底满足昼夜阈值，且未发现低于阈值的文字色。');
    process.exitCode = 0;
  }
}

main();
