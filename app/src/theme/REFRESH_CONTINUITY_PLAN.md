# 内容刷新连续性方案（REFRESH_CONTINUITY_PLAN）

制定时间：2026-12-08。分支：`optimization/phase-1`。
问题来源：所有者反馈「内容刷新时整个界面会突然一下子切，很不舒服」。
本文是**只读分析 + 方案**，不含实施代码；不改数据、不改人设、不改模型指令、不改角色兜底台词。

所有结论以当前源码为准。凡是不能由源码判定的，写「未确定」并给出验证方法。

> **行号快照说明**：本文行号对应当前工作区（2026-12-08 16:25 前后）。
> `app/src/screens/HomeScreen.tsx` 在工作区里已有未提交改动（`git diff` 约 +80/−44，
> 涉及问候卡高度、图标映射、中文本地化），本文引用它的行号已按当前工作区复核；
> 实施前请重新核对一次行号，不要按旧行号直接定位。

---

## 0. 结论摘要

1. 「突然一下子切」不是单点 bug，而是**三类机制叠加**：
   - **整页/整块条件渲染**：加载态和内容态是两棵完全不同的树（`loading ? 占位 : 内容`），加载完成时整棵树被替换；
   - **一次性 `setState` 替换整块数据**：列表、问候卡、整天时间轴、整页设置都是「一个 state = 一整屏」；
   - **缺少一次性过渡原语**：`components/motion/` 的 8 个原语全部是**循环**或**按压**，没有任何「内容进入/离开」原语。
2. 全仓库的刷新面非常大：`subscribe*` 调用 **271 处**、`AppState` 监听 **52 处**、`setInterval` **30 处**、含「刷新 / 重新读取 / 再加载」文案的 `.tsx` 文件 **47 个**。其中**会把整页或整列表整体替换**的至少 **12 处**（见 §2.9）。
3. 最严重的 3 处（按「一眼看到整屏变化」排序）：
   1. `app/src/screens/AiSettingsScreen.tsx:1244`（配合 `:401`、`:441`）——`loadingCard` 与整页设置内容二选一，且 `App.tsx:2092` 又用 `key={screen}` 整组件重建；每次进入都是「整页消失 → 整页出现」，手机小管家每次回前台重读也会重走一遍。
   2. `app/src/screens/MemoryScreen.tsx:2753` + `app/src/memory/useMemoryScreenController.ts:287-312`、`:332-334`——后台记忆处理回调会静默触发 `refresh(false)`，列表、时间轴、体检、系统状态分 4 次 `setState` 提交，排序按 `lastActiveAt`（`memoryScreenSelectors.ts:43`）会让卡片整块换位。
   3. `app/src/components/SkyBackground.tsx:46-53`（配合 `App.tsx:627-632`、`:1786-1807`）——60 秒 tick 直接替换 `LinearGradient.colors`；在 10 分钟过渡窗内每 tick 约 1/10 的色阶阶跃，同时页头文字 tone 是二值翻转（`homeReadability.ts:35-57`）。
4. 出现频率最高的是**首页问候卡**：时钟每分钟（`HomeScreen.tsx:180-203`）、天气一次（`:312`、`:380-386`）、白云标题/状态每 15 秒轮询或模型刷新（`:400-406`、`:474-503`）、后台 AI 行每 15 秒（`useHomeBackgroundAiStatus.ts:57`）、云形态换图（`HomeScreen.tsx:249`）。六个文本/图形域各自独立跳变，看起来就是「卡片在抽搐」。
5. `key` 变化**不是**数据刷新的主因。数据层没有按版本号重建整页；`key={screen}` 只在路由切换时生效（属于导航）。`GiftCover key={resourceVersion}`（`gifts/GiftCabinetPanel.tsx:25`）与天气层 `key={layer.generation}`（`WeatherOverlay.tsx`）是刻意的缓存/换层重建。
6. 另有一个**待真机验证**的导航闪切嫌疑：`useScreenTransition` 的动画要等 `AccessibilityInfo.isReduceMotionEnabled()` resolve 后才 `setValue(0)`（`navigation.tsx:46-71`），新页面可能先以终态绘制一帧，再跳回起点。
7. 方案分三层：
   - **L1（立即可做）**：在 5 个替换点加交叉淡入/位移，复用现有 `curve`/`springSpec` 与 Reanimated `FadeIn`，不改数据流；
   - **L2（中期）**：新增 `ContentTransition` 容器，统一 `loading → ready`、`ready → refreshing → ready` 的语义；
   - **L3（架构）**：把「刷新 = 替换状态」改为「刷新 = 增量更新 + diff 动画 + 分片订阅」，并给后台刷新加「用户空闲/滚动停止」门槛。
8. 优先级：首页问候卡（P0，天天看）→ AiSettings 整页（P0，最像「整屏切换」）→ 记忆列表（P0，数据会自己动）→ 天空/页头 tone（P1）→ 其它整页 spinner（P2）。
9. 需要新增规范条目：`MOTION_DESIGN.md` 新增 §2.8「内容刷新与数据替换」与一组 `refresh` token；`DESIGN_LANGUAGE.md` 新增 §4.10「加载态与刷新态」及 §12.11 合并清单一条。本文不直接改这两份文件。

---

## 1. 「突然一下子切」的四种形态

后面的每条证据都会落到其中一种。区分形态很重要，因为修法不同。

| 形态 | 视觉表现 | 机制 | 典型位置 |
|---|---|---|---|
| **T1 全屏骨架 → 内容** | 先一屏「正在读取…」或空白，然后整页内容一次出现 | `loading ? 占位 : 整页` 条件渲染，两棵树形状不同 | AiSettings、CoReading、CameraObservationHistory、CameraPerception |
| **T2 列表整体替换 / 重排** | 列表不淡不顺，卡片直接换文字、换顺序 | 一个 `setState(items)` 替换整个数组；没有 `layout` 动画 | MemoryScreen、MemoryBrowserScreen、TodayTimeline |
| **T3 同区域原地换值** | 文字、云形态、状态标签在同一位置「啪」地换掉 | 同一个 `<Text>` / 同一个组件收到新 prop，无交叉淡入 | 首页问候卡、今日作息卡、后台 AI 行 |
| **T4 整屏颜色/主题换值** | 背景、页头字色、字体一次性换掉 | 传给原生视图的 `colors`/`color` 值直接变；或根组件被换成另一种 | 天空 60s tick、sky↔image 切背景、字体切换 |
| **T5 整块重建** | 页面白一下再出现，滚动位置/输入状态丢失 | `key` 变化或条件渲染卸载 | MemoryBrowser `key={screen}`、AiSettings `key={screen}`、离开再进入的页面 |

---

## 2. 刷新链路盘点

### 2.1 规模

| 指标 | 数量 | 说明 |
|---|---|---|
| `subscribe*` 调用点 | 271 | 含 data/runtime 层定义与调用；`screens/` 及主要 UI 目录内 151 处 |
| `AppState.addEventListener('change')` | 52 | 回前台即刷新是最常见的隐式触发 |
| `setInterval` | 30 | 含首页 15s 后台状态、60s 天空、60s 首页日程 |
| 含「刷新 / 重新读取 / 再加载」文案的 `.tsx` | 47 个文件 | 不是所有都会整页替换，但说明刷新是全局行为 |

> 统计口径：`app/src/**/*.ts,*.tsx` 正则计数。定义处（`function subscribeX`）也计入 `subscribe*`，所以「调用点」是上界。

### 2.2 首页（最频繁）

| # | 触发点 | 证据 | 替换什么 | 形态 |
|---|---|---|---|---|
| H1 | 时钟到分钟 | `HomeScreen.tsx:180-203`（`setNow`） | 时间/日期/天气整行 | T3 |
| H2 | 天气读取完成 | `HomeScreen.tsx:312`（`useWeather`）、`:380-386` | `天气读取中` → 真实天气行 | T3 |
| H3 | 白云状态推送 | `HomeScreen.tsx:429-433`（`subscribeAssistantStateChanged` / `subscribeNearStatusUpdating`） | 整个问候模型 | T3 |
| H4 | 模型刷新人生状态 | `HomeScreen.tsx:441-472`（`refreshAssistantLifeState`） | `title` / `activity` / `cloudForm` / `moodId` | T3 |
| H5 | 状态过期/轮换定时器 | `HomeScreen.tsx:474-503`（`expireText`） | `activity` 文本 | T3 |
| H6 | 后台 AI 行 | `useHomeBackgroundAiStatus.ts:31`、`:57-59`；`HomeBackgroundAiStatus.tsx:8-11` | 「正在读取后台状态」→ 运行状态文本 | T3 |
| H7 | 首页「现在该做」卡 | `components/HomeNowScheduleCard.tsx:28-47`（每分钟 + 日程变更事件） | 两条日程标题 | T3 |
| H8 | 今日作息卡 | `screens/TodaySleepScheduleCard.tsx:36-44` | 整张卡（计划时间、实际入睡、下次起床） | T2/T3 |

**共同点**：H3/H4/H5 分别写 `setAssistantStatus`（`HomeScreen.tsx:400-406`、`:477`），每次都是一个全新对象；`cloudForm` 一变，`getVectorAssistantPortrait`（`:249`）立刻返回另一张 SVG，没有过渡。只有 `mood` 有 0.9→1 的弹一下（`:252-265`），`cloudForm` 没有。

### 2.3 记忆页（数据会自己动）

| # | 触发点 | 证据 | 替换什么 | 形态 |
|---|---|---|---|---|
| M1 | 首次加载 | `useMemoryScreenController.ts:336-338` → `refresh()` | `setMemories`（`:287`）、`setLoaded(true)`（`:288`） | T1/T2 |
| M2 | 后台记忆处理完成 | `useMemoryScreenController.ts:332-334`（`subscribeMemoryProcessingUpdates` → `refresh(false)`） | 同上 + 时间轴/体检/系统状态 | T2 |
| M3 | 记忆浏览变化 | `MemoryScreen.tsx:702-703` | 维护中心 | T2 |
| M4 | 记忆浏览器变化 | `screens/MemoryBrowserScreen.tsx:144-150` → `readPage()` | `setPage(next)` 整列表（`:112`） | T2 |
| M5 | 记忆近况/主题刷新 | `MemoryScreen.tsx:451-504` | 近况列表、主题列表 | T2 |
| M6 | 时间轴 | `MemoryScreen.tsx:2789`（`!loaded` 早退） | 整段时间轴 | T1 |

**关键**：`refresh()` 里 `setMemories` / `setThreads` / `setHealthSummary` / `setSystemHealth` 是四次独立提交（`:287`、`:308`、`:310`、`:312`），中间帧会出现「列表已换、体检还是旧的」；`mode === 'active'` 时按 `lastActiveAt` 排序（`memoryScreenSelectors.ts:43`），一次刷新就会把刚用过的卡片顶到最前，整块换位。

### 2.4 聊天（相对健康，但有会话切换硬切）

| # | 触发点 | 证据 | 结果 | 形态 |
|---|---|---|---|---|
| C1 | App 触发聊天刷新 | `App.tsx:1668-1690` → `chatRefreshVersion` | 传 `externalMessageVersion` 给 `ChatScreen` | — |
| C2 | 外部写入/同步事件 | `useChatSessionsController.ts:645-690` | `applyExternalChatMessages` 合并（`:613-617`） | 增量，较好 |
| C3 | 会话切换需要分页读取 | `useChatSessionsController.ts:299`（`updateSessionMessagesLoadingId`） | `ChatScreenView.tsx:256-268`：`listData` 直接被置空 + `ActivityIndicator` | T1 |
| C4 | 外部刷新完成 | `useChatSessionsController.ts:614-616`、`syncExternalChatMessagesFromStorage`（`:537-570`） | 整数组 `commitMessages`（`:167`），但 `keyExtractor` 按月 id（`ChatMessageList.tsx:130`）+ `memo` 行（`:59-65`） | T2 较弱 |

聊天列表已经是全仓库做得最好的一处：`keyExtractor={(message) => message.id}`、`ChatMessageRow` 用 `memo`、`animateEntrance` 只给 2 秒窗口内的新消息（`ChatScreen.tsx:2190`）。**不建议大改**，只在 L3 统一列表策略时对齐。

### 2.5 设置页（整页替换最典型）

| # | 触发点 | 证据 | 结果 | 形态 |
|---|---|---|---|---|
| S1 | 进入/切 section | `App.tsx:2090-2094`（`key={screen}`）→ `AiSettingsScreen.tsx:398-464` | 组件重建 + `setSectionReady(false)`（`:401`） | T1 + T5 |
| S2 | 读取完成 | `AiSettingsScreen.tsx:441`（`setSectionReady(true)`） | `:1244` 的门从 `loadingCard` 切成整页 `ScrollView` | T1 |
| S3 | 手机权限页回前台 | `AiSettingsScreen.tsx:446-457` | 重新 `readSection()`；`phone-manager` 没有静默模式，仍会 `setSectionReady(false)` | T1 |
| S4 | 只读子面板 | `useSettingsRead.ts:9-58`（`state.loaded/loading`） | 面板内「正在读取…」→ 内容；已保留上次值，是较好的模式 | T3 |
| S5 | 设置列表元信息 | `SettingsScreen.tsx:100-145` | 「待刷新 / 未开启」→ 真实状态 | T3 |
| S6 | 字体切换 | `fonts/FontPreferences.tsx:68-79` | 全局字族变化，所有文字重排 | T4 |

### 2.6 身体数据

| # | 触发点 | 证据 | 结果 | 形态 |
|---|---|---|---|---|
| B1 | 同步/回前台 | `bodySignal/useBodyDataSync.ts:62-67` | 活动、睡眠、电量等分片快照 | T2/T3 |
| B2 | 睡眠心率 | `bodySignal/useSleepHeartRateSnapshot.ts:39-50` | 心率块整体替换 | T3 |
| B3 | 活动/睡眠视图 | `BodySignalActivityView.tsx:38`、`BodySignalSleepView.tsx:59` | 区内 `loading ? 转圈 : 列表` | T1（局部） |

身体页目前多是**区内**替换，不是整页，优先级低于设置与记忆。

### 2.7 天空 / 主题 / 字体

| # | 触发点 | 证据 | 结果 | 形态 |
|---|---|---|---|---|
| K1 | 60 秒天空 tick | `App.tsx:1786-1807`、`:627-632` | 新 `sky` 对象 → `SkyBackground.tsx:46-53` 的 `colors` 换值 | T4 |
| K2 | 回前台 | `App.tsx:1797-1800` | 同 K1 | T4 |
| K3 | 页头文字 tone | `homeReadability.ts:35-57`、`App.tsx:604-619` | tone 是二值（dark/light），黄昏/夜界线一次翻转 | T4 |
| K4 | sky ↔ image 切背景 | `components/BackgroundSurface.tsx:25-41` | 返回 `ImageBackground` 或 `SkyBackground`，整根组件替换 | T5 |
| K5 | 固定时段/图片 | `backgrounds/BackgroundPreferences.tsx:100-113` | 立即 `setSettings` | T4 |
| K6 | 天气种类 | `components/WeatherOverlay.tsx:579-610` | 粒子层有 `exitingAt` 交叉淡出（`getLayerOpacity`，`:2634-2637`） | 已处理，**可借鉴** |
| K7 | 字体 | `fonts/FontPreferences.tsx:68-79` | 全树文字换字族 | T4 |

**重要修正**：天空色**不是**完全硬切。`getCurrentSkyTheme` 在窗口末尾的 10 分钟过渡期内会对相邻主题做逐通道混色（`utils/sky.ts:39-58`、`75-101`，`transitionMinutes = 10`，见 `assets/appearance/home-and-chat.json:3`），60 秒刷新一次约等于整体变化的 1/10。真正会「一下切」的是：
- 过渡窗内的**色阶阶跃**（10 次台阶，每次仍可感知，尤其 dawn/midnight）；
- tone 二值翻转（K3）；
- 背景模式切换（K4）。

### 2.8 导航与挂载策略

| 事实 | 证据 | 影响 |
|---|---|---|
| 只有 home/chat/focus/schedule 常驻；其余页面 `screen === 'x' ? <Screen/> : null`，离开即卸载 | `App.tsx:1906-1922`、`:1948-1962`、`:2031-2035`、`:2090-2094` | 每次进入记忆/设置/往来都要重新加载，必然先空后满 |
| 聊天/专注/日程隐藏时 `display: none` | `App.tsx:2241-2243` | 隐藏期间数据继续刷新，回来直接看到新内容，无过渡 |
| 首页隐藏时 `opacity: 0`，不卸载 | `App.tsx:2227-2232` | 首页订阅在 `active=false` 时退订（`HomeScreen.tsx:419`、`:442`、`:475`），状态冻结 |
| 记忆浏览器按 `key={screen}` 重建 | `App.tsx:1958-1962` | 切「已保存 / 待确认」= 整组件重建 + 全列表重读 |
| AI 设置按 `key={screen}` 重建 | `App.tsx:2090-2094` | 切 section = 整组件重建 + 整页 loading |
| 转场在异步 reduce-motion 检查之后才起播 | `navigation.tsx:46-71` | 可能先画一帧终态，再跳回起点（见 §3.6） |

### 2.9 整页 / 整块替换清单（至少 12 处）

| # | 文件:行 | 门 / 替换 | 形态 |
|---|---|---|---|
| 1 | `screens/AiSettingsScreen.tsx:1244` | `!sectionReady \|\| !loaded ? loadingCard : 整页` | T1 |
| 2 | `screens/MemoryScreen.tsx:2744`、`:2789` | `!loaded` 占位 → 列表/时间轴 | T1 |
| 3 | `screens/MemoryBrowserScreen.tsx:310-311` | `loading` 元信息 + `setPage(next)` 整列表 | T2 |
| 4 | `screens/CameraObservationHistoryScreen.tsx:314` | `loading ? 转圈 : <FlatList>` | T1 |
| 5 | `screens/CameraPerceptionSettingsScreen.tsx:1098-1108` | `if (!settings) return 整屏 loading` | T1 |
| 6 | `screens/DeviceSyncSettingsScreen.tsx:1203-1207` | `loading ? loadingCard : 内容` | T1 |
| 7 | `screens/LetterScreen.tsx:624-633` | `loading ? 整页转圈 : 往来正文` | T1 |
| 8 | `screens/CoReadingScreen.tsx:137-143` | `if (readingLibrary.loading) return 整屏转圈` | T1 |
| 9 | `screens/VoiceCallSettingsScreen.tsx:408-410` | `loading ? 一行字 : 全部设置` | T1 |
| 10 | `screens/schedule/DayTemplateScreen.tsx:143` | `loading ? 提示 : 作息内容` | T1 |
| 11 | `screens/TodayTimelineScreen.tsx:275` | 切日 `setDay(null)` + `setPhoneLogs([])` | T1/T2 |
| 12 | `chat/ChatScreenView.tsx:256-268` | `sessionMessagesLoading` 时 `listData = EMPTY` | T1 |
| 13 | `screens/schedule/WeekReviewScreen.tsx:25` | `loading ? 一句提示 : 回顾` | T1 |
| 14 | `screens/TodaySleepScheduleCard.tsx:36-44` | 整卡 `setSnapshot` | T2/T3 |

---

## 3. 根因判断

### 3.1 一次性 `setState` 替换「一整屏」

仓库的数据模型普遍是「一个 controller = 一整页状态」。典型：

- `useMemoryScreenController.ts:287-288` 的 `setMemories(records)` + `setLoaded(true)`；同一次刷新在 `:308`、`:310`、`:312` 再提交三次。
- `MemoryBrowserScreen.tsx:112` 的 `setPage(next)`（非 append 分支直接换整个对象）。
- `TodayTimelineScreen.tsx:207` 的 `setDay(nextDay)`、`:211` 的 `setDateKeys(...)`、`:201` 的 `showLogs(...)`。
- `TodaySleepScheduleCard.tsx:41` 的 `setSnapshot(value)`。
- `HomeScreen.tsx:400-406` 的 `setAssistantStatus`（整个问候模型一次换掉）。

React 会把一次同步 batch 内的多个 `setState` 合成一次渲染，但**跨多个 batch**的提交（尤其是多个 `await` 之后分开 set）会各自成帧。R2 的 4 次 set 就是 4 个提交窗口。

### 3.2 条件渲染把「加载态」和「内容态」做成两棵树

`loading ? A : B` 在 `loading` 翻转时**卸载 A、挂载 B**。这既是 T1 的直接原因，也会：
- 丢掉 A 上的任何过渡（没有 exit 动画，因为组件已经没了）；
- 让 B 的子树（长 `ScrollView`、大量卡片）在同一帧全部创建，主线程抖动会把「整块出现」放大成「卡一下再出现」；
- 和路由转场叠加：转场还在滑入时，页面内容恰好从占位切成内容，视觉上就是「滑到一半突然变脸」。

### 3.3 缺少一次性过渡原语（关键）

`app/src/components/motion/` 的 8 个原语全部是**循环**或**按压**（详见 §4）。全仓库唯一的一次性进入动画是聊天专用的 `ChatEntrance.tsx`（`ChatAvatarEntrance` / `ChatBubbleEntrance`）和 `DrawOn`。而 `FadeIn`/`FadeOut` 只在两个文件里出现：

- `chat/ChatComposer.tsx:158`、`:303`
- `chat/ChatPokeAvatar.tsx:75`

也就是说：**能力已经具备（Reanimated 3.19.1 + Layout Animations），只是没有沉淀成「刷新过渡」的标准件**，所以每个页面各自用条件渲染解决 loading，天然没有过渡。

### 3.4 `key` 变化：不是主因，但有两处放大

- 数据刷新层：没有发现「key 绑定 version/revision 导致整页重建」。`GiftCover key={resourceVersion}`（`gifts/GiftCabinetPanel.tsx:25`）是图片缓存刷新；天气 `key={layer.generation}`（`WeatherOverlay.tsx:857-911` 一带）是换层动画，都是刻意的。
- 导航层：`MemoryBrowserScreen key={screen}`（`App.tsx:1960`）与 `AiSettingsScreen key={screen}`（`App.tsx:2092`）会在同一路由的不同 section 间重建组件。它不是「数据刷新」，但会让用户觉得「切一下整页白一下」。L3 建议改成显式 `section` 重置，而不是靠 key 重建。

### 3.5 数据流设计

1. **「刷新」没有用户可见的语义**：后台订阅（`subscribeMemoryProcessingUpdates`）在用户正在阅读时直接改内容，没有任何「有新内容」的提示，用户只会感到「页面自己动了」。
2. **多数据源**：`App.tsx:576` 与 `HomeScreen.tsx:312` 各自 `useWeather`，两份天气各自 fetch、各自更新；`useHomeBackgroundAiStatus.ts:57-59` 又独立 15 秒轮询。同一张首页卡片上，不同字段在不同时间点变化。
3. **刷新粒度 = 整页**：`loaded` 是布尔，不区分「首屏」与「再次刷新」。于是首屏需要骨架，刷新却也被迫走同一条路径。
4. **没有「上一次内容」**：所有 controller 都只有「当前值」，没有 `previous`/`changedIds`，所以既做不了 diff 动画，也做不了「保留旧内容直到新内容到达」。

### 3.6 路由转场的异步起播（待真机确认）

`navigation.tsx:46-71`：

```ts
progress = useRef(new Animated.Value(1)).current;
useEffect(() => {
  ...
  void AccessibilityInfo.isReduceMotionEnabled().then((reduceMotion) => {
    ...
    progress.setValue(0);
    animation = Animated.timing(progress, { ... });
    animation.start();
  });
}, [screen, direction, progress]);
```

`useEffect` 在提交后运行，`isReduceMotionEnabled()` 是异步的原生调用。若它在首帧之后才 resolve，用户会先看到**新页面完整终态**，然后跳回 `opacity 0.1 / translateX 92dp` 再动画进来。这与「突然一下子切」的描述高度吻合，但需要在真机上量一帧才能确认（见 §7.4）。

同类问题：`useScreenTransition` 的 `first` 跳过只在首次挂载生效，之后每次 `screen` 变化都走异步分支。

---

## 4. 现有可复用原语评估

### 4.1 `components/motion/` 八个原语

| 原语 | 实际行为 | 能否直接用于「刷新过渡」 |
|---|---|---|
| `SoftFloat` | 循环上下漂移（±4dp / 4200ms） | ❌ 循环，不是一次性 |
| `Breathing` | 循环缩放缓呼吸（1→1.025） | ❌ 循环 |
| `Wobble` | 循环微旋转（±1.6°） | ❌ 循环 |
| `Squash` | 按压反馈（`springSpec.snap`） | ⚠️ 只可用于「刷新按钮」的按压反馈 |
| `SparkleField` | 循环星点闪烁 | ❌ 循环 |
| `IdleEmptyScene` | 空态组合（呼吸 + 星点，共用一个时钟） | ⚠️ 只适合空态，不适合 data→data |
| `IdleMotif` | 从共享时钟派生单个元素 | ❌ 循环 |
| `DrawOn` | 一次性描线（900–1400ms） | ⚠️ 可用于「更新行」的下划线/描边提示，不能做内容交叉淡入 |
| `useIdleClock` | 一个循环 0→1 时钟 | ❌ 循环；但可用于「过渡期间暂停环境动画」 |

结论：**没有任何一个原语可以直接套在「加载完成 → 内容出现」上**。这也解释了为什么现状只能硬切。

### 4.2 可直接借鉴的一次性实现

| 组件 | 证据 | 可复用的部分 |
|---|---|---|
| `ChatBubbleEntrance` | `chat/ChatEntrance.tsx:64-99` | 一次性「预备 → 弹簧 → 延迟淡入」的结构；把它参数化成通用的 `ContentEnter`，把 `role` 方向改成 `axis: 'x' \| 'y' \| 'none'` |
| `ChatAvatarEntrance` | `chat/ChatEntrance.tsx:27-61` | 体积守恒挤压 + 回弹；适合**云形态/头像换图**（首页 H4） |
| `Animated.View entering={FadeIn}` | `chat/ChatComposer.tsx:158`、`:303`；`chat/ChatPokeAvatar.tsx:75` | 最小可用的「淡入 + 可配 exit」；已有先例，风险最低 |
| `WEATHER_ANIMATION_STYLE_DEFINITION.transitionDurationMs` + `getLayerOpacity` | `WeatherOverlay.tsx:579-610`、`:2634-2637` | 「旧层保留 + 按时间算透明度」的交叉淡出思路，可直接搬给天空渐变与内容容器 |
| `useSettingsRead` | `screens/useSettingsRead.ts:9-58` | 「保留上一次已读值 + 只显示 loading 提示，不清空内容」的正确语义，可推广到所有 controller |

### 4.3 结论

L1 不必新建复杂抽象：用 Reanimated 的 `FadeIn`/`FadeOut` + 局部 `useSharedValue` 就能消掉大部分硬切。L2 再把它们收成 `ContentTransition`。

---

## 5. 改造方案

### L1 立即可做（不改数据流，1–2 天）

原则：**只改渲染层的「换的那一刻」**，不动 controller、不动存储、不动订阅。

#### L1-1 首页问候卡（P0，最高频）

文件：`app/src/screens/HomeScreen.tsx`

| 改动 | 位置 | 做法 |
|---|---|---|
| 标题/状态交叉淡入 | `:645-659`（`aiCopy`） | 把 `title`/`activity` 包进 `Animated.View`，`key` 用文本；`entering={FadeIn.duration(refresh.crossfade)}` + `exiting={FadeOut.duration(refresh.exit)}`；容器保持固定 `numberOfLines` 与高度 |
| 云形态换图 | `:249`、`:267-292`（`BaiyunPortrait`） | 在 `BaiyunPortrait` 内部加 `useSharedValue(1)`；`cloudForm`/`mood` 变化时 `0.35 → 1`（`withTiming`，`curve.soft`）。旧图不保留也能明显软化，因为同尺寸同位置 |
| 天气行 | `:222-231`、`:380-386` | 只在「天气读取中 → 真实值」这一跳做 220ms 淡入；分钟切换不动画 |
| 后台 AI 行 | `components/HomeBackgroundAiStatus.tsx:20-30` | 首次 `snapshot` 到达时淡入；后续 15s 轮询若文本未变不重渲染（`memo` + 浅比较字符串） |

风险：
- 文本 `key` 重挂会丢一帧 `adjustsFontSizeToFit` 的测量；因为卡片高度被 `minHeight/maxHeight` 锁死（`:602-607`），只影响一行内的字宽，可接受。
- `FadeIn` 默认从 0 开始，会有短暂空白；若想保留「已经存在、只是换了一行」的感觉，用本地 `useSharedValue(0.3)` + `withTiming(1, curve.soft)` 代替，既保留「出现」感又不闪。

验收：连续录 3 分钟，覆盖一次天气到达、一次白云状态推送、一次 60s tick；抽帧后标题/状态区不得出现「相邻两帧文字完全不同且无中间帧」。

#### L1-2 AI 设置整页（P0）

文件：`app/src/screens/AiSettingsScreen.tsx`

现状：`:1244` 是三目；`:401` 每次进入 section 都 `setSectionReady(false)`。

L1 做法（不动读取逻辑）：
1. **最小改法**：保留三目，只给「内容分支」加 `Animated.View entering={FadeIn.duration(refresh.crossfade)}`。这能去掉「整页瞬间出现」，但旧占位仍会直接消失（`exiting` 在换树时不生效），只是半成品。
2. **推荐改法**：「占位退场 + 内容入场」重叠：本地状态 `placeholderLingering`，在 `sectionReady` 变 true 后继续渲染 120ms 的占位层（`pointerEvents="none"`，绝对定位），内容在其下淡入。这样既不提前渲染未就绪的数据，也不会出现空白帧。

风险：`exiting` 需要父级保持挂载；若条件渲染直接换树，`exiting` 不会生效。因此**必须**用「两个兄弟节点 + 各自 opacity」而不是三目，或把占位层提升到条件之外。

验收：从设置列表进入「AI 诊断」再回退，再进入「手机小管家」，抽帧确认没有「整页白/整页转圈」的单帧。

#### L1-3 记忆列表（P0）

文件：`app/src/screens/MemoryScreen.tsx`、`app/src/screens/MemoryBrowserScreen.tsx`

| 改动 | 位置 | 做法 |
|---|---|---|
| 卡片换位动画 | `MemoryScreen.tsx:2753-2762` | 每个 `MemoryCard` 外包一层 `Animated.View layout={LinearTransition.springify()}`（Reanimated 3.19 可用）；新 id 才 `entering={FadeIn}` |
| 首次加载 | `:2744` | 保留占位，列表到达后淡入；`!loaded` 时不清空已有列表（当前逻辑已如此，需保持） |
| 浏览器列表 | `MemoryBrowserScreen.tsx:310-311` | 同上；`setPage(next)` 后对新增 id 淡入，对消失 id 先 `FadeOut` 再提交（或接受 120ms 内的布局动画） |

风险：
- `ScrollView` + `layout` 动画可能在刷新时改变 `contentOffset`；需在真机验证「列表顶部不跳」。
- 卡片数量大时，`LinearTransition` 每帧计算位置，可能掉帧。先只对**前 20 张可见卡**加 `layout`，其余不加。

验收：在记忆页停留 30 秒触发一次后台处理，录屏确认卡片是「滑到新位置」而不是「瞬间换序」。

#### L1-4 天空渐变交叉淡入（P1）

文件：`app/src/components/SkyBackground.tsx`

做法：
1. 维护 `previousTheme` 与 `currentTheme` 两层 `LinearGradient`，绝对定位叠放；
2. `theme.key` 或 `colors` 变化时，新层 opacity `0 → 1`，时长 `refresh.sky`（建议 640ms），结束后丢弃旧层；
3. `useReducedMotion()` 为 true 时直接换，不做双层。

风险：
- 两层渐变在过渡期多一次全屏合成；`LinearGradient` 是原生视图，成本可接受，但低端机需测 `gfxinfo`。
- `SkyScrim` 用的是固定色（`SkyScrim.tsx:62-84`），不随天空变，所以不需要同步；但 `headerText` tone（§L1-5）会独立跳。

验收：在黄昏过渡窗内录 3 分钟，逐帧比较屏幕顶部 1/3 的平均色，相邻帧 ΔRGB 不得超过 6（0–255），且至少 12 帧处于两层混合状态。

#### L1-5 页头 tone 翻转（P1）

文件：`app/src/components/AppHeader.tsx`、`app/src/theme/homeReadability.ts`

`tone` 是二值的（`homeReadability.ts:44`），黄昏/夜界线会一次翻转标题色。L1 只在 `AppHeader` 上把 `color` 用 Reanimated `withTiming` 过渡 220ms（`useAnimatedStyle` 里返回 `color`）。

风险：过渡的 220ms 内，对比度可能短暂低于 4.5:1（`DESIGN_LANGUAGE.md:20` 要求「可读优先」）。**需要所有者确认**；若不允许，则改为「在天空交叉淡入的中点翻转」，让视觉上不那么突兀但仍瞬时。

#### L1-6 路由转场起播（P1，先验证再改）

文件：`app/src/navigation/navigation.tsx`

做法（二选一，需先按 §7.4 确认真的是问题）：
- 在 App 启动时读一次 `AccessibilityInfo.isReduceMotionEnabled()`，把结果缓存到模块变量/Context；`useScreenTransition` 读同步值，`useLayoutEffect` 里先 `progress.setValue(0)` 再起播；
- 或保持异步，但把 `progress` 的初值改成 0 并在 `useLayoutEffect` 里按 reduce-motion 直接落 1，避免「先终态再回跳」。

风险：`useLayoutEffect` 在 RN 新架构下与原生提交顺序有关；必须真机验证。

#### L1 改动文件汇总

| 文件 | 改动量 | 风险 |
|---|---|---|
| `screens/HomeScreen.tsx` | 中（4 处） | 低：固定高度容器保护布局 |
| `screens/AiSettingsScreen.tsx` | 小（1 处） | 中：`exiting` 需要兄弟节点结构 |
| `screens/MemoryScreen.tsx` | 小–中 | 中：`ScrollView` 布局动画 |
| `screens/MemoryBrowserScreen.tsx` | 小 | 中：同上 |
| `components/SkyBackground.tsx` | 中 | 中：双层合成性能 |
| `components/AppHeader.tsx` | 小 | **需确认**对比度 |
| `navigation/navigation.tsx` | 小 | 中：需真机验证 |

---

### L2 中期：`ContentTransition` 内容过渡容器

目标：把「加载态 / 刷新态 / 内容态」的语义收进一个组件，页面不再自己写三目。

#### API 草案

```tsx
type Phase = 'loading' | 'refreshing' | 'ready' | 'error';

<ContentTransition
  phase={phase}
  previous={lastGoodData}        // 可选：刷新期间继续显示
  placeholder={<MemorySkeleton />} // 静态骨架，不注册循环
  refreshHint="正在同步"
  minHeight={240}
  variant="crossfade"            // 'crossfade' | 'lift' | 'none'
>
  {content}
</ContentTransition>
```

#### 行为

| 场景 | 行为 |
|---|---|
| `loading` 且无旧内容 | 显示 `placeholder`，不淡入淡出 |
| `loading → ready` | 占位淡出（`refresh.exit` 140ms）+ 内容淡入（`refresh.crossfade` 260ms）+ `translateY 8→0`；两层同时挂载 |
| `ready → refreshing` | **内容不动**；右上角/页头出现 `refreshHint` 小胶囊，160ms 淡入；不显示骨架 |
| `refreshing → ready` | 只对 `changedIds` 做高亮（1.2s 的 0.92 透明度呼吸，**非循环**，用 `withSequence` 一次） |
| `error` 且有旧内容 | 内容保留，顶部一条 inline notice；不清空 |
| reduced motion | 所有 phase 直接落终态，不挂载过渡层 |

#### 实现要点

- 用 Reanimated `useSharedValue(progress)` 驱动两层 `opacity` 与 `translateY`，**不逐帧 `setState`**（`MOTION_DESIGN.md:162`）。
- outgoing 层设 `pointerEvents="none"`，避免过渡期误触。
- 用 `onLayout` 记录上一次内容高度作为 `minHeight`，避免「骨架比内容矮 → 页面跳一下」。
- 过渡层不注册 `withRepeat`，因此**不增加 `audit:motion` 的循环驱动数**（`scripts/audit-motion.mjs:204-228`）。

#### 接入顺序（按收益）

1. `AiSettingsScreen.tsx:1244`（整页）
2. `MemoryScreen.tsx:2744/2753`、`MemoryBrowserScreen.tsx:310`
3. `CoReadingScreen.tsx:137`、`CameraObservationHistoryScreen.tsx:314`
4. `CameraPerceptionSettingsScreen.tsx:1098`、`VoiceCallSettingsScreen.tsx:408`、`DeviceSyncSettingsScreen.tsx:1203`
5. `LetterScreen.tsx:624`、`DayTemplateScreen.tsx:143`、`WeekReviewScreen.tsx:25`
6. `ChatScreenView.tsx:256-268`（只把「会话切换 loading」换成保留上一会话的骨架，聊天消息本体不动）

#### 新增 token（`app/src/theme/motion.ts`）

```ts
export const refresh = {
  crossfade: 260,   // 内容淡入
  exit: 140,        // 旧层淡出
  lift: 8,          // 内容上移
  hint: 160,        // 「正在同步」胶囊
  sky: 640,         // 天空渐变交叉
  tone: 220,        // 页头字色（若批准）
  stagger: 40,      // 列表新增条目的错峰
  settle: 1200,     // 更新条目的高亮时长
} as const;
```

风险：
- 统一容器后，`phase` 由各页面维护，可能与现有 `loading` 布尔重复；接入时先保留原布尔，只把渲染换成容器，避免同时改数据流。
- `minHeight` 推断在长页面上可能造成二次布局；建议只对首屏可见区域启用，列表内部仍用 L1 的 `layout`。

验收：
- 每个接入点录屏，`loading → ready` 必须有 ≥3 个中间帧（30fps ≈ 100ms）两层同时存在；
- `ready → refreshing → ready` 期间页面**布局不位移**（同一元素的屏幕坐标变化 ≤1dp）；
- `npm run check` 通过，`audit:motion` 驱动数不增加。

---

### L3 架构：从「替换状态」到「渐进式更新」

目标：刷新只改「真正变了的切片」，并且永远不丢用户正在看的内容。

#### L3-1 分片订阅（`useSyncExternalStore`）

把每个域从「一个 controller 一个 state」改为「一个 store + 选择器」：

```
memoryStore:     { items, threads, health, version, changedIds }
assistantStore:  { snapshot, version }     // 首页 + 后台 AI 行 + 聊天共用
weatherStore:    { state, fetchedAt }      // 全 App 唯一一份
```

- 首页与 `useHomeBackgroundAiStatus` 不再各自轮询；统一由一个 store 推送。
- `App.tsx:576` 与 `HomeScreen.tsx:312` 的重复 `useWeather` 合并为一个 Context。
- 选择器保证「只有列表变了才重渲染列表」。

#### L3-2 diff 列表 + `layout` 动画

`useStableList(prev, next)` 返回：

```ts
{ items, addedIds, removedIds, movedIds, updatedIds }
```

- `addedIds` → `FadeIn` + `stagger.step` 错峰；
- `removedIds` → 先 `FadeOut` 再提交（`MOTION_DESIGN.md:114-118` 已定的做法）；
- `movedIds` → `layout={LinearTransition}`；
- `updatedIds` → 1.2s 一次性高亮，**不重挂**（保持滚动位置与输入焦点）。

#### L3-3 乐观更新

用户动作（钉住、归档、已读、删除）先本地提交，再与存储对账；失败回滚时用同一条 `updatedIds` 高亮提示。这样「操作后整页重读」的路径就没有了。

#### L3-4 刷新调度

- 后台刷新在用户**滚动/输入/读屏**时降级为「有新内容」提示（胶囊），停止操作 2 秒后再应用；或按 `InteractionManager.runAfterInteractions` 延后。
- 回前台刷新合并到一次 batch，避免 4 次 `setState` 各自成帧（`useMemoryScreenController.ts:287-312` 是典型）。
- 记忆页的订阅回调（`:332-334`）改为「请求刷新 → 在下一个 idle 应用」。

#### L3-5 去掉 `key={screen}` 式重建

`MemoryBrowserScreen` / `AiSettingsScreen` 改为显式 `section` 变化时重置局部状态（`useEffect` + `reset()`），保留页头、天空、滚动容器，内容区用 L2 容器过渡。

#### L3 风险

- 改动面最大，会触碰所有 `canCommit*` 数据纪元守卫（`backupRestoreCoordinator`）与同步写回；必须分批、逐页迁移。
- `useSyncExternalStore` 要求 store 快照稳定（不能每次 `getSnapshot` 返回新对象），否则会无限重渲染。
- 列表 `layout` 动画与 `removeClippedSubviews`（`ChatMessageList.tsx:139`）在 Android 上可能冲突，需要真机验证。

#### L3 验收

- 同一份数据刷新，列表元素**不重建**（用 `useEffect` 计数或 React DevTools 提交次数证明）；
- 刷新期间滚动位置偏差 ≤2dp，输入框焦点不丢；
- 后台刷新不再导致页面在用户阅读时「自己动」：录屏中刷新只出现「有新内容」提示，直到用户停下才更新；
- `npm run check`、`npm run test:public` 全绿。

---

## 6. 优先级

| 优先级 | 位置 | 理由 |
|---|---|---|
| **P0** | 首页问候卡（`HomeScreen.tsx:400-406`、`:249`、`:380-386`、`HomeBackgroundAiStatus.tsx:20-30`） | 用户每天、每分钟都会看到；六个字段独立跳变 |
| **P0** | AI 设置整页（`AiSettingsScreen.tsx:401/441/1244`） | 最像「整个界面突然切」；进入即触发 |
| **P0** | 记忆列表（`MemoryScreen.tsx:2753` + controller `:287-312`、`:332-334`） | 数据会在用户阅读时自己变，且会换序 |
| **P1** | 天空渐变（`SkyBackground.tsx:46-53`）与页头 tone（`homeReadability.ts:44`） | 影响整屏，但频率低（10 分钟窗 / 一天两次） |
| **P1** | 记忆浏览器、今日时间轴切日（`MemoryBrowserScreen.tsx:112`、`TodayTimelineScreen.tsx:275`） | 切 tab/切日时整块清空 |
| **P2** | `CoReading` / `CameraObservationHistory` / `CameraPerception` / `VoiceCall` / `DeviceSync` / `Letter` / `DayTemplate` / `WeekReview` | 首屏加载型，用户预期内有等待，硬切伤害较小 |
| **P3** | 聊天消息列表 | 已经做得最好，只做 L3 对齐 |
| **P3** | 身体数据 | 多为区内替换 |

---

## 7. 验收方式（录屏抽帧证明「无硬切」）

### 7.1 录制

- `scrcpy --record refresh.mp4 --max-fps=30`（或设备自带 60fps 录屏后降采样）。
- 每个场景单独录，开头留 1 秒静止作为基线。
- 必须覆盖：
  1. 首页停留 3 分钟（覆盖天气到达、白云状态推送、60s tick、后台 AI 行）；
  2. 设置 → AI 诊断 → 返回 → 手机小管家；
  3. 记忆页停留 30 秒并触发一次后台整理；
  4. 记忆浏览器「已保存 ↔ 待确认」；
  5. 天空从黄昏跨到夜（可用 `backgroundSettings` 固定时段复现，或改系统时间）；
  6. 今日时间轴切日。

### 7.2 抽帧

```
ffmpeg -i refresh.mp4 -vf fps=30 frames/%04d.png
```

### 7.3 量化判定

| 场景 | 通过标准 |
|---|---|
| 文本/图形交叉淡入（T3） | 变化区域至少 **3 帧**（100ms）处于「新旧混合」；相邻帧平均亮度差 ≤ 0.25 |
| 整页 loading → 内容（T1） | 至少 3 帧同时存在占位与内容；无「占位整帧消失」的单帧 |
| 列表重排（T2） | 任一卡片中心点在相邻帧的位移 ≤ 24dp（说明是动画而非瞬移）；不得出现「整列同时换序」的一帧 |
| 天空渐变（T4） | 至少 **12 帧**处于双层混合；顶部 1/3 平均色相邻帧 ΔRGB ≤ 6 |
| 页头 tone | 若批准 220ms 过渡：≥6 帧中间色；若不批准：允许瞬时，但必须与天空渐变同帧完成 |
| 路由起播（T5） | 新页面第一帧不得是终态；`progress` 从 0 起播 |
| 减弱动效 | 全部场景 0 中间帧，直接落终态，且无崩溃 |
| 性能 | 过渡 3 秒窗口内 `dumpsys gfxinfo` 掉帧 < 5%（`MOTION_DESIGN.md:175`） |

### 7.4 待真机确认的两件事

1. **路由转场是否先画终态**：在 `navigation.tsx` 的 `progress.setValue(0)` 前打一条 `console.log(performance.now())`，与页面 `onLayout` 时间比较；若 `setValue` 晚于首次 `onLayout` 一帧以上，则 §3.6 成立。
2. **天空 60s tick 的感知强度**：连续录 3 分钟，量顶部色阶；若相邻 tick 的 ΔRGB < 4，则可判定「不是硬切」，把 L1-4 降级为 P2。

---

## 8. 与现有规范的关系

### 8.1 `MOTION_DESIGN.md`

**需要新增**一节（建议编号 §2.8，接在「启动加载动画」之后）：

> ### 8. 内容刷新与数据替换
>
> - 刷新**不得**把整页替换成骨架：已有内容保留，加载提示以页头小胶囊或局部占位呈现。
> - 首次加载：占位淡出 140ms 与内容淡入 260ms 重叠，内容上移 8dp；两层同时挂载。
> - 刷新中：布局不动；只对真正变化的条目做一次性高亮（1.2s），不重挂组件。
> - 列表新增/移除/换位：`FadeIn` / 先淡出后提交 / `LinearTransition`；只对可见区前 20 项启用。
> - 天空主题变化：渐变双层交叉 640ms；页头字色 220ms（若对比度审计通过）。
> - 以上均为**一次性**过渡，不注册 `withRepeat`，不计入每页 3 个循环驱动上限。
> - 减弱动效：全部直接落终态。

并在 §1 的「切换分类」表增加一行：

| 类别 | 数量级 | 现有动效 |
|---|---|---|
| 内容刷新 / 数据替换 | 12 处整页门 + 151 处 UI 订阅 | ⚠️ 无统一过渡（本方案） |

### 8.2 `DESIGN_LANGUAGE.md`

**需要新增** §4.10「加载态与刷新态」（放在 §4.9 夜空页之后）：

> ### 4.10 加载态与刷新态
>
> - 首次加载：允许骨架/占位，但必须与内容同尺寸，且切换有 260ms 交叉淡入。
> - 再次刷新：**不得**回到骨架；保留上一次内容，用页头「正在同步」或条目高亮表达。
> - 失败：保留旧内容，只加一条 inline notice，不清空。
> - 禁止：`loading ? 整页占位 : 整页内容` 直接换树（见 `REFRESH_CONTINUITY_PLAN.md` §2.9）。

并在 §12.11 合并清单加入一条：

> - [ ] 刷新不整页替换：`loading` 与 `ready` 之间必须有交叉淡入，且保留上一次内容（见 `REFRESH_CONTINUITY_PLAN.md`）

### 8.3 `SKY_CONTINUITY_PLAN.md`

无需改结论，但要补一条交叉引用：§1.3 第 6 条已指出「60 秒换主题是有意的昼夜变化」；本文补充「窗口内是 10 分钟线性混色，真正可感知的是色阶阶跃与 tone 二值翻转」，实施 L1-4 时以本文 §7.4 的实测为准。

### 8.4 是否需要新审计脚本

建议新增 `audit:refresh-gates`（静态）：扫描 `screens/**` 中 `loading ? ... : ...` 且两个分支都包含 `ScrollView`/`FlatList` 的模式，输出告警列表。**暂不阻塞 `npm run check`**，先作为报告；等 L2 接入完成后再升级为错误。

---

## 9. 需要所有者决定

1. **后台刷新是否允许「自己动」**：记忆页在用户阅读时被 `subscribeMemoryProcessingUpdates` 静默更新（`useMemoryScreenController.ts:332-334`）。是否改为「有新内容，点此更新」胶囊（L3-4）？这是产品语义决定，不是纯技术问题。
2. **是否允许「正在读取」占位继续存在**：L2 的推荐是「刷新不回骨架、只留旧内容 + 小胶囊」。若所有者希望明确看到「在刷新」，需要在页头增加常驻状态位。
3. **页头 tone 是否允许 220ms 颜色过渡**：过渡期对比度会短暂低于 4.5:1，与 `DESIGN_LANGUAGE.md:20` 的「可读优先」冲突，需要书面批准；否则改为「瞬时翻转但与天空渐变对齐」。
4. **天空交叉淡入时长**：640ms 是否够/是否太长；黄昏窗口每 10 分钟一次，可接受度需所有者判断。
5. **首页问候卡文本交叉淡入的频率**：白云状态每 15 秒可能变化；若每次都淡入，会不会像「老虎机」？建议只对「语义变化」（标题/云形态）做过渡，单纯时间流逝不做。
6. **L3 是否现在做**：L3 会触碰数据纪元守卫与同步写回，风险高于 L1/L2。建议先 L1+L2 拿到录屏证据，再决定是否投入 L3。
7. **新增 token 的批准**：`motion.ts` 的时长被 `verify-release-config.mjs:328-339` 的 `perceptible-motion-durations` 锁定；新增 `refresh` 组需要所有者确认数值。

---

## 10. 未确定事项

| 事项 | 为什么未确定 | 如何确认 |
|---|---|---|
| `navigation.tsx` 是否真的先画终态 | 取决于 `AccessibilityInfo.isReduceMotionEnabled()` 的原生 resolve 时机与 RN 提交顺序 | §7.4 的日志 + 录屏首帧 |
| 天空 60s tick 的感知强度 | `transitionMinutes = 10`，每 tick 约 1/10 变化；是否「明显」需实测 | §7.4 的色阶测量 |
| `LinearTransition` 在 `ScrollView` 内的偏移行为 | Reanimated 布局动画与 `ScrollView` 组合在 Android 上行为未验证 | 真机 30 卡片测试 |
| `exiting` 在条件渲染换树时是否生效 | Reanimated 的 exit 动画依赖父级保持挂载 | 先做最小 demo |
| 低端机双层渐变的帧成本 | 未在目标设备测过 | `dumpsys gfxinfo` |
| 记忆列表排序是否真的会跳 | 取决于 `loadMemories` 的返回顺序与 `lastActiveAt` 变化频率 | 真机录屏 + 打印前后 id 序列 |

---

## 11. 证据索引

### 刷新触发

- `app/src/screens/HomeScreen.tsx:180-203, 249, 312, 380-386, 400-406, 418-439, 441-472, 474-503`
- `app/src/components/HomeBackgroundAiStatus.tsx:5-31`
- `app/src/runtime/useHomeBackgroundAiStatus.ts:21-61`
- `app/src/components/HomeNowScheduleCard.tsx:22-63`
- `app/src/screens/TodaySleepScheduleCard.tsx:25-57`
- `app/src/memory/useMemoryScreenController.ts:270-338`
- `app/src/screens/MemoryScreen.tsx:451-504, 702-703, 2744-2762, 2789`
- `app/src/screens/MemoryBrowserScreen.tsx:104-150, 310-311`
- `app/src/memory/memoryScreenSelectors.ts:32-43`
- `app/src/chat/useChatSessionsController.ts:160-169, 299, 537-570, 595-690`
- `app/src/chat/ChatScreenView.tsx:256-268, 338`
- `app/src/screens/ChatScreen.tsx:2174-2190`
- `app/src/screens/AiSettingsScreen.tsx:362-464, 1244-1254`
- `app/src/screens/useSettingsRead.ts:9-58`
- `app/src/screens/SettingsScreen.tsx:59-145`
- `app/src/bodySignal/useBodyDataSync.ts:62-67`
- `app/src/bodySignal/useSleepHeartRateSnapshot.ts:39-50`
- `app/App.tsx:562-599, 627-647, 1668-1690, 1786-1807`

### 整页/整块替换

- `app/src/screens/AiSettingsScreen.tsx:1244`
- `app/src/screens/MemoryScreen.tsx:2744, 2789`
- `app/src/screens/MemoryBrowserScreen.tsx:310-311`
- `app/src/screens/CameraObservationHistoryScreen.tsx:314`
- `app/src/screens/CameraPerceptionSettingsScreen.tsx:1098-1108`
- `app/src/screens/DeviceSyncSettingsScreen.tsx:1203-1207`
- `app/src/screens/LetterScreen.tsx:624-633`
- `app/src/screens/CoReadingScreen.tsx:137-143`
- `app/src/screens/VoiceCallSettingsScreen.tsx:408-410`
- `app/src/screens/schedule/DayTemplateScreen.tsx:143`
- `app/src/screens/schedule/WeekReviewScreen.tsx:25`
- `app/src/screens/TodayTimelineScreen.tsx:201-211, 275`

### 挂载 / key / 转场

- `app/App.tsx:503-508, 1906-1962, 2031-2035, 2090-2094, 2214-2243`
- `app/src/navigation/navigation.tsx:42-91`
- `app/src/components/BackgroundSurface.tsx:25-41`
- `app/src/components/SkyBackground.tsx:24-58`
- `app/src/utils/sky.ts:39-101`
- `app/assets/appearance/home-and-chat.json:3`（`transitionMinutes: 10`）
- `app/src/theme/homeReadability.ts:35-57`
- `app/src/fonts/FontPreferences.tsx:68-79`
- `app/src/gifts/GiftCabinetPanel.tsx:20-28`

### 动效原语 / 规范

- `app/src/components/motion/index.ts`
- `app/src/components/motion/*.tsx`（8 个原语 + `useIdleClock`）
- `app/src/chat/ChatEntrance.tsx:27-99`
- `app/src/chat/ChatComposer.tsx:158, 303`
- `app/src/chat/ChatPokeAvatar.tsx:75`
- `app/src/components/WeatherOverlay.tsx:579-610, 2634-2637`
- `app/src/theme/motion.ts`（`curve` / `springSpec` / `transition` / `stagger` / `idle`）
- `app/src/theme/MOTION_DESIGN.md:48-59, 114-118, 145-175`
- `app/src/theme/DESIGN_LANGUAGE.md:20, 227-231, 285-291, 408-421`
- `app/src/theme/SKY_CONTINUITY_PLAN.md:54-64, 133-178`
- `app/src/theme/SKY_DECISIONS.md`（决定 4/6：天空 60s 刷新与转场分离）
- `app/scripts/audit-motion.mjs:204-228`
- `app/scripts/verify-release-config.mjs:328-339`

---

## 附：一句话给实施者

先做 L1-1（首页四行）和 L1-2（AI 设置占位淡出），这两处用户 100% 会看到；再用 L1-3 的 `layout` 动画解决记忆列表换序；天空和页头放在第二周，因为你必须先用录屏证明「60s tick 到底算不算硬切」——`getCurrentSkyTheme` 已经做了 10 分钟混色，不要凭感觉改。
