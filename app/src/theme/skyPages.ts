/**
 * 天空页登记表（S1）。
 *
 * 单一事实源：路由 → 天空区域 / 内容纱幕 / 例外。实施阶段由 `App.tsx`
 * （根天空层、状态栏、纱幕下发）与审计脚本（`audit-sky-continuity.mjs`、
 * 修订后的 `audit-page-surfaces.mjs` / `audit-day-night.mjs`）读取。
 *
 * **本阶段接线范围**：`App.tsx` 已读取本表（根天空是否可见、状态栏 tone、夜空例外）；
 * 页面仍各自挂 `BackgroundSurface`，页面根容器与 `SkyScrim` 的迁移在 S3–S5。
 * 因此本表同时是“当前根层事实”和“下一阶段迁移清单”。
 *
 * 依据：`SKY_DECISIONS.md`（2026-12-08 所有者决定）与
 * `SKY_CONTINUITY_PLAN.md`（§2 目标状态、§4 S0–S7）。
 *
 * 字段：
 * - `skyRegion`
 *   - `full`：沉浸页。天空是整页背景的一部分（现有 `BackgroundSurface` 页）。
 *   - `top-fade`：子页。顶部保留天空，向下渐隐到内容纱幕。
 *   - `none`：不使用天空，保持现有实色表面（夜空页）。
 * - `scrim`：内容区纱幕不透明度。`top-fade` 使用共享常量
 *   `SKY_CONTENT_SCRIM_OPACITY`（当前 0.98，推算见下方注释）；其余为 `null`。
 *   厚度以 `DESIGN_LANGUAGE.md` 的对比度阈值为准，以真机实测复核，不以观感决定。
 * - `exempt`：本路由携带的例外表面。可与 `full` / `top-fade` 并存，
 *   表示该路由内的**子视图**整屏豁免（例如 co-reading 的阅读器、
 *   theater 的全屏 Modal）；`none` 时表示整条路由豁免。
 *
 * 例外总表（`SKY_DECISIONS.md` 决定 5 / §三.7）：
 * - `reader-paper`：阅读器纸张主题（`ReadingReaderView` 用 `theme.page`）。
 * - `phone-native-chat`：手机限制原生聊天（`PhoneLockChatPresentation` /
 *   `PhoneRestrictionSkyBackground.kt`，不在 React 根天空内）。
 * - `image-background`：用户自定义图片背景（`BackgroundSurface` 的
 *   `mode === 'image'`，全局模式，见 `SKY_MODE_EXEMPTIONS`）。
 * - `theater-fullscreen`：剧场全屏阅读 / 编辑（`TheaterFullScreen` 自带天空）。
 * - `night-page`：整屏 `pageNight` 的夜空页（今日时间轴、身体数据）。
 *
 * 路由口径：`src/types/navigation.ts` 的 `ScreenName`（首页四区后共 42 条：
 * N4-a 的 40 条 + `life` / `now` 两个枢纽页）。
 */
import { colors } from './colors';
import type { ScreenName } from '../types/navigation';

export type SkyPageEntry = {
  screen: string;              // 路由名
  skyRegion: 'top-fade' | 'none' | 'full';
  scrim: number | null;        // 内容区纱幕不透明度；none 时为 null
  exempt?: 'reader-paper' | 'phone-native-chat' | 'image-background' | 'theater-fullscreen' | 'night-page';
  note?: string;
};

/**
 * 内容区纱幕的共享配置（`SKY_DECISIONS.md` §二 决定 2 / §三 硬约束 2–3）。
 *
 * 纱幕 = 覆盖在天空之上的浅色层：页头带保持透明以露出天空，向下在
 * `SKY_SCRIM_FADE_HEIGHT_DP` 内渐隐到 `SKY_CONTENT_SCRIM_OPACITY`，内容区达到“接近
 * `pageLight`”的厚度。共享组件见 `src/components/sky/SkyScrim.tsx`。
 *
 * 厚度推算（白昼 13 个采样 + 夜间 6 个采样，见 `audit-day-night.mjs`）：
 * - 底色取 `colors.pageLight #F7FBFA`；对每个天空色按 alpha 合成后再算对比度。
 * - 最差采样是夜间 `#1A183D`。`colors.textSecondary #697184` 是当前子页
 *   最常见的正文/副标题色，也是最先跌破 4.5:1 的颜色：
 *   alpha 0.975 → 4.46:1（不达标）；0.980 → 4.51:1；0.985 → 4.55:1；
 *   0.990 → 4.60:1。
 * - 同一 alpha 下 `colors.text #384052`（正文）为 9.57:1，`colors.surface`
 *   （白 72% 卡片）上的 `textSecondary` 为 4.78:1，大字 3:1 要求更宽裕。
 * - 因此内容区取 **0.98**（最低达标值）；0.98 以上只增加厚度、不再解决
 *   新的对比问题。真机若因取色/profile 出现 4.4x，按 0.985 / 0.99 上调。
 * - 顶部天空完全透明区 `SKY_SCRIM_CLEAR_HEIGHT_DP = 72`（状态栏 + 页头），
 *   渐隐终点 `SKY_SCRIM_FADE_HEIGHT_DP = 160`（SKY-C 由 220 收紧）。
 *
 * 160dp 处的实测值（`audit:sky-continuity` 会重算并卡住这个几何）：
 * - alpha = 0.98（满厚度），夜间最暗天空下正文 9.57:1、`textSecondary` 4.51:1，
 *   16/600 的区块标题色 `#668381` 为 3.78:1（大字 ≥3:1）。
 * - 渐隐带 72–160dp 仍是过渡区：130dp 处 alpha≈0.646，正文只有 4.53:1、
 *   `textSecondary` 2.13:1、区块标题 1.79:1，**不能放正文/卡片**。
 *   因此页面首个区块若要压在带内，必须用 `SkyPageBody`（同文件导出）把内容
 *   推到 ≥160dp；该包装器是可选的，页面接入由页面所属批次完成（见 `SKY_DECISIONS.md`）。
 *
 * 注意：纱幕只解决“内容区”。页头文字走 `AppHeader` 自带的柔和底
 * （`skyHeaderSurface.ts`，由 `SkyReadabilityContext` 下发 tone）。
 */
export const SKY_CONTENT_SCRIM_OPACITY = 0.98;
export const SKY_CONTENT_SCRIM_COLOR = colors.pageLight;
export const SKY_SCRIM_CLEAR_HEIGHT_DP = 72;
export const SKY_SCRIM_FADE_HEIGHT_DP = 160;

/**
 * `SkyPageBody` 的统一顶部留白：把首个区块推到满纱幕之下。
 *
 * 推算：页头盒下沿 ≈ 状态栏(24) + 页面上内边距(16) + 页头 64 + 页头下外边距 16
 * ≈ 120dp；补 40dp 后首个区块从 160dp 开始，正好是渐隐终点。
 * 刘海机（状态栏 44）会更靠下，仍 ≥160dp。
 */
export const SKY_PAGE_BODY_TOP_PADDING_DP = 40;

export const SKY_PAGES = [
  // ---- 沉浸页：天空是整页背景 ----
  { screen: 'home', skyRegion: 'full', scrim: null, note: '首页。现有 BackgroundSurface 的主要迁移源；实施时改为 App 根天空。' },
  { screen: 'chat', skyRegion: 'full', scrim: null, exempt: 'phone-native-chat', note: '聊天。手机限制态的 PhoneLockChatPresentation 走原生渲染链，整屏豁免；普通态天空由 App 下发，天气不得再硬编码 clear。' },
  { screen: 'focus', skyRegion: 'full', scrim: null, note: '专注。现有 BackgroundSurface；首次进入的天气层延迟需随单实例化消失。' },
  { screen: 'period', skyRegion: 'full', scrim: null, note: '与你／身体日记。现有 BackgroundSurface；页内“身体数据”子视图按 body 路由处理。' },
  { screen: 'shiying', skyRegion: 'full', scrim: null, note: '拾荧。现有 BackgroundSurface；文字配色跟随天空可读性。' },
  { screen: 'theater', skyRegion: 'full', scrim: null, exempt: 'theater-fullscreen', note: '小剧场。现有 BackgroundSurface；全屏阅读／编辑 Modal（TheaterFullScreen）自带天空，整屏豁免，实施时改为共享根天空或保留例外。' },
  // ---- 夜空页：整屏 pageNight，保持实色（决定 1 / 硬约束 4） ----
  { screen: 'today-timeline', skyRegion: 'none', scrim: null, exempt: 'night-page', note: '现在该做。整屏 pageNight 夜空页，天空在其不透明根下不可见；本次不改底色。' },
  { screen: 'body', skyRegion: 'none', scrim: null, exempt: 'night-page', note: '身体数据。整屏 pageNight 夜空页（D8）；状态栏 light 图标维持现状。' },

  // ---- 子页：顶部天空 + 向下渐隐到内容纱幕（共享常量 SKY_CONTENT_SCRIM_OPACITY） ----
  { screen: 'favorites', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '聊天收藏。pageLight 根，迁移候选。' },
  { screen: 'memory', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '记忆。pageWarm 根；页头 ink/muted 直接压页底，是首批需处理对象。' },
  { screen: 'memory-maintenance', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '清理重复记忆。pageLight 根。' },
  { screen: 'memory-current-states', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '近况。与另外两个浏览页共用 MemoryBrowserScreen（pageWarm 根）。' },
  { screen: 'memory-understandings', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '认识。与另外两个浏览页共用 MemoryBrowserScreen（pageWarm 根）。' },
  { screen: 'memory-pending', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '待确认。与另外两个浏览页共用 MemoryBrowserScreen（pageWarm 根）。' },
  { screen: 'expense', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '记账。pageWarm 根；自定义页头用字面 ink。' },
  { screen: 'letter', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '往来。pageWarm 根，白卡群。' },
  { screen: 'co-reading', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, exempt: 'reader-paper', note: '共读书架随顶部天空；阅读器整屏用 reader theme 纸张色（#FBF8F1），登记 reader-paper 例外，不由天空替换。' },
  { screen: 'schedule', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '日程。根样式在 schedule/ScheduleScreen.styles.ts（pageWarm）。' },
  { screen: 'assistant-diary', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '白云日记。pageLight 根。' },
  { screen: 'social-drafts', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '社交草稿。pageLight 根。' },
  { screen: 'settings', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '设置。pageLight 根；18 个设置子页的中转站。' },
  { screen: 'life', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '生活枢纽。往来/记忆/记账/日程/共读/与你/身体/感知的入口页，允许纵向滚动。' },
  { screen: 'now', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '此刻枢纽。一起专注与今天的时间轴入口页，允许纵向滚动。' },
  { screen: 'device-sync', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '设备与同步。pageLight 根。' },
  { screen: 'tool-settings', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '工具包与权限。pageWarm 根。' },
  { screen: 'appearance', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '外观衣柜。pageWarm 根；背景模式选项（图片背景）见 SKY_MODE_EXEMPTIONS。' },
  { screen: 'ai-settings', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '模型连接。AiSettingsScreen 共用组件（pageWarm 根）。' },
  { screen: 'ai-diagnostics', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '模型诊断。AiSettingsScreen 共用组件（pageWarm 根）。' },
  { screen: 'phone-manager', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '本机小管家。AiSettingsScreen 共用组件（pageWarm 根）。' },
  { screen: 'memory-settings', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '记忆设置。AiSettingsScreen 共用组件（pageWarm 根）。' },
  { screen: 'proactive-settings', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '主动联系设置。AiSettingsScreen 共用组件（pageWarm 根）。' },
  { screen: 'relationship-settings', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '关系设置。AiSettingsScreen 共用组件（pageWarm 根）。' },
  { screen: 'prompt-diagnostics', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '提示词诊断。pageWarm 根。' },
  { screen: 'voice-call-settings', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '语音通话。pageWarm 根；页内深色状态卡（pageNight）不是整页表面。' },
  { screen: 'camera-perception', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '相机感知。pageWarm 根。' },
  { screen: 'camera-observation-history', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '观察历史。pageLight 根。' },
  { screen: 'nearby-world', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '附近世界。pageLight 根。' },
  { screen: 'body-signal', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '身体信号。pageLight 根。' },
  { screen: 'body-signal-activity', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '活动视图。BodySignalActivityView 的浅色根（#F7FAF5）待迁移。' },
  { screen: 'body-signal-sleep', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '睡眠视图。BodySignalSleepView 的浅色根（#F7FAF5）待迁移。' },
  { screen: 'backup', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '备份。pageWarm 根。' },
  { screen: 'secret-package', skyRegion: 'top-fade', scrim: SKY_CONTENT_SCRIM_OPACITY, note: '秘密包裹。pageLight 根。' },
] as const satisfies readonly SkyPageEntry[];

/**
 * 全局模式例外：不是路由，无法按 `screen` 登记，但同样不得被实现漏掉。
 * `image-background` 覆盖所有路由：用户选自定义图片后，`BackgroundSurface`
 * 切到 `ImageBackground`，文字可读性只能逐图人工复核（静态审计不可判定）。
 */
export const SKY_MODE_EXEMPTIONS = [
  {
    mode: 'image-background',
    exempt: 'image-background',
    note: '背景模式＝“自定义图片”时，所有路由跟随用户图片，不再显示天空；根层天空必须同样支持图片模式，否则切页会变回天空/纯色。',
  },
] as const satisfies readonly {
  mode: 'image-background';
  exempt: NonNullable<SkyPageEntry['exempt']>;
  note: string;
}[];

type RegisteredScreen = (typeof SKY_PAGES)[number]['screen'];
type MissingScreen = Exclude<ScreenName, RegisteredScreen>;

/** 按路由取登记项。App 的状态栏 tone、根天空是否可见都读这一处。 */
export function getSkyPageEntry(screen: ScreenName): SkyPageEntry | undefined {
  return SKY_PAGES.find((entry) => entry.screen === screen);
}

/**
 * 编译期护栏：新增 `ScreenName` 却漏登记时，这里会变成类型错误
 * （`MissingScreen` 不再是 `never`，`true` 无法赋值）。审计脚本在运行期
 * 再查一次，覆盖不跑 tsc 的场景。
 */
export const SKY_PAGES_COVER_ALL_ROUTES: MissingScreen extends never ? true : MissingScreen = true;
