#!/usr/bin/env node
/**
 * 天空连续性静态审计（准备阶段，只读源码，不连设备）。
 *
 * 检查对象：`app/src/theme/skyPages.ts`（登记表）与它映射到的页面文件。
 * 本脚本由实施阶段维护；**不得**把它当成现有审计的替代品——
 * `audit-page-surfaces.mjs` / `audit-day-night.mjs` 仍各自负责表面与对比度。
 *
 * 检查项：
 * 1. 登记表覆盖 `src/types/navigation.ts` 的全部 `ScreenName`（缺一个即违规）。
 * 2. 每个 `exempt` 都在允许集合内（含 `SKY_MODE_EXEMPTIONS`）。
 * 3. `skyRegion: 'top-fade'` 的 `scrim` 必须是数字且不低于共享常量
 *    `SKY_CONTENT_SCRIM_OPACITY`（本阶段已填 0.98；null 视为违规）。
 * 4. 扫描页面文件根容器是否仍声明 `colors.pageLight/pageWarm/pageNight`：
 *    这些是“需迁移”，**不算违规**（页面迁移尚未开始），不影响退出码。
 * 5. 页面文件自行计算天空（`getCurrentSkyTheme` / `getSkyBackgroundReadability`）
 *    且未登记为豁免表面 → 违规，列出文件与行号。
 * 6. 根层：`App.tsx` 必须挂载 `<AppSkyLayer>` 且在 `transitionHost` 之外、
 *    去掉内容缩放、转场期间暂停/延后天空刷新；`AppSkyLayer` 必须复用
 *    `BackgroundSurface`（支持图片背景模式），`SkyScrim` 必须使用共享常量。
 *
 * 路由 → 页面文件的映射是显式的（`PAGE_FILES`），不解析 `App.tsx`：
 * 另一个包正在改 `App.tsx`，解析它会制造假失败。映射变更时同步这里。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const NAV_FILE = 'src/types/navigation.ts';
const REGISTRY_FILE = 'src/theme/skyPages.ts';
const APP_FILE = 'App.tsx';
const ROOT_LAYER_FILE = 'src/components/sky/AppSkyLayer.tsx';
const SCRIM_FILE = 'src/components/sky/SkyScrim.tsx';

const ALLOWED_EXEMPT = new Set([
  'reader-paper',
  'phone-native-chat',
  'image-background',
  'theater-fullscreen',
  'night-page',
]);

/** 路由 → 页面文件（相对 app/）。根样式可能拆在 styles 文件里，一并列出。 */
const PAGE_FILES = {
  home: ['src/screens/HomeScreen.tsx'],
  chat: ['src/screens/ChatScreen.tsx', 'src/chat/ChatScreenView.tsx'],
  'favorites': ['src/screens/FavoritesScreen.tsx'],
  memory: ['src/screens/MemoryScreen.tsx'],
  'memory-maintenance': ['src/screens/MemoryDuplicateCleanupScreen.tsx'],
  'memory-current-states': ['src/screens/MemoryBrowserScreen.tsx'],
  'memory-understandings': ['src/screens/MemoryBrowserScreen.tsx'],
  'memory-pending': ['src/screens/MemoryBrowserScreen.tsx'],
  expense: ['src/screens/ExpenseScreen.tsx'],
  period: ['src/screens/PeriodScreen.tsx'],
  body: ['src/screens/BodyScreen.tsx', 'src/bodySignal/BodyDataFeature.tsx'],
  theater: ['src/screens/TheaterScreen.tsx'],
  shiying: ['src/screens/ShiyingScreen.tsx'],
  focus: ['src/screens/FocusScreen.tsx'],
  letter: ['src/screens/LetterScreen.tsx'],
  'co-reading': ['src/screens/CoReadingScreen.tsx', 'src/reading/components/ReadingReaderView.tsx'],
  schedule: ['src/screens/ScheduleScreen.tsx', 'src/screens/schedule/ScheduleScreen.styles.ts'],
  'assistant-diary': ['src/screens/AssistantDiaryScreen.tsx'],
  'social-drafts': ['src/screens/SocialDraftBoxScreen.tsx'],
  'today-timeline': ['src/screens/TodayTimelineScreen.tsx'],
  settings: ['src/screens/SettingsScreen.tsx'],
  'device-sync': ['src/screens/DeviceSyncSettingsScreen.tsx'],
  'tool-settings': ['src/screens/ToolSettingsScreen.tsx'],
  appearance: ['src/screens/AppearanceSettingsScreen.tsx'],
  'ai-settings': ['src/screens/AiSettingsScreen.tsx'],
  'ai-diagnostics': ['src/screens/AiSettingsScreen.tsx'],
  'phone-manager': ['src/screens/AiSettingsScreen.tsx'],
  'memory-settings': ['src/screens/AiSettingsScreen.tsx'],
  'proactive-settings': ['src/screens/AiSettingsScreen.tsx'],
  'relationship-settings': ['src/screens/AiSettingsScreen.tsx'],
  'prompt-diagnostics': ['src/screens/PromptDiagnosticsScreen.tsx'],
  'voice-call-settings': ['src/screens/VoiceCallSettingsScreen.tsx'],
  'camera-perception': ['src/screens/CameraPerceptionSettingsScreen.tsx'],
  'camera-observation-history': ['src/screens/CameraObservationHistoryScreen.tsx'],
  'nearby-world': ['src/screens/NearbyWorldSettingsScreen.tsx'],
  'body-signal': ['src/screens/BodySignalScreen.tsx'],
  'body-signal-activity': ['src/screens/BodySignalActivityScreen.tsx', 'src/bodySignal/BodySignalActivityView.tsx'],
  'body-signal-sleep': ['src/screens/BodySignalSleepScreen.tsx', 'src/bodySignal/BodySignalSleepView.tsx'],
  backup: ['src/screens/BackupScreen.tsx'],
  'secret-package': ['src/screens/SecretPackageScreen.tsx'],
};

/** 已登记豁免、可以自行取天空的子表面文件（相对 app/）。 */
const EXEMPT_SKY_FILES = new Set([
  'src/theater/TheaterFullScreen.tsx', // theater-fullscreen
  'src/reading/components/ReadingReaderView.tsx', // reader-paper
  'src/phoneRestriction/PhoneLockChatPresentation.tsx', // phone-native-chat
]);

/** 自算天空的扫描范围（页面与它们的子视图目录）。 */
const SCAN_DIRS = [
  'src/screens',
  'src/chat',
  'src/theater',
  'src/reading',
  'src/bodySignal',
  'src/phoneRestriction',
];

const violations = [];
const migrations = [];

const read = (rel) => readFileSync(resolve(appDir, rel), 'utf8');
const lineOf = (text, index) => text.slice(0, index).split(/\r?\n/).length;

// ---------------------------------------------------------------- 路由口径
const navText = read(NAV_FILE);
const unionMatch = /export type ScreenName\s*=([\s\S]*?);/.exec(navText);
if (!unionMatch) {
  console.error(`无法解析 ${NAV_FILE} 的 ScreenName 联合类型。`);
  process.exit(2);
}
const routes = [...unionMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

// ---------------------------------------------------------------- 登记表
// Windows 检出是 CRLF：`[^']+'(.*)$` 这类带 $ 的逐行解析会被行尾 \r 打断，
// 最后一个条目会被静默丢掉（曾漏掉 `secret-package`）。先统一成 LF。
const regText = read(REGISTRY_FILE).replace(/\r\n/g, '\n');
const scrimConstant = Number(/export const SKY_CONTENT_SCRIM_OPACITY\s*=\s*([\d.]+)/.exec(regText)?.[1]);
if (!Number.isFinite(scrimConstant)) {
  console.error(`无法在 ${REGISTRY_FILE} 解析 SKY_CONTENT_SCRIM_OPACITY。`);
  process.exit(2);
}
if (!/export const SKY_CONTENT_SCRIM_COLOR\s*=\s*colors\.pageLight/.test(regText)) {
  violations.push(`SKY_CONTENT_SCRIM_COLOR 必须引用 colors.pageLight（${REGISTRY_FILE}）`);
}
const arrayStart = regText.indexOf('export const SKY_PAGES');
if (arrayStart < 0) {
  console.error(`无法在 ${REGISTRY_FILE} 找到 SKY_PAGES。`);
  process.exit(2);
}
const arrayEnd = regText.indexOf('\n] as const', arrayStart);
const arrayText = regText.slice(arrayStart, arrayEnd < 0 ? undefined : arrayEnd);

const entries = [];
let cursor = 0;
for (const line of arrayText.split(/\r?\n/)) {
  const at = arrayText.indexOf(line, cursor);
  cursor = at < 0 ? cursor : at + line.length;
  const m = /^\s*\{\s*screen:\s*'([^']+)'(.*)$/.exec(line);
  if (!m) continue;
  const rest = m[2];
  const skyRegion = /skyRegion:\s*'([^']+)'/.exec(rest)?.[1];
  const scrimRaw = /scrim:\s*(null|[A-Za-z_$][\w$]*|[\d.]+)/.exec(rest)?.[1];
  const exempt = /exempt:\s*'([^']+)'/.exec(rest)?.[1];
  const scrim = scrimRaw === undefined
    ? undefined
    : scrimRaw === 'null'
      ? null
      : Number.isFinite(Number(scrimRaw))
        ? Number(scrimRaw)
        : scrimRaw === 'SKY_CONTENT_SCRIM_OPACITY' ? scrimConstant : Number.NaN;
  entries.push({
    screen: m[1],
    skyRegion,
    scrim,
    exempt,
    line: lineOf(regText, arrayStart + at),
  });
}

const modeExempts = [...regText.matchAll(/\{\s*mode:\s*'([^']+)'[\s\S]*?exempt:\s*'([^']+)'/g)]
  .map((m) => m[2]);

// ---------------------------------------------------------------- 1. 覆盖
const registered = new Set();
for (const entry of entries) {
  if (registered.has(entry.screen)) {
    violations.push(`登记表重复：'${entry.screen}'（skyPages.ts:${entry.line}）`);
  }
  registered.add(entry.screen);
  if (!routes.includes(entry.screen)) {
    violations.push(`登记表有多余路由：'${entry.screen}' 不在 ScreenName 中（skyPages.ts:${entry.line}）`);
  }
  if (!entry.skyRegion) {
    violations.push(`'${entry.screen}' 缺少 skyRegion（skyPages.ts:${entry.line}）`);
  } else if (!['full', 'top-fade', 'none'].includes(entry.skyRegion)) {
    violations.push(`'${entry.screen}' 的 skyRegion '${entry.skyRegion}' 不合法（skyPages.ts:${entry.line}）`);
  }
}
const missing = routes.filter((route) => !registered.has(route));
for (const route of missing) violations.push(`缺少登记：ScreenName '${route}' 没有 skyPages.ts 条目`);

// ---------------------------------------------------------------- 2. 例外值
for (const entry of entries) {
  if (!entry.exempt) continue;
  if (!ALLOWED_EXEMPT.has(entry.exempt)) {
    violations.push(`'${entry.screen}' 的 exempt '${entry.exempt}' 不在允许集合（skyPages.ts:${entry.line}）`);
  }
}
for (const exempt of modeExempts) {
  if (!ALLOWED_EXEMPT.has(exempt)) {
    violations.push(`SKY_MODE_EXEMPTIONS 的 exempt '${exempt}' 不在允许集合`);
  }
}

// ---------------------------------------------------------------- 3. 纱幕
for (const entry of entries) {
  if (entry.skyRegion !== 'top-fade') continue;
  if (entry.scrim === undefined || Number.isNaN(entry.scrim)) {
    violations.push(`'${entry.screen}' 是 top-fade 但缺少/无法解析 scrim 字段（skyPages.ts:${entry.line}）`);
    continue;
  }
  if (entry.scrim === null) {
    violations.push(`'${entry.screen}' 是 top-fade 但 scrim 仍为 null；应使用 SKY_CONTENT_SCRIM_OPACITY（skyPages.ts:${entry.line}）`);
    continue;
  }
  if (!(entry.scrim >= 0.5 && entry.scrim <= 1)) {
    violations.push(`'${entry.screen}' 的 scrim=${entry.scrim} 超出 0.5–1（skyPages.ts:${entry.line}）`);
  } else if (entry.scrim < scrimConstant) {
    violations.push(
      `'${entry.screen}' 的 scrim=${entry.scrim} 低于共享常量 ${scrimConstant}；`
      + `夜间 textSecondary 会跌破 4.5:1（skyPages.ts:${entry.line}）`,
    );
  }
}

// ---------------------------------------------------------------- 4. 需迁移
const rootStyleRe = /\b(?:page|root|screen|pageRoot)\s*:\s*\{([^}]*)\}/g;
const pageTokenRe = /backgroundColor\s*:\s*colors\.page(?:Light|Warm|Night)/;

for (const entry of entries) {
  if (entry.skyRegion !== 'top-fade') continue;
  for (const file of PAGE_FILES[entry.screen] ?? []) {
    const abs = resolve(appDir, file);
    let text;
    try {
      statSync(abs);
      text = readFileSync(abs, 'utf8');
    } catch {
      violations.push(`'${entry.screen}' 映射的页面文件不存在：${file}`);
      continue;
    }
    for (const m of text.matchAll(rootStyleRe)) {
      if (!pageTokenRe.test(m[1])) continue;
      const token = /colors\.page(Light|Warm|Night)/.exec(m[1])?.[0] ?? 'colors.page*';
      migrations.push({
        screen: entry.screen,
        file,
        line: lineOf(text, m.index ?? 0),
        token,
      });
      break;
    }
  }
}

// ---------------------------------------------------------------- 5. 自算天空
function walk(dir) {
  const out = [];
  const abs = resolve(appDir, dir);
  for (const name of readdirSafe(abs)) {
    const rel = join(dir, name);
    let st;
    try { st = statSync(resolve(appDir, rel)); } catch { continue; }
    if (st.isDirectory()) out.push(...walk(rel));
    else if (name.endsWith('.tsx') || name.endsWith('.ts')) out.push(rel);
  }
  return out;
}
function readdirSafe(abs) {
  try { return readdirSync(abs); } catch { return []; }
}

const skyCallRe = /\b(?:getCurrentSkyTheme|getSkyBackgroundReadability)\s*\(/;
const selfSky = [];
for (const dir of SCAN_DIRS) {
  for (const file of walk(dir)) {
    const posix = file.split(/[\\/]/).join('/');
    if (EXEMPT_SKY_FILES.has(posix)) continue;
    if (posix.startsWith('src/theme/')) continue;
    const text = readFileSync(resolve(appDir, file), 'utf8');
    const lines = text.split(/\r?\n/);
    lines.forEach((lineText, i) => {
      if (!skyCallRe.test(lineText)) return;
      if (/^\s*(?:\/\/|\*|\/\*)/.test(lineText)) return; // 注释
      selfSky.push(`${posix}:${i + 1}  ${lineText.trim().slice(0, 110)}`);
    });
  }
}
for (const hit of selfSky) {
  violations.push(`页面自行计算天空（应由 App 下发）：${hit}`);
}

// ---------------------------------------------------------------- 6. 根层天空
const appText = read(APP_FILE);
if (!appText.includes("from './src/components/sky/AppSkyLayer'")) {
  violations.push(`App.tsx 未引用根层天空 AppSkyLayer`);
}
const skyAt = appText.indexOf('<AppSkyLayer');
const hostAt = appText.indexOf('<Animated.View style={[styles.transitionHost, transitionStyle]}>');
if (skyAt < 0) {
  violations.push('App.tsx 未挂载 <AppSkyLayer>');
} else if (hostAt < 0) {
  violations.push('App.tsx 找不到带 transitionStyle 的 transitionHost');
} else if (skyAt > hostAt) {
  violations.push('根天空层在 transitionHost 之内；它必须位于转场层之外且始终挂载');
}
if (appText.includes('<AppSkyLayer') && /styles\.root[\s\S]{0,80}backgroundColor:\s*skyBottomColor/.test(appText)) {
  violations.push('App.tsx 仍按路由切换根容器底色（styles.root + skyBottomColor）');
}
if (!/filter\(\(entry\) => !\('scale' in entry\)\)/.test(appText)) {
  violations.push('App.tsx 未从内容转场中移除 scale（所有者决定 6）');
}
if (!/transitioningRef\.current/.test(appText) || !/pendingSkyRefreshRef/.test(appText)) {
  violations.push('App.tsx 未在转场期间暂停/延后天空刷新（所有者决定 4）');
}

const layerText = read(ROOT_LAYER_FILE);
if (!layerText.includes('BackgroundSurface')) {
  violations.push('AppSkyLayer 未复用 BackgroundSurface；图片背景模式将无法跟随根层');
}
if (!/active\b/.test(layerText)) {
  violations.push('AppSkyLayer 未固定 active；天空渐变会随页面卸载');
}
// 天气只在根层算一次并下发：漏传 weatherKind 会让子页天气退回默认
// `'unknown'`（白天等于没有雨雪，夜间只剩星星），这正是“子页不继承天气”。
if (!/\bweatherKind=\{weatherKind\}/.test(appText)) {
  violations.push('App.tsx 没有把 weatherKind 传给 <AppSkyLayer>：子页会失去雨/雪/云');
}
if (!/\beffectsReady=\{weatherAnimationsReady\}/.test(appText)) {
  violations.push('App.tsx 没有把 effectsReady 传给 <AppSkyLayer>：根层天气画布永不挂载');
}
if (!/\bownsSky\b/.test(layerText)) {
  violations.push('AppSkyLayer 未声明 ownsSky：页面 BackgroundSurface 会再挂一份天空/天气');
}
const scrimText = read(SCRIM_FILE);
if (!scrimText.includes('SKY_CONTENT_SCRIM_OPACITY') || !scrimText.includes('LinearGradient')) {
  violations.push('SkyScrim 未使用共享纱幕常量或缺少渐变实现');
}

// ---------------------------------------------------------------- 7. 纱幕几何
// 满不透明度位置必须 ≤160dp，且 SkyScrim 只能从登记表取常量（否则两处会悄悄分叉）。
const MAX_FADE_HEIGHT_DP = 160;
const fadeMatch = /export const SKY_SCRIM_FADE_HEIGHT_DP\s*=\s*([\d.]+)/.exec(regText);
const clearMatch = /export const SKY_SCRIM_CLEAR_HEIGHT_DP\s*=\s*([\d.]+)/.exec(regText);
const fadeDp = fadeMatch ? Number(fadeMatch[1]) : Number.NaN;
const clearDp = clearMatch ? Number(clearMatch[1]) : Number.NaN;
if (!Number.isFinite(fadeDp)) {
  violations.push(`无法解析 ${REGISTRY_FILE} 的 SKY_SCRIM_FADE_HEIGHT_DP`);
} else if (fadeDp > MAX_FADE_HEIGHT_DP) {
  violations.push(
    `SKY_SCRIM_FADE_HEIGHT_DP = ${fadeDp}dp 超过 ${MAX_FADE_HEIGHT_DP}dp：`
    + '首个区块标题会重新落回渐隐带（130dp 处 textSecondary 只有 2.13:1）',
  );
}
if (!Number.isFinite(clearDp)) {
  violations.push(`无法解析 ${REGISTRY_FILE} 的 SKY_SCRIM_CLEAR_HEIGHT_DP`);
} else if (Number.isFinite(fadeDp) && clearDp >= fadeDp) {
  violations.push(`SKY_SCRIM_CLEAR_HEIGHT_DP (${clearDp}) 必须小于 SKY_SCRIM_FADE_HEIGHT_DP (${fadeDp})`);
}
for (const [prop, constant] of [
  ['scrim', 'SKY_CONTENT_SCRIM_OPACITY'],
  ['clearHeight', 'SKY_SCRIM_CLEAR_HEIGHT_DP'],
  ['fadeHeight', 'SKY_SCRIM_FADE_HEIGHT_DP'],
]) {
  if (!new RegExp(`${prop}\\s*=\\s*${constant}\\b`).test(scrimText)) {
    violations.push(`SkyScrim 的默认 ${prop} 不是登记表常量 ${constant}（两处常量会分叉）`);
  }
  if (new RegExp(`${prop}\\s*=\\s*[\\d.]+`).test(scrimText)) {
    violations.push(`SkyScrim 把 ${prop} 写死成数字；必须引用 ${constant}`);
  }
}

// ---------------------------------------------------------------- 8. 天气继承
// 页面不得自己再挂 WeatherOverlay / 天空：天气只有一个实例，挂在 App 根层。
const PAGE_SCAN_DIRS = ['src/screens', 'src/chat', 'src/theater', 'src/reading', 'src/bodySignal'];
const weatherMountExceptions = new Set([
  // 外观衣柜的“天气预览”是用户主动打开的单效果试看，不是页面背景。
  'src/screens/AppearanceSettingsScreen.tsx',
]);
for (const dir of PAGE_SCAN_DIRS) {
  for (const file of walk(dir)) {
    const posix = file.split(/[\\/]/).join('/');
    if (weatherMountExceptions.has(posix)) continue;
    const text = readFileSync(resolve(appDir, file), 'utf8');
    if (!/<WeatherOverlay\b/.test(text)) continue;
    violations.push(`页面自行挂载 WeatherOverlay（天气必须只在根层）：${posix}`);
  }
}

// 页面用 BackgroundSurface 时必须走透明容器；声明 ownsSky 会再画一份天空。
for (const dir of PAGE_SCAN_DIRS) {
  for (const file of walk(dir)) {
    const posix = file.split(/[\\/]/).join('/');
    const text = readFileSync(resolve(appDir, file), 'utf8');
    const mount = /<BackgroundSurface\b([\s\S]{0,400}?)\/?>/.exec(text);
    if (!mount) continue;
    if (/\bownsSky\b/.test(mount[1])) {
      violations.push(`页面 BackgroundSurface 声明了 ownsSky（会盖住根层天气）：${posix}`);
    }
  }
}

// BackgroundSurface 默认必须是“只透传 children”，根层显式开启 ownsSky。
const surfaceText = read('src/components/BackgroundSurface.tsx');
if (!/\bownsSky\s*=\s*false\b/.test(surfaceText)) {
  violations.push('BackgroundSurface 的 ownsSky 默认值不是 false：页面会默认再挂一份天空');
}
if (!/if\s*\(!ownsSky\)/.test(surfaceText)) {
  violations.push('BackgroundSurface 缺少 !ownsSky 的透明透传分支');
}

// 顶部 72dp 必须完全透明：状态栏/页头带下方的天气才有地方显示。
const MIN_CLEAR_HEIGHT_DP = 72;
if (!Number.isFinite(clearDp)) {
  violations.push(`无法解析 ${REGISTRY_FILE} 的 SKY_SCRIM_CLEAR_HEIGHT_DP`);
} else if (clearDp < MIN_CLEAR_HEIGHT_DP) {
  violations.push(
    `SKY_SCRIM_CLEAR_HEIGHT_DP = ${clearDp}dp 小于 ${MIN_CLEAR_HEIGHT_DP}dp：`
    + '顶部天空带会把天气一起盖住',
  );
}
if (!/colors=\{\[withAlpha\(color, 0\), withAlpha\(color, 0\),/.test(scrimText)) {
  violations.push('SkyScrim 前两个色标不是 alpha 0：顶部 72dp 不再透明，天气被纱幕盖住');
}

// ---------------------------------------------------------------- 输出
const full = entries.filter((e) => e.skyRegion === 'full').length;
const topFade = entries.filter((e) => e.skyRegion === 'top-fade').length;
const none = entries.filter((e) => e.skyRegion === 'none').length;
const exempts = entries.filter((e) => e.exempt);

console.log('天空连续性审计（只读源码，不连设备）');
console.log(`  路由口径 ${NAV_FILE}：${routes.length} 条 ScreenName`);
console.log(`  登记表   ${REGISTRY_FILE}：${entries.length} 条（full ${full} / top-fade ${topFade} / none ${none}）`);
console.log(`  共享纱幕 SKY_CONTENT_SCRIM_OPACITY = ${scrimConstant}（top-fade 内容区下限）`);
if (Number.isFinite(fadeDp) && Number.isFinite(clearDp)) {
  console.log(
    `  纱幕几何：${clearDp}dp 起渐隐，${fadeDp}dp 达到满不透明度（上限 ${MAX_FADE_HEIGHT_DP}dp）`
    + `；${fadeDp}dp 处 alpha = ${scrimConstant}`,
  );
}
console.log('');
console.log(`  覆盖：${routes.length - missing.length}/${routes.length}${missing.length ? `，缺 ${missing.length}` : '，全部登记'}`);
console.log(`  豁免：${exempts.length ? exempts.map((e) => `${e.screen}=${e.exempt}`).join(', ') : '无'}`);
if (modeExempts.length) console.log(`  全局模式例外：${modeExempts.join(', ')}`);
console.log('');

if (migrations.length) {
  console.log(`需迁移（≠违规，实施尚未开始）：${migrations.length} 条`);
  for (const m of migrations) {
    console.log(`  - ${m.screen.padEnd(26)} ${m.file}:${m.line}  ${m.token}`);
  }
  console.log('');
}
if (violations.length) {
  console.error(`天空连续性审计失败：${violations.length} 条违规`);
  for (const v of violations) console.error(`  - ${v}`);
  process.exitCode = 1;
} else {
  console.log(`通过：0 违规，${migrations.length} 条需迁移（不影响退出码）。`);
}
