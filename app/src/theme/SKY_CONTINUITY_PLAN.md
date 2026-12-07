# 天空连续性方案（SKY_CONTINUITY_PLAN）

制定时间：2026-12-08。分支：`optimization/phase-1`。
需求来源：`NAVIGATION_REDESIGN.md:140`（所有者决定 4）与 `:146`（N4-c）：**所有子页面都保留天空背景；主页面与子页面切换时背景不得变化（不闪、不换色、不重建）**。

本文是**只读分析 + 方案**，不含实施代码，也不改任何人设、模型指令、角色兜底台词。
所有结论以当前源码为准；无法由源码判定的写“未确定”。

---

## 0. 结论摘要

1. 现在**不存在跨页共享的天空层**。`App.tsx` 的 `backgroundActive` 只保证 `HomeScreen` 不被卸载；`dormantHome` 会把整个首页宿主设为 `opacity: 0`，所以首页天空在别的页面既不可见、也不参与画面。真正可见的天空，是 `home / chat / focus / period / today-timeline` **各自**在页面内部创建的 `BackgroundSurface`。
2. 因此每次进入一个天空页，都是**另一份**天空实例：云/雨/雪/星星的动画时钟、天气类型、挂载时机都不同。`chat` 还把天气硬编码为 `clear`，`period` 与 `today-timeline` 干脆不传天气；`today-timeline` 的天空被不透明 `pageNight` 完全盖住。切换时“背景变了”不是错觉。
3. 转场把**整个页面树（含天空）**放进同一个 `Animated.View` 做位移、缩放、淡入；其下只有**一个纯色根底**（天空页是“渐变色最底部的那一格”，其它页是 `pageLight`）。天空随内容滑走/缩放时会露出这层纯色，这是最确定的闪动来源。
4. 32 条非天空路由仍是纯色底。把它们直接改成天空，现有文字与卡片体系无法直接成立：`textSecondary` 在 13 个白昼天空采样中有 12 个低于 4.5:1；`ink` 在夜空/傍晚采样只有 1.02–1.63:1；白字在白昼天空只有 1.08–2.15:1；0.72 白卡压在正午天空上边界对比约 1.1:1；0.72 白卡上的次要文字压在夜空上只有 2.66:1。
5. 现有规范与审计**明确禁止**“非沉浸页出现天空”（`DESIGN_LANGUAGE.md:343-346`、`:424`，`audit-page-surfaces.mjs:50-60`）。本需求必须先修订规范与审计，否则实现与“全绿”互相矛盾。
6. 建议的路线是：**App 根容器唯一一份天空层（在转场动画层之外）＋ 页面透明 ＋ 统一的天空可读性/纱幕体系**；分 8 步（S0–S7），其中 S2、S4、S5、S6 必须真机录屏抽帧验证。

---

## 1. 现状

### 1.1 天空的实际挂载链路

| 位置 | 事实 | 证据 |
|---|---|---|
| App 根 | 根容器只在“天空页”把底色改成 `skyBottomColor`（渐变最末端色），其它页保持 `colors.pageLight` | `App.tsx:1803`、`App.tsx:588`、`App.tsx:2088-2091` |
| App 根 | `usesSkySurface` 只包含 5 条路由，且只用于根底色与状态栏，不负责挂载天空 | `App.tsx:589-590` |
| 转场 | 所有页面分支都在同一个 `Animated.View` 内；它承载位移/缩放/透明度 | `App.tsx:1804`、`navigation.tsx:59-90`、`motion.ts:25-34` |
| 首页 | 天空在 `HomeScreen` 内部挂载，`active={backgroundActive}`，天气来自首页偏好 | `HomeScreen.tsx:486-491` |
| 首页跨页 | `homeMounted` 一旦进入首页就保持 true；非首页时宿主 `opacity: 0`（不是卸载） | `App.tsx:494`、`:1813-1829`、`:2101-2106` |
| 聊天 | 自身再挂一份天空；天气硬编码 `clear` | `ChatScreenView.tsx:322-327` |
| 专注 | 自身再挂一份天空；首次进入后保持挂载，非专注时 `display: none` | `FocusScreen.tsx:1809-1814`、`App.tsx:1906-1915`、`:2115-2117` |
| 身体日记/经期 | 仅当 `screen === 'period'` 时渲染，离开即卸载；每次进入都新建天空；不传天气 | `App.tsx:1893-1905`、`PeriodScreen.tsx:645` |
| 今日时间轴 | 仅当 `screen === 'today-timeline'` 时渲染，离开即卸载；不传天气 | `App.tsx:1931-1937`、`TodayTimelineScreen.tsx:250` |
| 今日时间轴 | 根容器是不透明 `pageNight`，所以外层天空**实际不可见** | `TodayTimelineScreen.tsx:321-324`；`audit-day-night.mjs:211-226` 也把 `skyVisible` 标成 `false` |
| 天空组件 | 渐变只在 `active` 时渲染；天气层只在挂载后延迟两帧才挂上 | `SkyBackground.tsx:24-38`、`:46-54` |

**关键结论**：`MOTION_DESIGN.md:92` 与 `verify-release-config.mjs:373-376` 所说的“首页天空跨页面保持挂载”，只保证 `HomeScreen` 的状态不被销毁；由于 `dormantHome` 是 `opacity: 0`，它并不保证用户看到同一片天空。

### 1.2 当前各天空实例的差异

| 页面 | 天气来源 | 首次进入 | 离开后 | 后果 |
|---|---|---|---|---|
| home | 计算值（雨/雪/雾/尘） | 启动即挂载 | 宿主透明，实例保留 | 云层继续跑，但不可见 |
| chat | 固定 `'clear'` | 首次进入聊天才挂载，且先显示纯色 loading 壳 | 宿主 `display: none`，实例保留 | 首页有雨/雪时，聊天永远晴天；首次进入云/星延迟出现 |
| focus | 计算值 | 首次进入才挂载 | `display: none`，实例保留 | 首次进入天气层延迟出现 |
| period | 未传（默认 `'unknown'`） | **每次进入重新挂载** | 卸载 | 每次进入重新创建天空；白天没有雨雪，只有夜间星 |
| today-timeline | 未传（默认 `'unknown'`） | **每次进入重新挂载** | 卸载 | 天空被 `pageNight` 盖住；重建也无意义 |

证据：`SkyBackground.tsx:17-26`（默认 `theme = getCurrentSkyTheme()`、`weatherKind = 'unknown'`）、`:54`（WeatherOverlay 挂载）、`WeatherOverlay.tsx:973`（每个实例自己的动画起点）、`:553-577`（实例自己的计时循环）、`App.tsx:1830-1834`（聊天 loading 壳用 `skyBottomColor`）。

### 1.3 切换瞬间的闪动机制（按确定程度排序）

1. **根底露白/露单色（确定）**：转场只保留新页面，旧页面立即卸载；新页面从右侧 92dp（返回 74dp）、缩放 0.94、透明度 0.1 开始。露出的底层不是天空，而是 `App.tsx:1803` 的单一颜色：
   - 进入纯色页时是 `pageLight #F7FBFA`；
   - 进入天空页时是 `skyBottomColor`，即渐变**最底部**的颜色（`App.tsx:588`）。
   于是“从设置返回首页”的起始帧，整屏会先出现夜空的青绿底（`night` 底部 `#0A7D99`）或正午的浅青底（`#D6F7FF`），再被真正的渐变盖住。
2. **天空随内容移动/缩放（确定）**：天空在 `transitionHost` 内部，转场会把整片天空一起位移与缩放，视觉上就是“背景在动”，并持续露出上面的单色底。
3. **天气/云相不一致（确定）**：首页有天气，聊天固定晴天；period 没有天气。切换后天气直接换掉。
4. **首次挂载的天气层延迟（确定，幅度需真机确认）**：`SkyBackground` 先渲染渐变，天气层要等两帧后才 `setEffectsMounted(true)`（`SkyBackground.tsx:27-38`）。首次进入 chat/focus/period 会出现云/星“后来才出现”。`today-timeline` 因 `pageNight` 看不到。
5. **状态栏跳色（确定）**：状态栏 tone 由当前 `screen`、`today-timeline`、`periodBodyNight` 决定（`App.tsx:1805-1811`），切页瞬间会先跳图标颜色。
6. **时间边界换主题（确定，低频）**：`skyNow` 每 60 秒检查一次，只有主题 key/颜色变化才更新（`App.tsx:203`、`:1709-1729`、`:229-236`）。这是有意的昼夜变化，不是切页造成，但会与切页时间点混淆；验收录屏要避开整分钟边界。

### 1.4 目前仍是纯色底的页面与根容器

以下均为“非天空”整页根容器。位置是样式声明所在行（`文件:行号`），不是调用处。

| 家族 | 路由 / 组件 | 根容器 | 位置 |
|---|---|---|---|
| 设置/连接 | settings | `pageLight` | `SettingsScreen.tsx:264-268` |
| 设置/连接 | device-sync | `pageLight` | `DeviceSyncSettingsScreen.tsx:1614-1618` |
| 设置/连接 | tool-settings | `pageWarm` | `ToolSettingsScreen.tsx:959-960` |
| 设置/连接 | appearance | `pageWarm` | `AppearanceSettingsScreen.tsx:745` |
| 设置/连接 | ai-settings / ai-diagnostics / phone-manager / memory-settings / proactive-settings / relationship-settings | `pageWarm`（共用组件） | `AiSettingsScreen.tsx:2495`、`aiSettingsSections.ts:31-33` |
| 设置/连接 | prompt-diagnostics | `pageWarm` | `PromptDiagnosticsScreen.tsx:456` |
| 设置/连接 | voice-call-settings | `pageWarm`（页内有一张 `pageNight` 状态卡，不是整页） | `VoiceCallSettingsScreen.tsx:768-769`、`:809-819` |
| 设置/连接 | nearby-world | `pageLight` | `NearbyWorldSettingsScreen.tsx:757-758` |
| 设置/连接 | camera-perception | `pageWarm` | `CameraPerceptionSettingsScreen.tsx:1459` |
| 设置/连接 | camera-observation-history | `pageLight` | `CameraObservationHistoryScreen.tsx:357` |
| 数据/安全 | backup | `pageWarm` | `BackupScreen.tsx:375` |
| 数据/安全 | secret-package | `pageLight` | `SecretPackageScreen.tsx:404` |
| 记忆 | memory | `pageWarm` | `MemoryScreen.tsx:3080` |
| 记忆 | memory-maintenance | `pageLight` | `MemoryDuplicateCleanupScreen.tsx:185-189` |
| 记忆 | memory-current-states / memory-understandings / memory-pending | `pageWarm`（共用组件） | `MemoryBrowserScreen.tsx:375` |
| 生活 | letter | `pageWarm` | `LetterScreen.tsx:1043-1044` |
| 生活 | expense | `pageWarm` | `ExpenseScreen.tsx:3203` |
| 生活 | schedule | `pageWarm`（样式拆到文件） | `schedule/ScheduleScreen.styles.ts:6` |
| 生活 | favorites | `pageLight` | `FavoritesScreen.tsx:147` |
| 生活 | assistant-diary | `pageLight` | `AssistantDiaryScreen.tsx:737-739` |
| 生活 | social-drafts | `pageLight` | `SocialDraftBoxScreen.tsx:156-157` |
| 身体 | body-signal | `pageLight` | `BodySignalScreen.tsx:1884-1888` |
| 身体 | body-signal-activity | 浅色根 `#F7FAF5`（另有 dark 变体） | `BodySignalActivityView.tsx:148`、`:189` |
| 身体 | body-signal-sleep | 浅色根 `#F7FAF5` | `BodySignalSleepView.tsx:120` |
| 阅读 | co-reading | 阅读器用自带 reader theme（`theme.page`），不是三套页面底 | `ReadingReaderView.tsx:280` |
| 夜空 | today-timeline | `pageNight`（不透明，遮住天空） | `TodayTimelineScreen.tsx:321-324` |
| 夜空（页内） | period 的“身体数据” | `pageNight`（整屏子视图） | `BodyDataFeature.tsx:175`；`PeriodScreen.tsx:284-288` |

**路由之外的整屏面板同样会“换底”**，实施时必须一并处理，否则主/子页连续了、页内切换仍然断：

| 页面内切换 | 目标表面 | 证据 |
|---|---|---|
| period → 身体数据 | `pageNight` 整屏 | `BodyDataFeature.tsx:175`、`PeriodScreen.tsx:652-654` |
| memory → 星图 | `#F5FAFF` 整屏 | `MemoryScreen.tsx:3081`、`:1137-1143` |
| schedule → DayTemplate | `pageLight` | `schedule/DayTemplateScreen.tsx:242` |
| schedule → Goal/Habit/WeekReview | 各自 `s.page` 面板 | `GoalManagerScreen.tsx:14`、`HabitManagerScreen.tsx:49`、`WeekReviewScreen.tsx:18` |
| co-reading → 阅读器 | reader theme 的纸张色 | `ReadingReaderView.tsx:280-332` |
| theater 全屏阅读/编辑 | 自己再挂一份 `SkyBackground` | `TheaterFullScreen.tsx:17`、`:29`、`:41` |

### 1.5 纯色底页面依赖的视觉假设

**头部**：`AppHeader` 的默认 tone 是 `light`，标题 `colors.text`、副标题 `colors.textSecondary`（`AppHeader.tsx:35`、`:124-137`）。全仓库只有两处按天空传 tone：

- `PeriodScreen.tsx:668`：按 `backgroundReadability.headerText` 切 dark/light；
- `TodayTimelineScreen.tsx:257`：固定 `tone="dark"`（因为它压在 `pageNight` 上）。

其余 20 多个 `AppHeader` 调用点全部沿用默认 `light`。在夜空上，`colors.text #384052` 的对比度是 1.02–1.63:1（见 §3.1），完全不可读。`AppHeader` 也没有任何页面级纱幕，标题直接压在页面底色上。

**页面级文字**：不少页面的标题/说明不在卡片里，而是直接压在页面底色上，例如：

- `MemoryScreen.tsx:3086-3088`：菜单/标题 `ink`、副标题 `muted`；
- `ExpenseScreen.tsx:3206-3209`：返回符号、标题 `ink`、副标题 `muted`；
- `ScheduleScreen.styles.ts:10`：`boardTitle` 为字面 `#171923`；
- `LetterScreen.tsx` 的卡片多为实色白，但页头同理。

**卡片**：`colors.surface`（白 72%）、`surfaceStrong`（白 90%）、`outline`（ink 10%）是为“实色暖白/薄荷白页面”设计的（`colors.ts:10-19`、`:43-45`）。在纯色底上，卡片靠“页面比卡片略暖/略冷”区分；天空是随时间变的，卡片与天空的明暗关系不再稳定。

可以把 `surfaceStrong` 当成“夜空文字色/夜空卡片色”看（`DESIGN_LANGUAGE.md:67`、`:185`），但它作为卡片底色在白昼天空上会合成成近白色，作为文字色在白昼天空上又几乎不可见（§3.1）。它**不能原样跨昼夜成立**。

---

## 2. 目标状态定义

### 2.1 “子页面保留天空”的准确含义

本文建议把它定义为以下五条，缺一条都不能保证“背景不变化”：

1. **唯一实例**：整个 App 只有一份天空层，挂在 `App.tsx` 根容器内、`transitionHost` 之外；`HomeScreen / ChatScreenView / FocusScreen / PeriodScreen / TodayTimelineScreen` 不再各自挂 `BackgroundSurface`。
2. **始终挂载**：除启动动画期间外，天空层不随 `screen` 卸载、不随 `homeMounted/chatMounted/focusMounted` 改变；`SkyBackground` 的 `active` 不再绑定当前页面（`SkyBackground.tsx:46` 在 `active=false` 时会直接移除渐变，必须避免）。
3. **同一主题**：`sky`、`weatherKind`、`homeReadability` 只在 App 计算一次，通过 props/context 下发；页面不得自己调用 `getCurrentSkyTheme()`（目前 `TheaterFullScreen.tsx:29`、`:41` 仍在自行取主题）。
4. **页面透明**：所有子页根容器改为透明，不再声明 `pageLight/pageWarm/pageNight`；可读性由页面级纱幕（scrim）与卡片承担，而不是由整页实色底承担。
5. **状态栏同源**：状态栏图标明暗只由当前天空可读性决定，不再按路由特判（移除 `App.tsx:1805-1811` 的 `today-timeline / periodBodyNight` 分支）。

“所有页面共享同一张天空”在实现上不是“复制同一张图”，而是**同一个 React 实例、同一个渐变、同一个天气 canvas、同一个动画时钟、同一个星星种子**。`WeatherOverlay` 的星星种子按“夜晚日期”稳定（`WeatherOverlay.tsx:220-221`、`:2679-2688`），但云/雨相位由每个实例的挂载时间决定（`:973`），所以只要有两份实例，切换就一定会看到相位跳变。

### 2.2 “背景不得变化”的四条硬约束

| 约束 | 含义 | 当前违反点 |
|---|---|---|
| 不重建 | 天空组件不卸载、不重新挂载，`effectsMounted` 不回到 false | period/today-timeline 每次进入重建（`App.tsx:1893`、`:1931`） |
| 不换色 | 所有页面读同一个 `sky.colors`，不因页面切换改变 | 根底在 `skyBottomColor` 与 `pageLight` 之间切换（`App.tsx:1803`） |
| 不跳变 | 天空层不参与转场位移/缩放/透明度；不出现纯色底 | 天空在 `transitionHost` 内（`App.tsx:1804`） |
| 不换天气 | 同一时刻所有页面的 `weatherKind` 相同 | chat 固定 `clear`（`ChatScreenView.tsx:326`），period 未传 |

### 2.3 转场与状态栏

- 天空层放到 `transitionHost` **之外**：内容可以滑入/缩放，天空保持静止。这样内容位移时露出的是天空本身，而不是根底色。
- 内容层保留现有的方向、时长与缓动（`motion.ts:25-34`、`navigation.tsx:59-90`）；是否保留 0.94 缩放需要真机确认（缩放会在四周露出一圈天空，可能被读成“页面浮动”，也可能正好是想要的层次）。见 §6 决定 6。
- 旧页面目前是立即卸载（所有分支都是 `screen === 'x' ? ... : null`，`App.tsx:1855-2012`），没有出场动画。背景连续后，这不再是“换底”，但内容仍会瞬间消失；是否补 160–200ms 内容淡出属于动效优化，不是本需求的必要条件。
- 状态栏在天空上应 `translucent` + 按 `headerText` 取 light/dark；`styles.xml` 的状态栏底色目前是 `#F7FBFA`（`android/app/src/main/res/values/styles.xml:6`、`:15`），只有在状态栏不透明时才会露出，当前是 translucent（`App.tsx:1811`），影响有限，但要与 `DESIGN_LANGUAGE.md:42` 的 D9 一起处理。

### 2.4 夜空页如何与天空共存（取舍）

当前两处整页夜空：`TodayTimelineScreen`（`pageNight`，`:321-324`）与 `period` 内的 `BodyDataFeature`（`pageNight`，`:175`）。它们的设计前提是“白字 90% / 次要白字 70% / 夜空半透明卡”（`colors.ts:43-45`、`DESIGN_LANGUAGE.md:220-224`、`:424`）。把天空露出来后，有三个可行方向：

| 方案 | 做法 | 优点 | 代价（实测） |
|---|---|---|---|
| A. 天空 + 深色纱幕 | 全屏天空上盖 `pageNight` 半透明纱幕，文字/卡片体系不变 | 改动最小；与现有夜空文字兼容；跨页连续 | 要让白字 90% 与白字 70% 在最亮白昼天空上都 ≥4.5:1，纱幕不透明度需 **≥0.75**（`#D6F7FF` 上 0.70 时 70% 白字仅 4.08，0.75 时 4.64；`#FFF9AD` 上 0.75 时 4.61）。只剩约 25% 天空可见，观感接近“带色偏的 pageNight” |
| B. 保留 `pageNight` 例外 | 这两页继续固定深色 | 零对比度风险；夜空身份最强 | 直接违反“所有子页面保留天空、切页背景不变” |
| C. 昼夜自适应夜空页 | 去掉深色纱幕；白昼用 ink 文字/白卡，夜间自动切白字/夜空卡 | 天空完整可见；真正连续 | 需要“昼夜双态的卡片与文字体系”，工作量最大；白天的“沉浸夜空”身份消失 |

**建议**：若严格执行所有者原话，选 **A**，并把“天空只剩约四分之一可见”作为已知取舍写明；若所有者要的是“能明显看见天空”，则必须选 **C**，不能既保留全白字又保留完整天空。B 只能作为登记例外，且会让“所有子页面”出现两个反例。

> 注意：`period` 的身体数据是**页内子视图**，不是独立路由。它现在通过 `onBodyNightChange` 把状态栏切成 light（`PeriodScreen.tsx:284-288`、`App.tsx:1805-1811`）。只要它还是 `pageNight`，从身体日记切到身体数据就会“背景换色”，与主/子页连续是同一类问题。

---

## 3. 风险清单

### 3.1 对比度（最高风险）

天空不是一块固定底色，而是 13 个白昼采样 + 6 个夜间采样（`audit-day-night.mjs:44-73`）。按当前 token 实测：

| 组合 | 结果 | 结论 |
|---|---|---|
| `colors.text #384052`（ink）压在夜间/傍晚天空 | `#1A183D` 1.63、`#202347` 1.45、`#46527A` 1.36、`#3C4075` 1.08、`#433A6B` 1.02、`#292257` 1.39、`#0A7D99` 2.18 | 全部低于 3:1，远低于 4.5:1；默认 `AppHeader` 与页面级 ink 标题在夜空完全不可读 |
| `colors.textSecondary #697184` 压在白昼天空 | 13 个采样中 12 个低于 4.5:1（最低 `#3C4075` 1.97；最高 `#FFF9AD` 4.52） | 副标题、说明、次要标签几乎全部不达标 |
| 白字压在白昼天空 | 1.08–2.15 | 夜空页的白字不能原样保留到白昼天空 |
| `surface`（白 72%）卡片上的 ink 压在夜空 | 5.66（`#1A183D`） | 主文字可以 |
| 同卡片上的 `textSecondary` | 2.66（`#1A183D`）、2.96（`#433A6B`） | **不达标** |
| `surfaceStrong`（白 90%）卡片上的 `textSecondary` | 4.00（`#1A183D`）、4.13（`#433A6B`） | 仍不达标；要到白 96% 才 4.52 / 4.58 |
| 白 72% 卡片与正午天空的边界 | 卡片合成 `#F4FDFF` vs 天空 `#D6F7FF`，约 1.1:1 | 卡片“消失”；`outline` ink 10% 合成后仅 1.18:1，即使 50% 也只有 2.54:1 |

**受影响最大的页面**（按“整页文字都依赖固定底色”的程度）：

1. `TodayTimelineScreen`：整页白字 + `tone="dark"` + `pageNight`（`:257`、`:321-324`），改成天空后白昼全页失效。
2. `BodyDataFeature`（period 页内）：整页夜空卡与白字（`:175`、`audit-day-night.mjs:240-255`）。
3. `MemoryScreen` / `MemoryBrowserScreen`：页头 ink/muted 直接压页底（`MemoryScreen.tsx:3086-3088`、`MemoryBrowserScreen.tsx:269-283`）。
4. `ExpenseScreen` / `ScheduleScreen`：自定义页头 ink / 字面 `#171923`（`ExpenseScreen.tsx:3206-3209`、`ScheduleScreen.styles.ts:10`）。
5. 所有使用默认 `AppHeader` 的 20+ 子页：默认 tone=light（`AppHeader.tsx:35`）。
6. `SettingsScreen` 等设置家族：页头默认 light，正文大量依赖白卡与浅底。

### 3.2 卡片层级与纱幕厚度

- 白卡在纯色底上的“层级”来自页面底色与卡片的色差；天空是动态的，同一张 72% 白卡在正午几乎是白色、在夜空是浅灰（合成值分别约 `#F4FDFF` / `#BFBEC9`）。层级不能再用一个固定 alpha 表达。
- 如果坚持“白色半透明卡”统一处理：夜晚卡片上的次要文字需要 **≥0.96** 的白底才达标（§3.1），这已等同于实色白卡，天空只从卡片边缘透出。
- 更可行的组合是**页面级纱幕**：
  - 白昼页：内容区用白色系纱幕（例如从页头透明渐变到页身接近 `pageLight`），让卡片回到熟悉的浅底关系；
  - 夜空页：内容区用 `pageNight` 纱幕 ≥0.75（§2.4），文字保持白字；
  - 纱幕必须整页统一计算，不能只给某个文字块加底，否则同一页会出现“有的字随天空变色、有的字不随”。
- 现有 `outline`（ink 10%，`colors.ts:19`）在天空上无法提供卡片边界（正午约 1.18:1）。`DESIGN_LANGUAGE.md:186` 又禁止子页投影，因此必须给“天空卡片”单独定义边界方案（更实的描边或色差卡），不能沿用纯色底时代的 10% 描边。

### 3.3 性能与重绘

- 现状最多可同时存在 **3 份天空实例**：`homeMounted`、`chatMounted`、`focusMounted` 一旦变 true 就不再变 false（`App.tsx:494-497`、`:594`、`:699`），三份 `SkyBackground` 各自挂一个 `WeatherOverlay`（`SkyBackground.tsx:54`），各自有动画循环（`WeatherOverlay.tsx:553-577`、`:973`）。首页那份在别的页面仍 `active`（`App.tsx:1820`），只是宿主 `opacity: 0`。
- `opacity: 0` 的子树是否仍让 Skia canvas 继续出帧，源码无法判定（**未确定**）；需要 `dumpsys gfxinfo` 对比。若仍出帧，这是当前就存在的隐性开销。
- 改为唯一全局天空后，实例数下降；但它会**始终可见**，不再是“只有天空页才合成”。列表滚动时：
  - 天空是 `ScrollView` 的兄弟层，列表本身不会重绘天空；
  - 但半透明卡片/纱幕每帧都要与天空混合；页面内容纱幕越透明，滚动时的混合成本越高。
  - 建议密集列表页（设置、记忆、账本、日程）使用较实的内容纱幕，把天空主要留在页头带。
- `sky` 在 App 每次渲染都会重新 `getCurrentSkyTheme(skyNow)`（`App.tsx:581`），`WeatherOverlay` 是 `memo` 但 `theme` 对象每次都是新引用（`WeatherOverlay.tsx:183`、`:199`），会击穿 memo。改为按 `key + colors` 记忆化后再下发。

### 3.4 审计与规范的冲突（必须先解决）

| 冲突点 | 现状 | 需要的修订 |
|---|---|---|
| `DESIGN_LANGUAGE.md:343-346`（§12.3） | “动态天空只属于登记的沉浸页；非沉浸页出现天空色视为缺陷” | 与需求正面冲突。改为“所有路由共享根天空；只有登记例外可用实色纸面” |
| `DESIGN_LANGUAGE.md:25-36`（§2.1） | 页面底色只允许三套 | 需要新增“透明 + 天空纱幕”作为合法页面表面 |
| `DESIGN_LANGUAGE.md:220-224`（§4.9）与 `:424` | 夜空页用固定 `pageNight`，明确否掉动态天空 | 与 §2.4 的方案绑定修订 |
| `audit-page-surfaces.mjs:50-60` | 根样式必须是 `colors.page*`，否则失败 | 需要接受“根透明 + 全局天空”，并用注册表区分真正例外 |
| `audit-page-surfaces.mjs:14-27` | 现有 12 个例外 | 迁移后 32 条路由都“没有 page token”，不能靠把 32 个页面全塞进例外 |
| `audit-day-night.mjs:101-268` | 只审 7 个页面（Home/Chat/Focus/TodayTimeline/Period/BodyData/Theater） | 必须覆盖全部天空页与全部直接压天空的样式；否则“全绿”没有意义 |
| `audit-day-night.mjs:663-680` | scrim 只支持“单个样式容器” | 需要支持页面级纱幕（先合成整页纱幕，再算所有文字） |
| `verify-release-config.mjs:370-376` | 断言 `backgroundActive={!splashVisible}` 与 `HomeScreen` 内 `<BackgroundSurface>` | 改为断言“根层唯一天空 + 页面不再引用 BackgroundSurface” |
| `MOTION_DESIGN.md:91-92` | 宣称 `backgroundActive` 已保证跨页不重建云层 | 需补充“它只保证组件不卸载，不保证可见连续；天空已上移到根层” |
| `NAVIGATION_REDESIGN.md:140`、`:146` | 需求与 N4-c 已登记 | 实施后回填“已完成/验收方式” |

### 3.5 动效配合

- 天空若留在 `transitionHost` 内：天空会随内容平移 74–92dp、缩放 0.94、透明度从 0.1 起步，背景“在动”，且边缘露出根底色。→ 必须把天空移到 host 外。
- 天空移到 host 外后：内容缩放会在四周露出天空。需要决定这是“层次感”还是“页面漂浮感”；可在真机上比较“保留缩放 / 只位移+淡入”两版。
- 页面内切换（period→身体数据、memory→星图、schedule→模板）不是路由转场，没有统一动效；若这些子视图仍有实色底，会表现为“瞬间换底”，比路由切换更刺眼。必须和 S5 一起处理。
- `SkyBackground` 的天气层延迟两帧挂载（`:27-38`）在“唯一实例”后不再发生；但在启动阶段仍会从无天气到有天气过渡一次。启动动画期间 `active=false` 时渐变会被移除（`:46`），需要确认 splash 覆盖是否完全遮住根层，避免启动末尾露底色。

### 3.6 其它

- **图片背景模式**：`BackgroundSurface` 在 `mode==='image'` 时用 `ImageBackground`（`BackgroundSurface.tsx:25-35`），没有透明度参数。全局天空层必须同时支持图片模式；否则用户换自定义背景后，子页又变回天空/纯色。图片模式下文字可读性只能按图片实测，静态审计无法覆盖（**未确定**，需列入人工清单）。
- **阅读器**：`ReadingReaderView` 用 `theme.page` 的纸张色（`:280-332`），这是阅读体验的一部分，不应被天空替换；建议登记为“纸面例外”。这不是“子页面”，但它是 `co-reading` 路由内的整屏视图，需要所有者确认例外范围。
- **手机限制聊天**：`PhoneLockChatPresentation` 是原生锁屏投影（`ChatScreenView.tsx:310-318`），不在 React 根天空内；其原生背景由 `PhoneRestrictionSkyBackground.kt` 绘制（`android/.../PhoneRestrictionSkyBackground.kt:44`），属于另一条渲染链，不能靠本次改动统一。需要所有者确认是否纳入“背景连续”范围。
- **剧场全屏**：`TheaterFullScreen.tsx:17` 自己挂 `SkyBackground`，打开时会新建一份；且 `:29`、`:41` 自己调用 `getCurrentSkyTheme()`。应改为使用全局天空与全局可读性，否则全屏阅读打开瞬间仍会重建。

---

## 4. 分步实施

原则：每一步都能单独回退；先建立单一事实源与护栏，再动视觉；纯色页按“卡片型 → 列表/页头型 → 夜空型”分批，避免一次性 32 页同时失控。

| 步骤 | 内容 | 主要文件 | 风险 | 验证 / 回退 |
|---|---|---|---|---|
| **S0** | 录制基线：home↔settings、home↔chat、home↔memory、home↔today-timeline、period→身体数据；白昼与夜间各一组；抽帧标注当前闪动帧 | 无代码 | 低 | 产出基线录屏与抽帧；作为后续每步的对照 |
| **S1** | 建立“天空页登记表”单一事实源（路由 → 组件 → 是否夜空 → 是否需要例外），让 `App.tsx` 与审计脚本都读它；此时**不改视觉** | 新增/修改 `src/theme/skyPages.ts`（或等价）、`App.tsx`、`audit-page-surfaces.mjs`、`audit-day-night.mjs`、`verify-release-config.mjs` | 低 | `npm run check` 保持全绿；页面像素无变化（截图对比） |
| **S2** | 把天空层上移到 `App.tsx` 根容器、`transitionHost` 之外；先只让现有 5 个天空页使用它（页面根改透明、移除各自 `BackgroundSurface`），天气统一由 App 下发；纯色页暂不迁移（天空在其不透明根下不可见，但不重建） | `App.tsx`、`HomeScreen.tsx`、`ChatScreenView.tsx`、`FocusScreen.tsx`、`PeriodScreen.tsx`、`TodayTimelineScreen.tsx`、`TheaterFullScreen.tsx`、`verify-release-config.mjs` | 中高 | **必须真机录屏**（S0 同机位）。验收：home↔chat↔focus↔period 之间天空渐变、云相位、雨雪一致；period/today 离开再进入不重建。回退：恢复各页 `BackgroundSurface` 与 `usesSkySurface` |
| **S3** | 迁移“卡片型”浅色页：settings、device-sync、tool-settings、appearance、ai-settings 六路由、prompt-diagnostics、voice-call-settings、nearby-world、camera-perception、camera-observation-history、backup、secret-package、favorites、assistant-diary、social-drafts。页面根透明 + 统一内容纱幕 + 卡片边界 token | 上述 screen 文件、`colors.ts`（新增天空卡/纱幕角色）、`AppHeader.tsx`（按天空 tone）、`audit-page-surfaces.mjs`、`audit-day-night.mjs` | 中 | 每页白昼/夜间截图各一张；`audit:day-night` 通过；录屏确认进入这些页不闪 |
| **S4** | 迁移“列表/页头型”页：memory、memory-maintenance、memory-*、letter、expense、schedule、co-reading 书架（阅读器除外）。重点是页头 ink/muted、字面色标题、白卡群；`AppHeader` 改为自动 tone | `MemoryScreen.tsx`、`MemoryBrowserScreen.tsx`、`MemoryDuplicateCleanupScreen.tsx`、`LetterScreen.tsx`、`ExpenseScreen.tsx`、`ScheduleScreen.tsx`、`schedule/*.styles.ts`、`AppHeader.tsx`、审计脚本 | 高 | 白昼/夜间截图 + 真机录屏（页头与列表首屏）；`audit:day-night` 覆盖新增样式；回退按页面组回退 |
| **S5** | 处理夜空页与页内整屏子视图：today-timeline、period→身体数据、memory→星图、schedule→DayTemplate、voice-call 的深色卡；按 §2.4 选择 A 或 C；状态栏不再按路由特判 | `TodayTimelineScreen.tsx`、`BodyDataFeature.tsx`、`PeriodScreen.tsx`、`MemoryScreen.tsx`、`schedule/DayTemplateScreen.tsx`、`App.tsx`、`audit-day-night.mjs` | 高 | **必须真机录屏**，且覆盖“路由切换”和“页内切换”两种；白昼/夜间都必须 ≥4.5:1；这是最可能返工的一步 |
| **S6** | 收口转场：确认天空在 host 外；状态栏统一；决定内容缩放是否保留；移除 `usesSkySurface` 的根底色条件（根永远交给天空层）；清理旧 `homeMounted/chatMounted` 与天空的关系 | `App.tsx`、`navigation.tsx`（如需调整）、`motion.ts`（如需调整）、`verify-release-config.mjs` | 中 | **必须真机录屏**：全量路由抽 8 条代表性路径，抽帧确认没有一帧出现 `pageLight` / `skyBottomColor` 整屏；`dumpsys gfxinfo` 无回退 |
| **S7** | 清理与文档：删除页面内 `BackgroundSurface/SkyBackground` 残留；更新 `DESIGN_LANGUAGE.md`（§1.2、§2.1、§4.9、§6、§12.3、§12.11）、`MOTION_DESIGN.md:91-92`、`NAVIGATION_REDESIGN.md` N4-c；全量截图重拍 | 主题文档、规范、截图 | 低 | `npm run check`、全量截图、eval 基线；回退：文档单独回退，不影响代码 |

**必须真机验证的步骤**：S2（第一次单实例化）、S4（页头型页面）、S5（夜空与页内切换）、S6（转场收口）。闪动/重建这类问题静态审计和截图都发现不了，只能靠录屏抽帧。

---

## 5. 验收方式

### 5.1 开关连续性（核心）

1. 同一台真机、同一分辨率、同一构建哈希，白昼（约 09:00–10:00）与夜间（约 21:00–22:00）各录一组。
2. 路径至少覆盖：
   - home → settings → home；
   - home → chat → home；
   - home → memory → home；
   - home → today-timeline → home；
   - home → period → 身体数据 → 身体日记 → home；
   - home → schedule → DayTemplate → schedule；
   - home → co-reading → 阅读器 → 书架。
3. 用录屏抽帧（15fps 足够，参考 `MOTION_DESIGN.md:80` 的既有做法）检查：
   - 每帧的天空区域（页头带与页身带各取一个样）颜色连续，不出现整屏 `#F7FBFA` / `#FFF9F4` / `skyBottomColor` 单色帧；
   - 相邻帧同一采样点的色差在容差内（建议 ΔE < 2；阈值需在 S0 基线里先定，避免把云的运动误判为换色）；
   - 云/雨/雪/星的位置在跨页前后连续，没有“瞬间换一套”；
   - 白天与夜间各一组，且夜间必须能看到星星/天气不重建。
4. 如果录屏跨过整分钟，先排除 `skyNow` 的预期主题变化（`App.tsx:1709-1729`）；或在录制时临时固定主题（仅测试用，不提交）。

### 5.2 静态审计

- `npm run check` 全绿，包含 `audit:day-night`、`audit:surfaces`、`audit:headers`、`audit:subtitles`、`audit:selection`、`audit:motion`、`audit:ui-primitives`。
- 新增 `audit:sky-continuity`（建议），静态检查：
  - 根层只有一处 `BackgroundSurface`，且不在 `transitionHost` 内；
  - 除登记例外外，页面文件不再 import `BackgroundSurface/SkyBackground`；
  - 所有天空页根容器为透明，且没有 `colors.page*` 根底色；
  - 所有天空页的 `AppHeader` 必须显式传入 tone，或使用统一的天空可读性样式；
  - 登记表覆盖全部 37 条路由（37 来自 `types/navigation.ts:1-38`）。
- `audit:day-night` 扩展后必须覆盖全部迁移页面；任何“未列入清单的 sky 页面”直接失败，而不是打印“需人工”后放过。

### 5.3 视觉与性能

- 每页白昼/夜间各一张截图，文件名带时段（沿用 `DESIGN_LANGUAGE.md:331-332`）。
- `dumpsys gfxinfo`：页面静止 10 秒掉帧 < 5%，长列表滚动 10 秒与改动前对比不劣化（参考 `MOTION_DESIGN.md:170-174`）。
- 1.0 与 1.3 字号各抽查页头/按钮，避免纱幕与卡片改动造成截断（`DESIGN_LANGUAGE.md:370`）。

---

## 6. 需要所有者决定

| # | 事项 | 选项 | 影响 |
|---|---|---|---|
| 1 | **夜空页是否也改为天空 + 遮罩** | A 天空 + 深色纱幕（≥0.75，天空只剩约 25% 可见）；B 保留 `pageNight` 例外；C 昼夜自适应文字/卡片（天空完整可见，但白天不再像“夜空”） | today-timeline、period 的身体数据、以及所有沿用夜空卡的页面。选 A 最省改动但天空存在感弱；选 C 视觉最彻底但工作量最大 |
| 2 | **“保留天空”的可见范围** | 整页天空；或“顶部天空 + 向下渐隐到内容纱幕” | 决定 32 个纯色页的视觉密度、卡片透明度与性能。整页天空对列表页的可读性风险最高 |
| 3 | **是否放弃每页的 pageWarm/pageLight 身份色** | 放弃（全页统一天空 + 同一纱幕）；或保留为半透明 tint | 保留 tint 会让页面之间仍有底色差，直接违反“切换背景不得变化”。建议放弃，或只允许“纱幕色差”小到不可感知 |
| 4 | **实时天空是否在所有页面持续更新** | 保持 60s；或只在回到前台/进入根页时更新；或转场期间暂停 | 60s 更新的代价很小，但会在整分钟边界改变颜色；转场期间暂停可避免“切页时恰好换色”的误判。建议保留 60s，并在转场期间延后一次刷新 |
| 5 | **例外页面** | 阅读器（co-reading 的纸张主题）、手机限制原生聊天、图片背景模式、剧场全屏 | 这些要么是阅读体验、要么是原生渲染链、要么是用户自选背景；不登记例外就会与“所有子页面”冲突。建议：阅读器与手机限制登记例外；剧场改为共享全局天空；图片模式跟随全局 |
| 6 | **转场是否保留内容缩放 0.94** | 保留（四周露天空，像页面浮起）；或去掉缩放只保留位移/淡入 | 影响“背景静止、内容在动”的观感。建议真机对比两版后再定 |

---

## 7. 未确定事项

- `opacity: 0` 的首页宿主是否仍让 Skia 天气层持续出帧（`App.tsx:2104-2106`、`WeatherOverlay.tsx:553-577`）。需要 `gfxinfo` 实测。
- 现有纯色页在改成“天空 + 纱幕”后，是否还有个别样式无法通过静态审计（祖先背景静态不可判定），需要人工逐页复核。
- 图片背景模式下的文字可读性无法用固定天空色表计算，必须逐图实测。
- 手机限制聊天的原生天空（`PhoneRestrictionSkyBackground.kt`）与 React 根天空是否能在视觉上对齐；两者不在同一渲染链。
- `co-reading` 书架页的实际页面表面由 `ReadingLibraryView` 的共享样式决定，是否完全透明需要实现时确认（本文只确认阅读器使用 `theme.page`）。

---

## 8. 证据索引（快速核对）

- 天空挂载与根底：`App.tsx:588-590`、`:1803-1811`、`:1813-1829`、`:1830-1834`、`:1893-1905`、`:1906-1915`、`:1931-1937`、`:2088-2091`、`:2101-2106`
- 天空组件：`SkyBackground.tsx:24-38`、`:46-54`；`BackgroundSurface.tsx:17-41`；`WeatherOverlay.tsx:220-221`、`:365-371`、`:553-577`、`:973`、`:2679-2688`
- 转场：`navigation.tsx:42-91`；`motion.ts:25-34`
- 可读性：`homeReadability.ts:35-58`、`:70-88`、`:90-101`；`contrast.ts`；`colors.ts:9-19`、`:43-45`、`:68-70`
- 头部：`AppHeader.tsx:35`、`:57-77`、`:124-137`
- 审计：`audit-page-surfaces.mjs:14-27`、`:50-60`；`audit-day-night.mjs:44-73`、`:101-268`、`:663-680`；`verify-release-config.mjs:370-376`
- 规范：`DESIGN_LANGUAGE.md:16`、`:25-36`、`:220-224`、`:245-249`、`:331-341`、`:343-346`、`:424`；`MOTION_DESIGN.md:91-92`；`NAVIGATION_REDESIGN.md:140`、`:146`
