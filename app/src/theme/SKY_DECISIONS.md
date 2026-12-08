# 天空方案：所有者决定与实施细则

决定时间：2026-12-08。依据：`SKY_CONTINUITY_PLAN.md`（分析与风险）、`DESIGN_LANGUAGE.md`、`MOTION_DESIGN.md`。

## 一、选定方案

**顶部天空 + 向下渐隐到内容纱幕**（不是整页天空）。

- 页面顶部保留天空，头部区域能看到天空。
- 向下渐隐到足够厚的纱幕，内容区保持现有可读性。
- 天空层唯一，挂在 App 根容器、`transitionHost` 之外，始终挂载，不随路由卸载。
- 转场只动内容层，天空不动；主页面与子页面切换时背景不变。
- `sky`、`weatherKind`、`readability` 只在 App 计算一次并下发，页面不得自行计算天空。

## 二、六项决定

| # | 事项 | 决定 |
|---|---|---|
| 1 | 夜空页（今日时间轴、身体数据） | **保留 `pageNight` 例外**，不改天空 + 纱幕 |
| 2 | 天空范围 | **顶部天空 + 向下渐隐**到内容纱幕 |
| 3 | `pageWarm` / `pageLight` 身份色 | **改为卡片色调**，不再作为页面底色 |
| 4 | 天空刷新 | 保留 60 秒实时更新，**转场期间暂停刷新** |
| 5 | 豁免范围 | **阅读器纸张主题、手机限制原生聊天、图片背景模式、剧场全屏**全部豁免 |
| 6 | 转场缩放 | **去掉 0.94 缩放**，只保留位移与淡入 |

## 三、实施硬约束

1. **可读性优先**：任何文字与底色的组合必须 ≥ 4.5:1（正文）与 ≥ 3:1（大字），白昼与夜间两种天空都要满足。纱幕厚度以实测为准，不以"看起来好看"为准。
2. **纱幕厚度**：顶部天空区域可薄，内容区必须厚到让现有文字与卡片达标；渐隐过渡区不得出现低于阈值的文字。
3. **卡片**：白卡压在天空上边界对比约 1.1:1，因此内容区卡片必须落在厚纱幕之上，或改用带描边的卡片；不得让卡片直接压在薄天空上。
4. **审计与规范必须先改**：
   - `DESIGN_LANGUAGE.md` 把"非沉浸页出现天空"视为缺陷，需要改为"子页使用顶部天空 + 纱幕"。
   - `audit-page-surfaces.mjs` 要求根容器是 `colors.page*`，需要改为允许"透明根 + 天空纱幕"并登记豁免页。
   - `audit-day-night.mjs` 是固定清单，需要扩展到所有使用天空的页面。
   - `verify-release-config.mjs` 断言旧的 HomeScreen 天空挂法，需要更新。
5. **转场**：去掉缩放后，确认内容层位移与淡入期间不会露出根容器底色；天空层不参与转场。
6. **减弱动效**：直接落终态，天空与转场都不注册动画。
7. **豁免页不得被审计误判**：第 5 项的四个豁免必须在审计里显式登记。

## 四、实施顺序（与其它包的关系）

- **不得与 N4-a（拆路由）并行**：两者都要改 `App.tsx`。天空实施排在 N4-a 完成之后。
- 准备阶段（基线录屏、登记表、独立审计脚本）可与 N4-a 并行，但**不得修改现有审计脚本与 `App.tsx`**。
- 实施按 `SKY_CONTINUITY_PLAN.md` 的 S2–S7 推进；S2、S4、S5、S6 必须真机录屏抽帧验证（闪动只能靠抽帧发现）。

## 五、验收

1. `npm run check` 全绿（含扩展后的 `audit:day-night`、修订后的 `audit-page-surfaces`）。
2. 全量 eval 42/42；`npm run test:public` 29/29。
3. 录屏抽帧：主页面 ↔ 子页面切换瞬间，天空层位置与颜色不变化（帧间差异只在内容层）。
4. 每批重拍受影响页面，逐屏确认文字清晰；未复核的屏标"未复核"。
5. 真机 `logcat` 无 FATAL EXCEPTION。

## 六、SKY-C 上层收口（2026-12-08，B 组反馈的两个缺陷）

修的是审批后的两个真实回归，不改页面文件（`app/src/screens/**` 由 A 组并行维护）。

### 决定 7：页头自带柔和底 + 天空可读性只下发一次

- **问题**：12 个设置类页面没有拿到天空可读性，`AppHeader` 默认 `tone="light"`，
  标题 `colors.text` / 副标题 `colors.textSecondary` 直接压夜空，只有 1.0–2.2:1。
- **下发**：`SkyReadabilityContext`（`app/src/components/sky/SkyReadabilityContext.tsx`）
  由 `App.tsx` 在根层提供一次 `{ tone, skyTheme, scrimOpacity }`；页面仍不得自算天空。
  `AppHeader` 未显式传 `tone` 时取 Context，**显式 `tone` 仍然优先**，28 个已接入页面
  的调用不变。
- **页头底色**：`AppHeader` 在标题行背后画一层与页头同宽、圆角 `lg` 的柔和底：
  浅色 tone = `pageLight` @ **0.95**，深色 tone = `pageNight` @ **0.80**。状态栏那一条
  不铺底，顶部仍能看到天空。文字色由 `readableOn` / `compositeOver` 从该底色推导。
- **为什么不是 0.86 / 0.55**：以实测为准（硬约束 1）。0.86 时副标题在最亮白昼天空
  `#70B7FF` 上只有 **4.27:1**；0.55 时“继承 Provider 但背后不是天空”的浅色子屏
  （日程的 `GoalManagerScreen` / `DayTemplateScreen` 等）白字 3.82:1、副标题 2.72:1。
  0.95 / 0.80 使 19 个天空采样 + 5 个不透明页面表面全部 ≥4.5:1，而在夜空上 0.80
  与夜空几乎同色，观感不变。
- **最差对比**：标题 白昼 9.62:1（`#70B7FF`）/ 夜间 13.08:1（`#0A7D99`）；
  副标题 白昼 4.53:1 / 夜间 7.23:1（副标题为 `rgba(255,255,255,0.7)` 合成后的值）。

### 渐隐带几何（缺陷 2）

- `SKY_SCRIM_FADE_HEIGHT_DP` 由 **220 → 160**：160dp 处 alpha = 0.98，
  夜间最暗天空下正文 9.57:1、`textSecondary` 4.51:1、16/600 区块标题 3.78:1。
- 渐隐带 72–160dp 仍是过渡区：130dp 处 alpha≈0.646，`textSecondary` 2.13:1，
  区块标题 1.79:1。因此新增**可选**包装器 `SkyPageBody`（`SkyScrim.tsx` 导出，
  默认顶部留白 40dp，把首个区块推到 160dp）与常量 `SKY_PAGE_BODY_TOP_PADDING_DP`。
- **状态：尚未接入**。页面文件不在本包所有权内，接入时逐页确认首个区块的实测位置；
  在此之前，设置页/AiSettings 的 `pageDescription`、PromptDiagnostics 的
  `sectionHeading` 仍压在最上方 30–40dp 的渐隐带内（夜间 1.8–2.1:1，已知未达成）。

### 审计

- `audit:day-night` 新增“页头契约”：App 提供 Provider、`AppHeader` 消费、
  显式 tone 优先、柔和底由 `readableOn` 推导；按 19 个天空采样 + 5 个不透明页面
  表面重算标题/副标题对比，<4.5:1 或“副标题被迫退化成正文色”都判失败。
  页头退回 1.0:1、把 tone 写死成 `light`、或把柔和底削薄到 0.86 / 0.55 都会被这一步挡住。
- `audit:sky-continuity` 新增：满不透明度位置 ≤160dp、`SkyScrim` 的三个默认值必须
  引用 `skyPages.ts` 常量（写死数字即违规）。
- `verify:release-config` 新增 `sky-header-readability-context` 与纱幕 160dp 检查。

## 七、SKY-E 天气继承收口（2026-12-08）

需求：首页能看到雨/雪/星光，进入子页面后看不到或明显变淡。

### 根因（按源码与真机帧）

1. **根层本身是对的**：`App.tsx:1912-1917` 的 `<AppSkyLayer>` 在 `transitionHost`
   之外，传了 `weatherKind` 与 `effectsReady`。设置页、记忆页顶部天空带能看到
   星光/雨丝，说明根层天气画布一直在跑。
2. **页面又各自挂了一份天空**：`HomeScreen / ChatScreenView / FocusScreen /
   PeriodScreen / BodyScreen / ShiyingScreen / TheaterScreen` 仍用
   `BackgroundSurface` 作为整页根。`BackgroundSurface` 会再渲染一份
   `SkyBackground + WeatherOverlay`，把根层完全盖住。
   - `App.tsx:2047-2052` 没有给 `FocusScreen` 传 `weatherKind` →
     `SkyBackground` 默认 `'unknown'`，白天等于没有雨雪。
   - `ChatScreenView.tsx:356` 硬编码 `weatherKind="clear"` → 首页下雨时聊天永远晴天。
3. **同一种天气有两份实例**：首页的雨由 `HomeScreen` 自己那份画，设置页的雨由
   根层画；两实例的挂载时间不同，相位必然不同，跨页看就是“换了一场雨”。

### 修复

- `BackgroundSurface` 新增 `ownsSky`，默认 **false**：
  - 页面调用 → 只渲染一个 `flex:1` 透明容器，**不再画渐变、不再挂 WeatherOverlay**；
  - 只有 `AppSkyLayer` 显式 `ownsSky`，全 App 只有一份天空/天气实例。
- 于是首页、聊天、专注、与你、拾荧、小剧场都直接看到根层天气；设置/记忆等
  `SkyScrim` 页面本来就透出根层，行为不变。图片背景模式也只在根层渲染一次。
- 保留的例外：`TheaterFullScreen`（整屏 Modal，登记 `theater-fullscreen`）、
  外观衣柜的“天气预览”（用户主动打开的单效果试看，不是页面背景）。
- 顶部 72dp 是天气唯一可见区：`SkyScrim` 从 72dp 开始渐隐、160dp 满纱幕，
  这是对比度硬约束，不是本次修复能放宽的。首页/聊天/专注这类**无纱幕**的整页
  天空仍能看到全屏天气。

### 真机帧（`screenshots/after-unify/sky-weather/`）

- `before-rain-home.png`：首页整屏雨丝；`before-rain-chat.png`：同一时刻聊天
  只有星光、没有雨（硬编码 clear 的证据）。
- `before-rain-settings.png`、`before-rain-memory.png`：根层雨只在顶部天空带
  可见，纱幕以下被 0.98 的内容纱幕盖住。
- 修复后同一路径重拍，见 `after-rain-*.png`；聊天/专注的雨不再消失。

### 审计

- `audit:sky-continuity` 新增：
  - `App.tsx` 必须把 `weatherKind` 与 `effectsReady` 传给 `<AppSkyLayer>`；
  - `AppSkyLayer` 必须声明 `ownsSky`；
  - 页面文件不得挂 `<WeatherOverlay>`（外观衣柜预览为登记例外）；
  - 页面 `<BackgroundSurface>` 不得声明 `ownsSky`；
  - `BackgroundSurface` 的 `ownsSky` 默认必须是 false 且有透明透传分支；
  - `SKY_SCRIM_CLEAR_HEIGHT_DP ≥ 72`，且 `SkyScrim` 前两个色标 alpha 为 0。

### 未覆盖

- 页面内**不透明子面板**（如往来 → 动态的 `BaiyunPostsPanel`）仍会整块盖住根层；
  这些是页面/子视图根样式，需页面归属方迁移为透明 + 纱幕。本包不改 `src/screens/**`。
- 阅读器（reader-paper）、手机限制原生聊天仍在登记例外内。
