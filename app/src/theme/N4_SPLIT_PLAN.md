# N4 拆分方案：把「与你」拆成四个对象

制定时间：2026-12-08。依据：`NAVIGATION_REDESIGN.md` §4.4、`app/src/screens/PeriodScreen.tsx`（1972 行）、`app/App.tsx`（2119 行）、`app/src/types/navigation.ts`、`app/src/navigation/entries.ts`。

本文只做**只读分析 + 方案**，不含实施代码。所有结论都带 `文件:行号` 证据；无法从代码判断的写「未确定」。

---

## 0. 结论摘要

| 项 | 结论 |
|---|---|
| `PeriodScreen.tsx` 实际分区数 | **6 个**，不是 4 个：`body` / `diary` / `theater` / `shiying` / `anniversary` / `phone`（`PeriodScreen.tsx:9`、`:282`） |
| 任务书里的四个对象覆盖情况 | `body`/`theater`/`shiying` 有归属；**`anniversary`（纪念日）与 `phone`（交出手机）无归属** → 见 §5.1 |
| 深链 / URL scheme 引用 `period` | **0 条**（全仓库只有 `junluo://chat` 常量，且该常量无任何引用） |
| 通知 / 后台任务落到 `period` 的路径 | **1 条**：拾荧通知（`useAppRuntimeScheduler.ts:533` → `App.tsx:722`） |
| 同步键是否需要新增 | **不需要**。三个域已存在（`period` / `theater` / `body-signal`），拾影本来就没有同步域；拆分只动路由，不动数据层 |
| 备份 / 迁移是否需要改 | **不需要**。备份按库文件名（`junluo-period.db` 等），与路由名无关 |
| 唯一与「页内分区」耦合的存储 key | `junluo.withYou.lastFeature`（`withYouFeaturePreference.ts:11`） |
| 跨功能共享状态 | 页面内 3 个（`activeFeature` / `visitedFeatures` / `featureDrawerVisible`）；App 层 4 个（`theater` 控制器 / `bodyDataDestination` / `shiyingOpenRequest` / `periodBodyNight`） |
| 身体数据是否被剧场引用 | **否**。`app/src/theater/**` 与 `app/src/shiying/**` 对 `bodySignal` / `period` 零引用 |
| 分步实施 | **7 步**（S0–S6），最高风险是 **S3（跳转目标与离开守卫）** |

---

## 1. 现状盘点

### 1.1 `PeriodScreen.tsx` 的结构

文件共 **1972 行**（`Get-Content` 计数；`Measure-Object -Line` 报 1895 是因为它不计空行）。

| 行段 | 内容 | 行数 | 职责 |
|---|---|---|---|
| 1–50 | import | 50 | 24 个模块：经期 store、BodyDataFeature、TheaterFeature、ShiyingFeature、RelationshipDatesFeature、PhoneRestrictionFeature、AI 配置、备份守卫 |
| 53–63 | `type Props` | 11 | 9 个 prop（`theater` / `initialBodyData` / `shiyingOpenRequest` / `onShiyingOpenRequestConsumed` / `onBodyNightChange` 等） |
| 65–89 | 常量 | 25 | `flowOptions`、`symptomOptions`、`calendarMarkerColors`、`painOptions` |
| 91–249 | 纯函数 | 159 | 日期格式化、预测文案、`buildPeriodInsights`（`:205`）等，全部只服务经期 |
| 251–1224 | `PeriodScreen` 组件 | 974 | 6 个分区的宿主 + 功能抽屉 Modal |
| 1226–1972 | `StyleSheet` | 747 | 含抽屉样式（`:1236–1332`）与经期样式 |

组件内部的 JSX 分区（`PeriodScreen.tsx:644–1223`）：

| 行段 | 分区 | 宿主组件 | 关键 prop |
|---|---|---|---|
| 645 | 外层 | `BackgroundSurface` | `settings` / `skyTheme` |
| 646–648 | 外层 | `KeyboardAvoidingView` | — |
| 650–651 | `workbench` / `featureContent` | `View` | — |
| **652–654** | `body` 身体数据 | `BodyDataFeature` | `navigate` / `initialDestination={initialBodyData}` / `onOpenFeatureDrawer` |
| **655–1095** | `diary` 身体日记 | 内联 `ScrollView` | 全部经期状态 |
| **1096–1098** | `theater` 小剧场 | `TheaterFeature` | `controller={theater}` / `active` / `onOpenFeatureDrawer` |
| **1099–1107** | `shiying` 拾荧 | `ShiyingFeature` | `openRequest` / `onOpenRequestConsumed` / `active` / `backgroundReadability` |
| **1108–1110** | `anniversary` 纪念日 | `RelationshipDatesFeature` | 仅 `onOpenFeatureDrawer` |
| **1111–1114** | `phone` 交出手机 | `PhoneRestrictionFeature` | `active` / `backgroundReadability` / `navigate` |
| 1116–1219 | 功能抽屉 | `Modal` | 6 个分区入口（`:1150–1215`）+ 首页/聊天快捷（`:1127–1148`） |

分区切换机制（不是路由）：

- `useWithYouFeaturePreference(initialBodyData ? 'body' : undefined)`（`:282`）→ `activeFeature` / `setActiveFeature`
- `visitedFeatures` ref（`:290–292`）把访问过的分区**保持挂载**，用 `display: none` 隐藏（`featureStyle`，`:292`）。注释（`:289`）写明目的是「草稿与原生滚动位置在本次会话内不丢」。
- 抽屉项点击只调 `setActiveFeature(...)`（`:1152`、`:1164`、`:1173`、`:1186`、`:1199`、`:1210`），**不调 `navigate`**。

### 1.2 功能归属表

「与你」页内共 6 个分区、约 18 个可见面板。归属按任务书的四个对象给出；无归属的标 **待定**。

| 分区 | 子功能 / 面板 | 代码位置 | 归属 |
|---|---|---|---|
| **body** | 设备选择（多设备） | `BodyDataFeature.tsx:36–47`（`Devices`）、`:141`、`:158` | `body` |
| | 心率摘要卡 | `BodyDataFeature.tsx:137` → `BodySignalSummaryCard.tsx` | `body` |
| | 活动：今日步数 / 覆盖分钟 / 设备 | `BodyDataFeature.tsx:138–154` | `body` |
| | 活动详情（7 天趋势 + 24 小时） | `BodyDataFeature.tsx:152` → `BodySignalActivityView` | `body` |
| | 睡眠：最近主要睡眠 / 7 天均值 / 未复核晚数 | `BodyDataFeature.tsx:155–170` | `body` |
| | 睡眠详情（7 天记录 + 趋势 + 心率参考） | `BodyDataFeature.tsx:74–86`（`SleepDetails`）、`:169` | `body` |
| | 睡眠心率 | `BodyDataFeature.tsx:84` → `SleepHeartRateSection` | `body` |
| | 同步活动 / 同步睡眠 | `BodyDataFeature.tsx:109–119`（`button`）、`useBodyDataSync.ts` | `body` |
| | 「设备设置」动作 → `body-signal` | `BodyDataFeature.tsx:133` | `body`（跨路由） |
| **diary** | 页头「身体日记 / 白云小姐在记下你的作息中」 | `PeriodScreen.tsx:665–671` | `period` |
| | 状态面板：本次经期第 N 天 / 下一次预测 / 开始记录 / 结束本次 / 修改日期 | `PeriodScreen.tsx:674–701` | `period` |
| | 三段 Tab：今日 / 日历 / 洞察 | `PeriodScreen.tsx:703–718` | `period` |
| | 今日记录：时间 / 流量 / 疼痛 / 症状 / 自定义症状 / 备注 / 感觉不舒服 / 保存 | `PeriodScreen.tsx:723–862` | `period` |
| | 观察记录列表（可编辑） | `PeriodScreen.tsx:861`、`:1029` → `PeriodObservationList.tsx` | `period` |
| | 近日记录（最近 8 条） | `PeriodScreen.tsx:864–892` | `period` |
| | 历史（周期列表 / 展开更多） | `PeriodScreen.tsx:894–919` | `period` |
| | 提醒：经期中白云主动关心 / 今天想一个人待着 | `PeriodScreen.tsx:921–950` | `period` |
| | 周期日历 + 图例 + 当日详情 + 结束在这一天 + 补记 | `PeriodScreen.tsx:952–1031` | `period` |
| | 本地洞察：平均周期 / 平均持续 / 持续范围 / 周期波动 / 常见症状 / 疼痛节奏 / 记录长度 | `PeriodScreen.tsx:1032–1092` | `period` |
| **theater** | 顶栏（☰ / 标题 / 新建） | `TheaterFeature.tsx:20–31` | `theater` |
| | 三段 Tab：对话 / 设定 / 历史 | `TheaterFeature.tsx:32–40` | `theater` |
| | 分支工作区（对话面板） | `TheaterFeature.tsx:41–46` → `TheaterBranchWorkspace.tsx` | `theater` |
| | 分支历史 | `TheaterFeature.tsx:47–48` | `theater` |
| | 面板群（生成 / 共创选择 / 设定 / 分支 / 摘要 / 锚点 / 阅读 / 搜索 / 历史 / 后台） | `TheaterBranchWorkspace.tsx:7–29`（14 个 `.tsx` 面板文件） | `theater` |
| | 加载 / 重试态 | `TheaterFeature.tsx:63–71` | `theater` |
| **shiying** | 顶栏「拾荧 / 把已经发生过的小小正向经历收好」 | `ShiyingFeature.tsx:993–1004` | `shiying` |
| | 三段 Tab：荧迹 / 记录 / 回顾 | `ShiyingFeature.tsx:222–237`、`:1005` | `shiying` |
| | 荧迹列表（交付区 + 归档区 + 加载更早） | `ShiyingFeature.tsx:781–975`、`:979–1011` | `shiying` |
| | 手动拾取工具条 + 自动拾荧开关 + 拾荧通知开关 + 放弃整理 | `ShiyingFeature.tsx:851–917` | `shiying` |
| | 回填（backfill） | `ShiyingFeature.tsx:915` → `ShiyingBackfillFeature.tsx` | `shiying` |
| | 来源核对 Sheet | `ShiyingFeature.tsx:1024–1081` | `shiying` |
| | 条目编辑器 | `ShiyingFeature.tsx:1013–1022` → `ShiyingEntryEditor.tsx` | `shiying` |
| | 记录 feature / 回顾 feature | `ShiyingRecordsFeature.tsx`、`ShiyingReviewsFeature.tsx` | `shiying` |
| **anniversary** | 纪念日（对我们重要的日子） | `PeriodScreen.tsx:1108–1110` → `letters/RelationshipDatesFeature.tsx`（301 行） | **待定** |
| **phone** | 交出手机（11 个子页：home/usage/settings/plans/care/rule/plan/praise/jealousy/status/lockSettings） | `PeriodScreen.tsx:1111–1114` → `phoneRestriction/PhoneRestrictionFeature.tsx:21–24`（167 行） | **待定** |

子组件规模（`Get-Content` 计数）：

| 文件 | 行数 |
|---|---|
| `app/src/screens/PeriodScreen.tsx` | 1972 |
| `app/src/shiying/ShiyingFeature.tsx` | 1242 |
| `app/src/letters/RelationshipDatesFeature.tsx` | 301 |
| `app/src/bodySignal/BodyDataFeature.tsx` | 204 |
| `app/src/phoneRestriction/PhoneRestrictionFeature.tsx` | 167 |
| `app/src/theater/useTheaterFeature.ts` | 92 |
| `app/src/theater/TheaterFeature.tsx` | 85 |
| `app/src/period/withYouFeaturePreference.ts` | 58 |

### 1.3 页面内状态的归属

`PeriodScreen` 内的全部 `useState` / `useRef` / `useMemo` / `useEffect`：

| 状态 | 行 | 归属 | 跨功能？ |
|---|---|---|---|
| `insets` | 253 | 布局（抽屉 + 日记 padding） | 是（抽屉与日记共用） |
| `useAiConfigPreferences()` → `chatConnection` / `chatKey` / `lifeCreativeConnection` / `lifeCreativeKey` / `profile` | 254–256 | `period`（只给 `createPeriodCycleMemory`，`:487`、`:514`） | 否 |
| `headerTextStyle` | 257–260 | **死代码**（全文件无引用，`getOverlayTextStyle` 只在这一处出现） | 否 |
| `bodyState` / `summary` / `flow` / `painLevel` / `symptoms` / `customSymptom` | 261–266 | `period` | 否 |
| `recordExpanded` / `historyExpanded` / `recentRecordsExpanded` / `note` | 267–270 | `period` | 否 |
| `editingObservation` / `recordTime` / `recordObservations` / `selectedObservations` / `observationRevision` | 272–276 | `period` | 否 |
| `saving` / `saveInProgress` / `scrollRef` | 277–279 | `period` | 否 |
| `recordDateKey` / `activeTab` | 280–281 | `period` | 否 |
| **`activeFeature` / `setActiveFeature`** | **282** | **6 个分区共用** | **是** |
| `onBodyNightChange` effect | 285–288 | `body`（D8 夜间表面，切状态栏图标） | 否 |
| **`visitedFeatures`** | **290–292** | **6 个分区共用**（保持挂载） | **是** |
| **`featureDrawerVisible`** | **293** | **6 个分区共用** | **是** |
| `shiyingOpenRequest` effect | 294–298 | `shiying` | 否 |
| `selectedDateKey` / `selectedDayLog` / `calendarLogs` / `reminderSettings` | 299–302 | `period` | 否 |
| `currentPeriod` / `prediction` / `history` / `allPeriods` / `recordPeriod` / `isTodayRecord` | 304–312 | `period` | 否 |
| `visibleHistory` / `recentDailyLogs` / `customSelectedSymptoms` / `selectedPeriod` / `selectedPredicted` / `insights` / `calendarMarks` | 544–616 | `period` | 否 |
| `refresh` / `saveRecord` / `markUncertain` / `cancelUncertain` / `startPeriod` / `endPeriod` / `correctPeriodEnd` / `updateReminderSettings` / `selectCalendarDate` / `editRecordDate` / `editObservation` | 314–642 | `period` | 否 |

**结论**：`PeriodScreen` 内的状态几乎全是 `period` 独占。真正的跨功能状态只有 3 个（`activeFeature`、`visitedFeatures`、`featureDrawerVisible`），它们都是**分区切换机制**本身，不是业务数据。拆分后这三个随分区机制一起消失，不需要提升到上层。

App 层与「与你」耦合的状态（`app/App.tsx`）：

| 状态 | 行 | 用途 | 拆分后 |
|---|---|---|---|
| `bodyDataDestination` | 485 | `openBodyData`（`:733–736`）的目标，→ `PeriodScreen` 的 `initialBodyData`（`:1896`） | 改为指向 `body` |
| `periodBodyNight` | 486 | 状态栏 light/dark（`:1807`），由 `onBodyNightChange`（`:1903`）驱动 | 改名为 `bodyNight` 语义，绑定 `body` |
| `shiyingOpenRequest` | 487 | 拾荧通知打开请求，→ `PeriodScreen` 的 `shiyingOpenRequest`（`:1897`） | 改为指向 `shiying` |
| `theater`（`useTheaterFeature`） | 680–685 | 剧场控制器，→ `PeriodScreen` 的 `theater`（`:1895`） | 改为指向 `theater` |

### 1.4 跨功能的数据依赖（已核查）

- `app/src/theater/**` 对 `bodySignal` / `body-signal` / `period` / `shiying` / `useAiConfigPreferences`：**零引用**。
- `app/src/shiying/**` 对 `bodySignal` / `body-signal` / `theater` / `useAiConfigPreferences`：**零引用**。
- 剧场取模型走 App 注入的 `getModel`（`useTheaterFeature.ts:11`、`:49`；`App.tsx:681–682` 用 `aiConfigRef.current`），不直接读 AI 配置 context。
- 拾影取模型走 `shiyingCoordinator` 内部路径，页面层不读 AI 配置。

**结论**：身体数据**没有**被剧场或拾影引用；四个对象之间在组件层没有共享业务状态，不需要提升到上层。唯一需要提升的是 App 层已经存在的 4 个 prop/state（见 §1.3）。

---

## 2. 外部引用清单

### 2.1 路由标识与导航数据（12 处）

| 文件:行 | 内容 | 新增路由后是否要改 |
|---|---|---|
| `app/src/types/navigation.ts:11` | `ScreenName` 联合里的 `\| 'period'` | **要**：追加 `'body'` / `'theater'` / `'shiying'` |
| `app/src/navigation/entries.ts:48` | `HOME_ENTRIES` 的 `{ key: 'period', label: '与你', target: 'period' }` | 视 N2 结果而定（N2 改首页外壳） |
| `app/src/navigation/entries.ts:58` | `SUB_PAGES.home` 含 `'period'` | **要**（`nav-graph.cjs` 重新生成） |
| `app/src/navigation/entries.ts:67` | `SUB_PAGES.period: ['home','chat','phone-manager','body-signal','body-signal-activity']` | **要**（period 的下游会变） |
| `app/src/navigation/entries.ts:79–84` | 6 个 AI 设置分区都把 `'period'` 列为下游 | **要**（若 `phone` 迁出，改为新目标） |
| `app/src/navigation/entries.ts:90–92` | `body-signal` / `body-signal-activity` / `body-signal-sleep` 的上游是 `'period'` | **要**（改为 `'body'`） |
| `app/src/navigation/entries.ts:14–35` | 头部统计注释（37 路由 / 105 条边 / 各入口可达数） | **要**（重跑 `nav-graph.cjs` 后贴回） |

### 2.2 `App.tsx` 渲染与守卫（13 处）

| 文件:行 | 内容 | 是否要改 |
|---|---|---|
| `app/App.tsx:59` | `import { PeriodScreen }` | **要**（新增三个 Screen import） |
| `app/App.tsx:186` | `APP_SCREEN_DIAGNOSTIC_STAGES: Partial<Record<ScreenName, …>>` | 视是否给新路由加诊断阶段 |
| `app/App.tsx:279` | `isReminderNotificationData` 里的 `data?.periodReminderId` | **否**（全仓库无生产者，见 §2.5） |
| `app/App.tsx:485–487` | `bodyDataDestination` / `periodBodyNight` / `shiyingOpenRequest` | **要** |
| `app/App.tsx:590` | `usesSkySurface` 含 `screen === 'period'` | **要**（新路由是否用天空表面由所有者定，见 §5.4） |
| `app/App.tsx:599` | `APP_SCREEN_DIAGNOSTIC_STAGES[screen]` | 否（自动跟随 `ScreenName`） |
| **`app/App.tsx:702`** | `if (screenRef.current === 'period' && nextScreen !== 'period') theater.requestLeave(proceed)` | **要（高风险）** |
| **`app/App.tsx:718–728`** | `openShiyingNotification` → `navigate('period')`（`:722`）+ 剧场离开守卫（`:726`） | **要（高风险）** |
| **`app/App.tsx:733–736`** | `openBodyData` → `navigate('period')`（`:734`） | **要** |
| `app/App.tsx:1747` | `onOpenShiyingNotification: openShiyingNotification` 传给 `useAppRuntimeScheduler` | 否（回调名不变） |
| `app/App.tsx:1807` | 状态栏 `screen === 'today-timeline' \|\| periodBodyNight` | **要**（语义改为 body 夜间） |
| `app/App.tsx:1893–1905` | `screen === 'period'` 渲染分支 + 9 个 prop | **要** |
| `app/App.tsx:1995–1999` | `body-signal*` 三个路由传 `onOpenBodyData={openBodyData}` | 否（回调内部改目标即可） |

### 2.3 其它页面对 `period` 的跳转（6 处）

| 文件:行 | 内容 | 是否要改 |
|---|---|---|
| `app/src/screens/HomeScreen.tsx:112` | `{ label: '与你', Icon: vectorHomeIcons.withYou, target: 'period' }` | 视 N2 结果而定 |
| `app/src/screens/AiSettingsScreen.tsx:783` | `saveWithYouFeaturePreference('phone')` | **要**（若 `phone` 迁出） |
| `app/src/screens/AiSettingsScreen.tsx:788` | `navigate('period')`（「交出手机」入口） | **要**（若 `phone` 迁出） |
| `app/src/screens/BodySignalActivityScreen.tsx:12` | `goBack` 兜底 `navigate('period')` | **要**（改为 `'body'`） |
| `app/src/screens/BodySignalSleepScreen.tsx:18` | `goBack` 兜底 `navigate('period')` | **要**（改为 `'body'`） |
| `app/src/bodySignal/BodyDataFeature.tsx:83` | `SleepDetails` 里 `goBack={() => navigate('period')}` | **要**（改为 `'body'`） |
| `app/src/bodySignal/BodySignalActivityView.tsx:74` | `goBack ?? (() => navigate('period'))` | **要**（改为 `'body'`） |

`AiSettingsScreen` 由 6 个路由共用（`App.tsx:1965–1969`：`isAiSettingsSection(screen)` → `section={screen}`），所以 `entries.ts:79–84` 里 6 个分区都出现 `'period'`。**一次改动影响 6 个路由的下游计数**。

**已核查为「不存在」的引用**：

- 聊天抽屉：`ChatDrawer.tsx` 的 `closeAndNavigate('period')` **已在 N1-a 工作区改动中删除**（`git diff` 确认），当前文件无 `period`。
- `today-timeline`：`TodayTimelineScreen.tsx` 只有 `navigate('home')`（`:261`），**不跳 `period`**。任务书里「已知：today-timeline」这一条与代码不符。

### 2.4 深链 / URL scheme（0 条）

| 证据 | 结论 |
|---|---|
| `app/src/types/navigation.ts:42` `export const CHAT_DEEP_LINK_URL = 'junluo://chat'` | 全仓库**唯一**的 `junluo://` 字面量 |
| `git grep CHAT_DEEP_LINK_URL` | 只有声明处 1 行，**无任何引用** |
| `app/android/app/src/main/AndroidManifest.xml:43–53` | `<queries>` 只声明 `tel`（`:46`）与 `https`（`:51`）；**没有 `junluo` scheme 的 intent-filter** |
| `app/app.json` / `app/package.json` | 无 `"scheme"` 字段 |

**结论**：不存在指向 `period` 的深链，N4 **不需要**处理深链。同理，新增三个路由也**不需要**注册 scheme。

### 2.5 通知与后台任务（1 条落到 `period`）

| 文件:行 | 内容 | 是否要改 |
|---|---|---|
| `app/src/runtime/useAppRuntimeScheduler.ts:44` | `import { isShiyingNotificationDomain, isShiyingNotificationPayload, type ShiyingOpenRequest }` | 否 |
| `app/src/runtime/useAppRuntimeScheduler.ts:75` | `onOpenShiyingNotification?: (request: ShiyingOpenRequest) => void` | 否 |
| **`app/src/runtime/useAppRuntimeScheduler.ts:524–534`** | 拾荧通知点击 → `current.onOpenShiyingNotification?.({...})`（`:533`） | **要**（目标改为 `shiying`） |
| `app/App.tsx:1747` | `onOpenShiyingNotification: openShiyingNotification` | 否 |
| **`app/App.tsx:718–728`** | `openShiyingNotification` → `navigate('period')`（`:722`）+ 剧场守卫（`:726`，注释 `:725` 说明「period→period 会绕过剧场离开守卫」） | **要（高风险）** |
| `app/src/shiying/shiyingNotificationPolicy.ts:19–23` | `ShiyingOpenRequest = { requestId, batchId, dataEpoch }` | 否 |
| `app/src/shiying/shiyingNotificationPolicy.ts:25–33` | 模块级 `featureVisible` + `setShiyingNotificationPolicyFeatureVisible` | **要**（见下） |
| `app/src/shiying/shiyingNotifications.ts:139–142` | `setShiyingNotificationFeatureVisible` → 转发到 policy | **要** |
| `app/src/shiying/ShiyingFeature.tsx:209–212` | `useEffect(() => { setShiyingNotificationFeatureVisible(active); … }, [active])` | **要**（`active` 的来源从「period 内分区」变成「路由」） |

`featureVisible` 的作用：`shiyingNotificationPolicy.ts:54–62` 的 `shiyingNotificationBehavior` 在 `appActive && featureVisible` 时把 `shouldShowList` 置为 `false`（应用在前台且拾荧可见时不重复进通知栏）。**拆分后 `active` 变成 `screen === 'shiying'`，语义等价但触发时机不同**，需要验证。

`useAppRuntimeScheduler` 里的其它 `navigate` 目标只有 `chat`（`:125`、`:213`、`:219`、`:254`）与 `letter`（`:505`、`:543`），**不涉及 `period`**。

**`period` 作为「联系来源类型」而非路由的引用（不要改）**：

- `app/src/proactive/unifiedContact.ts:16`、`:68` — `ContactSource.kind` 含 `'period'`
- `app/src/proactive/unifiedContactStore.ts:25`
- `app/src/proactive/unifiedContactDispatch.ts:56`、`:67`、`:111–122`、`:357`、`:905`、`:1086`
- `app/src/proactive/unifiedContactHandoff.ts:11`、`:74–75`
- `app/src/proactive/unifiedContactRuntime.ts:412`
- `app/src/bodySignal/bodySignalCareDoorbell.ts:27`、`bodySignalCareDoorbellPolicy.ts:15`
- `app/src/sync/syncAssistantLifeState.ts:200`

这些是「经期关心」的联系优先级通道，**与路由无关，N4 不改**。

### 2.6 同步键与同步桥（0 条路由引用）

同步域目录（`app/src/sync/syncDomainCatalogBase.ts`）：

| adapterId | domain | 行 | sourceRefs | 拆分后 |
|---|---|---|---|---|
| `theater.isolated`（推断） | `theater` | 496 | — | **不变** |
| `period.health` | `period` | 547 | `app/src/period` | **不变** |
| `body-signal.health` | `body-signal` | 566 | `app/src/bodySignal` | **不变** |
| — | `shiying` | **不存在** | — | **不变**（拾影本来就不进同步） |

同步实现文件（按域，全部按 `domain:` 字符串与库表名，**不含路由名**）：

- `syncPeriodHealth.ts:44`、`:355`、`:566`、`:653`；`syncPeriodHealthMerge.ts:114`；`syncPeriodHealthOutbox.ts:206`；`syncPeriodHealthSql.ts:128`
- `syncTheaterIsolated.ts:475`；`syncTheaterIsolatedMerge.ts:107`；`syncTheaterIsolatedOutbox.ts:200`；`syncMutationStateStore.ts:140`
- `syncBodySignalHealth.ts:699`；`syncBodySignalHealthMerge.ts:125`；`syncBodySignalHealthOutbox.ts:212`
- `syncHighSensitivityRetentionRuntime.ts:24–25`

**结论**：**不需要新增同步键**。理由：拆分只改「哪个 Screen 渲染哪个 feature」，不改数据落点、不改表结构、不改 outbox。三个已有域（`period` / `theater` / `body-signal`）继续覆盖四个对象里的三个；拾影无同步域是既有事实，不是 N4 引入的。若未来要让拾影进同步，那是独立的数据层任务，不属于导航重组。

### 2.7 备份与迁移（0 条路由引用）

备份按**库文件名**枚举，与路由名无关：

| 文件:行 | 内容 |
|---|---|
| `app/src/backup/backupService.ts:744`、`:745`、`:747`、`:748` | 归档路径 `JunLuo/db/junluo-{period,theater,body-signal,shiying}.db` |
| `app/src/backup/backupService.ts:804`、`:805`、`:807` | legacy 库导出 |
| `app/src/backup/backupService.ts:1139`、`:1140`、`:1142`、`:1227`、`:1228`、`:1230`、`:1242`、`:1243`、`:1245` | 恢复路径 |
| `app/src/backup/backupFormatValidation.ts:30`、`:31`、`:33`、`:38` | `BACKUP_DATABASE_FILES` / `BACKUP_V14_DATABASE_FILES` |
| `app/src/backup/androidBackupService.ts:170`、`:171`、`:173`、`:753` | Android 备份清单 |
| `app/src/sync/syncTechnicalReset.ts:137`（`databaseId: 'period'`）、`:165`（`'theater'`） | 技术重置清单，按 `databaseId` + `databaseName` |

**结论**：N4 **不需要**改备份与迁移。

### 2.8 存储 key（1 个与分区耦合）

| key | 定义 | 引用 | 拆分后 |
|---|---|---|---|
| **`junluo.withYou.lastFeature`** | `app/src/period/withYouFeaturePreference.ts:11` | `withYouFeaturePreference.ts:24`（写）、`:40`（读）；`PeriodScreen.tsx:282`（hook）；`AiSettingsScreen.tsx:783`（直接调 `saveWithYouFeaturePreference('phone')`） | **要决定**（见 §5.3） |
| `junluo.period.reminderSettings.v1` | `app/src/period/periodReminderSettings.ts:8` | `:34`、`:37`、`:71` | 否（留在 `period`） |
| `junluo-period.db` / `junluo-theater.db` / `junluo-shiying.db` / `junluo-body-signal.db` | 各 store | 备份、同步、技术重置 | 否 |

`junluo.withYou.lastFeature` **不在备份清单里**（`git grep` 只命中 `withYouFeaturePreference.ts` 三处）。

### 2.9 审计与验证脚本（8 个脚本 + 2 个基线）

| 文件:行 | 内容 | 拆分后 |
|---|---|---|
| `app/scripts/audit-subtitles.mjs:21` | `['period', 'app/src/screens/PeriodScreen.tsx', '白云小姐在记下你的作息中']` | **要**：`PeriodScreen.tsx` 必须继续保有这个 `subtitle`；三个新路由若要登记副标题需新增条目 |
| **`app/scripts/audit-page-surfaces.mjs:20`** | `EXCEPTIONS` 里登记 `PeriodScreen.tsx` | **要（gating）**：新 `*Screen.tsx` 放进 `app/src/screens/` 且 `export function XxxScreen` 时，必须用 `colors.pageLight/pageWarm/pageNight` 作根背景，或登记进 `EXCEPTIONS`；否则 `process.exitCode = 1`（`:66–68`） |
| `app/scripts/audit-page-surfaces.mjs:39–42` | 扫描 `app/src/screens` 下所有导出 `*Screen` 的 `.tsx` | 同上 |
| `app/scripts/audit-day-night.mjs:83`、`:84`、`:228`、`:240` | `FILES.period` / `FILES.bodyData` + 两条固定页面规则 | **要**（若新 Screen 用 `BackgroundSurface` / `getOverlayTextStyle`，需新增规则条目） |
| `app/scripts/audit-selection.mjs:46` | `PeriodScreen.tsx` 的 `activeBadge` 白名单 | 视 `activeBadge` 落在哪个文件 |
| `app/scripts/audit-header-variants.mjs:25` | `BodyDataFeature.tsx` 登记为 `AppHeader` | 否 |
| `app/scripts/audit-contrast.mjs:88`、`:313` | `BodyDataFeature.tsx` 对比度条目 | 否 |
| `app/scripts/verify-release-config.mjs:352` | 「已迁移到共享 AppHeader」清单含 `PeriodScreen.tsx` | **要**（新 Screen 若用 AppHeader，加进清单；`:366` 只校验清单内文件） |
| `app/scripts/audit-navigation-interactions.mjs:21`、`:41–44` | 从 `navigation.ts` 解析 `ScreenName`，比对 `App.tsx` 的 `screen === '…'` 分支 | 自动跟随；`declared` 与 `rendered` 数量会各 +3 |
| `app/scripts/raw-color-baseline.json:5`、`:122`、`:152`、`:161` | `BodyDataFeature`(8) / `PeriodScreen`(57) / `ShiyingFeature`(51) / `TheaterFeature`(1) | **要**（拆文件后原色计数会变，需 `--write` 收紧；新文件若出现基线外的原色 → 违规） |
| `app/scripts/storage-access-baseline.json:142`、`:391` | `withYouFeaturePreference.ts`(3) / `useTheaterFeature.ts`(2) | **要**（新文件**不得**直接访问存储，否则「基线里没有的新文件 → 违规」） |
| `app/scripts/audit-storage-access.mjs:134`、`:136` | 领域归类：`bodySignal: ['bodySignal','period']`；`ai: ['ai','shiying','theater','proactive','runtime']` | 否 |
| `app/tools/nav-graph.cjs` | 读 `navigation.ts` + `entries.ts` + `App.tsx` + 全仓库 `navigate()` | **要**（重跑并把结果贴回 `entries.ts:14–35`） |

### 2.10 汇总

| 类别 | 条数 | 需要改动 |
|---|---|---|
| 路由标识与导航数据 | 12 | 是 |
| `App.tsx` 渲染与守卫 | 13 | 是（其中 3 处高风险） |
| 其它页面跳转 | 7 | 是（4 处随 `body` 改，2 处随 `phone` 改） |
| 深链 / URL scheme | **0** | 否 |
| 通知与后台任务 | 1 条落到 `period`（另有 6 处 `featureVisible` 联动） | 是 |
| 同步键与同步桥 | 0 条路由引用（3 个域 + 拾影无域） | **否** |
| 备份与迁移 | 0 条路由引用 | **否** |
| 存储 key | 1 个与分区耦合 | 待决定 |
| 审计脚本与基线 | 8 脚本 + 2 基线 | 是 |

**最需要注意的两类**：

1. **`App.tsx` 的剧场离开守卫 + 拾荧通知目标**（`App.tsx:702`、`:718–728`）。这两处是「导航语义」而非「渲染分支」，改动后如果漏改，会出现「离开剧场不弹确认」或「点拾荧通知进错页」——两者都不会被 `npm run check` 抓到，只能靠真机/eval。
2. **`audit-page-surfaces.mjs` 的 gating 行为**（`:46–68`）。新 Screen 放进 `app/src/screens/` 就会立刻被扫到，根背景不是 `colors.page*` 且未登记 `EXCEPTIONS` 就直接让 `npm run check` 失败。这一条必须在 S1 就处理，否则后面每一步都红。

---

## 3. 拆分方案

### 3.1 四个对象的边界

| 对象 | 定位 | 包含 | 数据落点 | 同步域 |
|---|---|---|---|---|
| `body`（新） | 身体数据 | 设备选择、心率摘要、活动、睡眠、睡眠心率、同步活动/睡眠 | `junluo-body-signal.db` | `body-signal`（已有） |
| `period`（保留） | 经期与身体日记 | 状态面板、今日记录、近日记录、历史、提醒、周期日历、本地洞察、观察记录 | `junluo-period.db` + `junluo.period.reminderSettings.v1` | `period`（已有） |
| `theater`（新） | 小剧场 | 对话/设定/历史三段 + 14 个面板文件 | `junluo-theater.db` | `theater`（已有） |
| `shiying`（新） | 拾影 | 荧迹/记录/回顾三段 + 手动拾取、自动拾荧、通知开关、回填、来源核对、编辑器 | `junluo-shiying.db` | **无**（既有事实） |

`anniversary` 与 `phone` **不在四个对象里**，见 §5.1。

### 3.2 三个新路由各自应该包含什么

#### `body`

- **组件**：`BodyDataFeature`（`app/src/bodySignal/BodyDataFeature.tsx`，204 行）整体搬入新 Screen。不改 `BodyDataFeature` 内部实现。
- **状态**：`BodyDataFeature` 自带 7 个 `useState`（`:92–98`：clock / activityDevice / sleepDevice / activityExpanded / sleepExpanded / activitySelection / sleepDate）+ 3 个 hook（`useBodySignalActivitySnapshot`、`useBodySignalSleepSnapshot`、`useBodyDataSync`）。**全部留在组件内，不提升**。
- **数据**：`junluo-body-signal.db`，不变。
- **入口参数**：保留 `initialDestination?: BodyDataDestination`（`BodyDataFeature.tsx:21`、`:89`），由 App 的 `bodyDataDestination`（`App.tsx:485`）传入。
- **需要改的**：`BodyDataFeature.tsx:83` 的 `goBack={() => navigate('period')}` → `navigate('body')`；`:133` 的 `navigate('body-signal')` 保持不变。
- **夜间表面**：`onBodyNightChange`（`PeriodScreen.tsx:62`、`:285–288`）的逻辑要搬到 `body` Screen，`App.tsx:1807` 的状态栏判断改为「`screen === 'body'` 且 body 处于活跃」。

#### `theater`

- **组件**：`TheaterFeature`（85 行）搬入新 Screen。
- **状态**：控制器 `TheaterFeatureController`（`useTheaterFeature.ts:89`）**已经在 App 层**（`App.tsx:680–685`），不需要提升或下沉。新 Screen 只接收 `controller` prop。
- **数据**：`junluo-theater.db`，不变；`useTheaterFeature.ts:5` 的 `THEATER_STORY_CAPTURE_SQL` 与 `:7` 的迁移保持懒激活（`:14–15` 注释：普通首页访问不建库）。
- **需要改的**：`App.tsx:702` 与 `:726` 的守卫条件从 `screenRef.current === 'period'` 改为 `screenRef.current === 'theater'`。
- **失去的行为**：`visitedFeatures`（`PeriodScreen.tsx:290–292`）保持挂载的效果没有了——离开 `theater` 路由会卸载 `TheaterFeature`。需要确认草稿是否已在 `theaterDraftSession` / AsyncStorage 里持久化（**未确定**，见 §5.5）。

#### `shiying`

- **组件**：`ShiyingFeature`（1242 行）搬入新 Screen。
- **状态**：`ShiyingFeature` 自带 4 个 `useState`（`:196–201`）+ `ShiyingEntriesFeature` 的约 25 个 `useState`/`useRef`（`:253–322`）。**全部留在组件内**。
- **数据**：`junluo-shiying.db`，不变。
- **需要改的**：
  - `App.tsx:722` `navigate('period')` → `navigate('shiying')`。
  - `ShiyingFeature` 的 `active` prop（`:192`）来源从 `activeFeature === 'shiying'`（`PeriodScreen.tsx:1103`）改为 `screen === 'shiying'`。
  - `setShiyingNotificationFeatureVisible(active)`（`ShiyingFeature.tsx:209–212`）随之改变触发时机，需验证 `shiyingNotificationPolicy.ts:60` 的 `shouldShowList` 行为。
  - `shiyingOpenRequest`（`App.tsx:487`）与 `consumeShiyingOpenRequest`（`:729–731`）继续用，只是目标路由变了。
  - `PeriodScreen.tsx:294–298` 的「收到 openRequest 就切分区」effect 删除。

### 3.3 `PeriodScreen.tsx` 拆分后保留 / 移出

**保留**（约 1200 行 → 组件体约 460 行 + 样式约 500 行）：

- 全部经期状态与逻辑（`:261–281`、`:299–642`）
- 全部经期纯函数（`:91–249`）与常量（`:65–89`）
- `diary` 分区的 JSX（`:655–1095`）
- `AppHeader`「身体日记 / 白云小姐在记下你的作息中」（`:665–671`）——`audit-subtitles.mjs:21` 强制要求
- `useAiConfigPreferences`（`:254–256`）+ `createPeriodCycleMemory` 调用（`:487`、`:514`）
- `PeriodObservationList`（`:861`、`:1029`）
- `BackgroundSurface` + `KeyboardAvoidingView` 外壳（`:645–648`）
- `activeTab`（`:281`，三段 Tab）

**移出**：

| 移出内容 | 原位置 | 去向 |
|---|---|---|
| `BodyDataFeature` 挂载 | `:652–654` | `body` Screen |
| `TheaterFeature` 挂载 | `:1096–1098` | `theater` Screen |
| `ShiyingFeature` 挂载 | `:1099–1107` | `shiying` Screen |
| `theater` prop | `:54`、`:251` | `theater` Screen |
| `initialBodyData` prop | `:59`、`:251` | `body` Screen |
| `shiyingOpenRequest` / `onShiyingOpenRequestConsumed` prop | `:60–61`、`:252` | `shiying` Screen |
| `onBodyNightChange` prop + effect | `:62`、`:252`、`:285–288` | `body` Screen |
| `useWithYouFeaturePreference` | `:10`、`:282` | 视 §5.3 决定 |
| `visitedFeatures` + `featureStyle` | `:290–292` | 删除（路由天然隔离） |
| `shiyingOpenRequest` effect | `:294–298` | 删除 |
| 抽屉里的 body / theater / shiying 三项 | `:1150–1162`、`:1171–1183`、`:1184–1196` | 删除 |
| 死代码 `headerTextStyle` | `:257–260`、`:49` | 删除 |
| `getOverlayTextStyle` import | `:49` | 若抽屉项全删则可删 |

**保留但需要改造**：

- 功能抽屉 Modal（`:1116–1219`）：如果 `anniversary` / `phone` 也迁出，抽屉会只剩「首页 / 聊天」两个快捷项（`:1127–1148`），此时**建议整个 Modal 删除**，`AppHeader` 的 `variant="menu"`（`:669`）改为 `variant="back"` + `onNavigateBack={() => navigate('home')}`。这会改变 `audit-header-variants.mjs` 的判定，**需要确认**（见 §5.6）。
- 抽屉相关样式（`:1236–1332`，约 97 行）：随 Modal 一起去留。

### 3.4 `ScreenName` / `App.tsx` / `entries.ts`

**`app/src/types/navigation.ts`**（`:1–38`）：在 `| 'period'`（`:11`）附近追加三个字面量。**不重命名、不删除任何现有路由**（`NAVIGATION_REDESIGN.md` §3 铁律）。

```
| 'period'
| 'body'        // 新增
| 'theater'     // 新增
| 'shiying'     // 新增
```

**`app/App.tsx`**：

| 位置 | 改动 |
|---|---|
| `:59` 附近 | 新增三个 Screen import |
| `:485–487` | 三个 state 保留；`periodBodyNight` 语义改为 body 夜间 |
| `:590` | `usesSkySurface` 是否包含三个新路由 —— **待所有者决定**（§5.4） |
| `:702` | 守卫条件 `screenRef.current === 'period'` → `'theater'` |
| `:718–728` | `navigate('period')` → `navigate('shiying')`；`:726` 守卫条件 → `'theater'` |
| `:733–736` | `navigate('period')` → `navigate('body')` |
| `:1807` | 状态栏判断改为 body 夜间 |
| `:1893–1905` | `period` 分支只留 `backgroundReadability` / `backgroundSettings` / `navigate` / `skyTheme`；新增三个渲染分支 |
| `:1995–1999` | 不改（`onOpenBodyData` 内部目标已变） |

**`app/src/navigation/entries.ts`**：

| 位置 | 改动 |
|---|---|
| `:48` | `HOME_ENTRIES` 的「与你」入口 —— 视 N2 结果（N2 已把首页改成四区外壳） |
| `:57–95` | `SUB_PAGES` 必须为三个新 `ScreenName` 各加一行，否则 `Record<ScreenName, ScreenName[]>` 类型报错 |
| `:58` | `home` 的下游按最终入口结构重算 |
| `:67` | `period` 的下游重算（`phone-manager` 边会随 `phone` 归属变化） |
| `:79–84` | 6 个 AI 设置分区的下游按 `phone` 归属重算 |
| `:90–92` | `body-signal*` 的上游 `'period'` → `'body'` |
| `:14–35` | 统计注释整段替换为 `nav-graph.cjs` 的新输出（路由数 37 → 40） |

### 3.5 共享状态是否需要提升

| 状态 | 现状位置 | 结论 |
|---|---|---|
| `activeFeature` / `visitedFeatures` / `featureDrawerVisible` | `PeriodScreen` 内 | **不需要提升**。它们是分区切换机制本身，路由化后自然消失 |
| `theater` 控制器 | 已在 App（`App.tsx:680`） | 不动 |
| `bodyDataDestination` | 已在 App（`App.tsx:485`） | 不动，只改目标路由 |
| `shiyingOpenRequest` | 已在 App（`App.tsx:487`） | 不动，只改目标路由 |
| `periodBodyNight` | 已在 App（`App.tsx:486`） | 不动，只改语义与驱动方 |
| 身体数据 ↔ 剧场 | **无共享**（§1.4 已核查） | 不需要提升 |
| 身体数据 ↔ 拾影 | **无共享**（§1.4 已核查） | 不需要提升 |
| 经期 ↔ 身体数据 | **无共享**（`PeriodScreen` 的经期状态与 `BodyDataFeature` 的状态互不引用） | 不需要提升 |

**结论**：**没有任何业务状态需要提升到上层**。这是本方案里风险最低的部分。

### 3.6 同步键是否需要新增

**不需要新增。** 理由（逐条）：

1. 拆分只改「哪个 Screen 渲染哪个 feature 组件」，不改数据落点：四个对象的库（`junluo-period.db` / `junluo-body-signal.db` / `junluo-theater.db` / `junluo-shiying.db`）与表结构全部不变。
2. 三个同步域已经存在且覆盖三个对象（`syncDomainCatalogBase.ts:496` theater、`:547` period、`:566` body-signal）。
3. 拾影没有同步域是**既有事实**（`app/src/sync/**` 对 `shiying` 零匹配），不是 N4 引入的。
4. `syncTechnicalReset.ts:137`、`:165` 按 `databaseId` / `databaseName` 声明，与路由名无关。
5. `NAVIGATION_REDESIGN.md` §5「不做的事」已写明「不动数据层：仓储层改造是另一条线，不与导航重组并行」。

**如果未来确实要新增同步键**（例如让拾影进同步），那是独立任务，迁移方式应是：新增 `shiying.*` adapterId + 域内 outbox 表 + `syncTechnicalReset` 清单项 + 备份清单已含 `junluo-shiying.db`（`backupFormatValidation.ts:38`），并需要一次 bootstrap。**N4 不做这件事。**

---

## 4. 分步实施与回退

原则：每一步都能独立 `npm run check` + `node app/tools/nav-graph.cjs` + 截图验证，且都能用 `git revert` 单步回退。

### S0 基线（零代码改动）

- **改的文件**：无。
- **验收**：记录 `npm run check` 输出、`node app/tools/nav-graph.cjs` 输出（37 路由 / 105 边）、`npm run test:public` 29/29、全量 eval 42/42；给 `period` 页 6 个分区各拍一张截图存档。
- **风险**：无。
- **回退**：无。

### S1 新增三个路由与空壳 Screen（只加不改）

- **改的文件**：
  - `app/src/types/navigation.ts`（+3 个 `ScreenName`）
  - `app/App.tsx`（+3 个 import、+3 个渲染分支、`:590` 按决定调整）
  - `app/src/navigation/entries.ts`（`SUB_PAGES` +3 行）
  - 新增 `app/src/screens/BodyScreen.tsx` / `TheaterScreen.tsx` / `ShiyingScreen.tsx`（薄壳：只包 `BackgroundSurface` + 对应 feature）
  - `app/scripts/audit-page-surfaces.mjs`（若新 Screen 用天空表面 → 登记 `EXCEPTIONS`；否则用 `colors.pageNight`）
  - `app/scripts/verify-release-config.mjs`（`:343–365` 清单加三个文件）
- **验收**：
  - `npm run typecheck` 通过（`SUB_PAGES` 是 `Record<ScreenName, …>`，漏加会报错）
  - `node app/tools/nav-graph.cjs`：路由 37 → 40，三个新路由可达
  - `npm run check` 通过（重点：`audit:surfaces`、`audit:headers`）
  - 三个新路由各一张截图，与 `period` 内对应分区逐屏对比应一致
  - **回归**：`period` 页 6 个分区行为完全不变（这一步还没动 `PeriodScreen`）
- **风险**：中低。风险点是 `audit-page-surfaces.mjs` 的 gating 行为（§2.9）与 `raw-color-baseline.json` 计数（新文件若出现基线外原色 → 违规）。
- **回退**：`git revert` 单个 commit。

### S2 从 `PeriodScreen` 移除三个分区

- **改的文件**：
  - `app/src/screens/PeriodScreen.tsx`：删 `:652–654`、`:1096–1098`、`:1099–1107` 三个挂载块；删 `:1150–1162`、`:1171–1183`、`:1184–1196` 三个抽屉项；删 `:54`、`:59–62` 对应 prop 与 `:285–288`、`:294–298` 两个 effect；删 `:257–260` 死代码；改 `useWithYouFeaturePreference` 调用（`:282`）
  - `app/src/period/withYouFeaturePreference.ts`：按 §5.3 决定处理 `WithYouFeature` 联合（`:9`）与 `isWithYouFeature`（`:13–16`）
  - `app/src/navigation/entries.ts`：重算 `SUB_PAGES.period`
- **验收**：
  - `period` 页截图：只剩 `diary`（+ 按 §5.1 决定的 `anniversary` / `phone`）
  - 抽屉截图：项数按预期减少
  - `nav-graph.cjs`：`period` 的下游边减少
  - `npm run check` 通过
- **风险**：中。`WithYouFeature` 联合类型与 `isWithYouFeature` 的收窄会影响 `AiSettingsScreen.tsx:783`（它直接调 `saveWithYouFeaturePreference('phone')`）。
- **回退**：单步 revert。

### S3 改跳转目标与离开守卫（**最高风险**）

- **改的文件**：
  - `app/App.tsx:702`（剧场离开守卫条件）
  - `app/App.tsx:718–728`（拾荧通知目标 + 守卫条件）
  - `app/App.tsx:733–736`（`openBodyData` 目标）
  - `app/App.tsx:1807`（状态栏）
  - `app/src/screens/BodySignalActivityScreen.tsx:12`
  - `app/src/screens/BodySignalSleepScreen.tsx:18`
  - `app/src/bodySignal/BodyDataFeature.tsx:83`
  - `app/src/bodySignal/BodySignalActivityView.tsx:74`
  - `app/src/shiying/ShiyingFeature.tsx`（`active` 语义不变，但来源变）
  - `app/src/navigation/entries.ts:79–84`、`:90–92`
- **验收**（这一步步**必须**真机或 eval，不能只靠 `npm run check`）：
  - 拾荧通知点击 → 落在 `shiying` 路由，且 `featureVisible` 生效（前台不重复进通知栏，`shiyingNotificationPolicy.ts:60`）
  - 在 `theater` 有未保存设定时点返回 → 仍弹离开确认（`App.tsx:702` 守卫）
  - 在 `theater` 时点拾荧通知 → 先弹剧场离开确认（`App.tsx:726`）
  - `body-signal` / `body-signal-activity` / `body-signal-sleep` 三个路由的返回 → 落在 `body` 且保留 `initialDestination`（`App.tsx:1995–1999`）
  - 状态栏：进入 `body` 时变 light，离开后恢复
  - `nav-graph.cjs`：`body-signal*` 上游变为 `body`；三个新路由的下游边正确
- **风险**：**最高**。理由：
  1. `App.tsx:702` 与 `:726` 是**导航语义守卫**，不是渲染分支。`theater.requestLeave` 依赖 `visible.current`（`useTheaterFeature.ts:84–88`），而 `visible` 由 `TheaterFeature.tsx:56–58` 的 `controller.setVisible(active)` 设置。路由化后 `active` 的来源变了，守卫条件必须同步从 `'period'` 改成 `'theater'`；漏改的后果是「离开剧场不弹确认」，**没有任何静态检查能发现**。
  2. `App.tsx:725` 的注释已经点明这个坑：「A period-to-period destination would otherwise bypass the existing theater leave guard」。拆分后 `shiying` 与 `theater` 是**不同路由**，这个 bypass 场景从「不存在」变成「存在」，守卫必须覆盖。
  3. `shiyingOpenRequest` 的消费链（`App.tsx:729–731` → `PeriodScreen.tsx:294–298` → `ShiyingFeature.tsx:213–221`）跨三层，路由化后中间层消失，需要重新确认 `consumedRequest` ref（`ShiyingFeature.tsx:202`）不会重复消费或漏消费。
  4. `setShiyingNotificationFeatureVisible`（`ShiyingFeature.tsx:209–212` → `shiyingNotifications.ts:139–142` → `shiyingNotificationPolicy.ts:27–29`）是模块级单例，`active` 语义变化会影响通知栏去重。
- **回退**：单步 revert，但**必须**先 revert S3 再 revert S2（S2 依赖 S3 的目标路由存在）。

### S4 `anniversary` / `phone` 归属（依赖所有者决定）

- **改的文件**：取决于 §5.1 的决定。可能的两种形态：
  - **形态 A（留在 `period`）**：不改代码，S2 结束时 `period` 保留 `diary` + `anniversary` + `phone` 三个分区。
  - **形态 B（各自成路由）**：新增 `anniversary` / `phone` 两个 `ScreenName`（路由数 → 42），`App.tsx` +2 渲染分支，`entries.ts` +2 行；`AiSettingsScreen.tsx:783`、`:788` 改为 `navigate('phone')`；`PhoneRestrictionFeature.tsx:73` 的 `navigate('home')` 保持不变。
- **验收**：`AiSettingsScreen` 的「交出手机」入口（6 个分区共用，`App.tsx:1965–1969`）落在正确路由；`nav-graph.cjs` 的 `phone-manager` 上游正确。
- **风险**：中。形态 B 会让 `entries.ts:79–84` 的 6 个 AI 设置分区的下游同时变化。
- **回退**：单步 revert。

### S5 入口与文案

- **改的文件**：
  - `app/src/screens/HomeScreen.tsx:112`（`{ label: '与你', target: 'period' }`）—— 视 N2 结果
  - `app/src/navigation/entries.ts:48`（`HOME_ENTRIES`）
  - `app/src/navigation/entries.ts:14–35`（统计注释）
  - `app/scripts/audit-subtitles.mjs:21`（若要给三个新路由登记副标题）
  - `app/scripts/audit-day-night.mjs:83–84`、`:228`、`:240`（新增页面规则）
  - `app/scripts/audit-selection.mjs:46`（`activeBadge` 落在哪个文件）
- **验收**：首页 / 生活区截图；三个新路由的标题与副标题截图；`nav-graph.cjs` 40（或 42）个路由全部可达；抽屉目标数符合预期。
- **风险**：低（纯文案与入口）。但 `NAVIGATION_REDESIGN.md` §5 写明「不改文案含义：只调整分组与位置」，所以**不能顺手改标题文字**。
- **回退**：单步 revert。

### S6 基线收紧与全量回归

- **改的文件**：
  - `app/scripts/raw-color-baseline.json`（`PeriodScreen` 57 → 新值；三个新 Screen 各一行）
  - `app/scripts/storage-access-baseline.json`（`withYouFeaturePreference.ts:3`、`useTheaterFeature.ts:2` 按实际调整；新 Screen 若不碰存储则**不加**）
  - `app/src/theme/NAVIGATION_REDESIGN.md`（更新 §3 路由表、§4 N4 状态）
  - `app/src/theme/ARCHITECTURE_REVIEW.md:36`、`:44`（若引用了旧数字）
- **验收**：`npm run check` 全绿；`npm run test:public` 29/29；全量 eval 42/42；重拍受影响屏幕与基线 3.0/3.1 逐屏对比（未复核的标「未复核」）；重建 APK 覆盖安装到 `192.168.8.107:5555`。
- **风险**：低。
- **回退**：单步 revert。

### 步骤风险排序

| 步骤 | 风险 | 理由 |
|---|---|---|
| **S3** | **最高** | 导航语义守卫 + 通知目标 + 三层 openRequest 消费链；无静态检查覆盖；`App.tsx:725` 注释已预警 bypass 场景 |
| S2 | 中高 | `WithYouFeature` 联合收窄影响 `AiSettingsScreen.tsx:783` |
| S1 | 中 | `audit-page-surfaces.mjs` gating + 原色基线 |
| S4 | 中 | 6 个 AI 设置分区的下游同时变化 |
| S5 / S6 / S0 | 低 | 文案、基线、只读 |

---

## 5. 不确定与需要所有者决定

### 5.1 【必须先决定】`anniversary` 与 `phone` 的归属

代码事实：`PeriodScreen` 有 **6 个**分区（`PeriodScreen.tsx:9` 的 `WithYouFeature` 联合），任务书只给了四个对象。

| 分区 | 组件 | 现有外部入口 | 建议 |
|---|---|---|---|
| `anniversary` 纪念日 | `letters/RelationshipDatesFeature.tsx`（301 行），数据在 `letterStore` / `relationshipDateStore` | **只有** `period` 抽屉（`PeriodScreen.tsx:1197–1209`），全仓库无其它 `navigate` | 形态 A：留在 `period`（它属于「生活·记录某类东西」，与往来同源）；或形态 B：独立路由 |
| `phone` 交出手机 | `phoneRestriction/PhoneRestrictionFeature.tsx`（167 行，11 个子页） | `AiSettingsScreen.tsx:783`+`:788`（6 个 AI 设置分区共用） | 形态 B：独立路由（它更像「我的·本机小管家」而非「生活·身体」）；或形态 A：留在 `period` |

**需要拍板**：是否把 `anniversary` / `phone` 也拆成独立路由（路由数 40 → 42），还是留在 `period` 内。

### 5.2 【需要决定】`period` 与 `body` 谁是「生活·身体」枢纽

`NAVIGATION_REDESIGN.md:79` 写 `period` → 生活·身体枢纽，`:80–82` 写 `body-signal*` → 生活·身体分区。拆分后：

- **方案甲**：`body` 做枢纽（身体数据 + 设备设置 + 身体日记入口），`period` 作为兄弟路由。`body-signal*` 的回跳改为 `body`（本方案默认）。
- **方案乙**：`period` 继续做枢纽，`body` 是它的子页。`body-signal*` 回跳仍为 `period`。

本方案按**方案甲**写（因为 `openBodyData` 的语义就是「回到身体数据」，`App.tsx:733–736`）。**需要拍板**。

### 5.3 【需要决定】`junluo.withYou.lastFeature` 怎么处理

现状（`withYouFeaturePreference.ts`）：记住上次停留在哪个分区，供下次进入 `period` 时恢复（`:36–48`）。

拆分后有三种处理：

- **甲**：删除该 key 与整个模块。`AiSettingsScreen.tsx:783` 的 `saveWithYouFeaturePreference('phone')` 改为直接 `navigate`。**最简单**，但会丢失「记住上次分区」的行为（`period` 内若还留 `anniversary` / `phone` 则仍需要）。
- **乙**：保留模块，把 `WithYouFeature` 联合收窄为 `period` 剩余的分区（`:9`、`:13–16`）。
- **丙**：拆成四个 key（每个路由一个），需要迁移旧值。

**需要拍板**。若选甲，需确认「记住上次分区」不是所有者要保留的体验。

### 5.4 【需要决定】三个新路由是否用天空表面

`App.tsx:590` 的 `usesSkySurface` 目前包含 `period`。三个新路由：

- `body`：`BodyDataFeature` 自带**不透明夜空**（`BodyDataFeature.tsx:175` `backgroundColor: colors.pageNight`），`audit-day-night.mjs:240–254` 已登记为「固定夜空、动态天空不可见」。→ **不需要**天空表面。
- `theater`：`TheaterFeature` 无背景声明（`styles.root = { flex: 1 }`，`:75`），依赖外层。`TheaterFullScreen` 用了 `getOverlayTextStyle`（`audit-day-night.mjs:257–264`）。
- `shiying`：`ShiyingFeature` 用 `backgroundReadability` 计算调色板（`:87–146`、`:203`），**强依赖**天空可读性。

**需要拍板**：`theater` / `shiying` 是否进 `usesSkySurface`（决定 `App.tsx:590` 与 `audit-page-surfaces.mjs` 的 `EXCEPTIONS` 登记）。

### 5.5 【未确定】`visitedFeatures` 保持挂载的行为丢失是否可接受

`PeriodScreen.tsx:289–292` 的注释：「Keep visited panels mounted for this With You session: drafts and native scroll offsets survive.」

路由化后离开路由即卸载。**未确定**的是：

- 剧场的草稿是否已在 `theaterDraftSession.ts`（144 行）/ AsyncStorage 持久化 → 未确定（本次未读该文件）。
- 拾影的 `ShiyingEntriesFeature` 约 25 个 `useState`/`useRef`（`ShiyingFeature.tsx:253–322`）卸载后是否都能从 `shiyingStore` 重建 → 未确定。
- `BodyDataFeature` 的 `activitySelection` / `sleepDate`（`:97–98`）卸载后丢失是否可接受 → 未确定。

**需要所有者确认**或由实施者在 S2 前先做一次「卸载后重进」的真机验证。

### 5.6 【未确定】`period` 的功能抽屉 Modal 去留

若 `anniversary` / `phone` 都迁出（§5.1 形态 B），`PeriodScreen` 的抽屉只剩「首页 / 聊天」两个快捷项（`:1127–1148`）。此时：

- 建议删掉整个 Modal（`:1116–1219`）与相关样式（`:1236–1332`，约 97 行），`AppHeader` 的 `variant="menu"`（`:669`）改 `variant="back"`。
- **未确定**：`audit-header-variants.mjs` 是否把 `variant="menu"` 当作必需形态；`AppHeader.tsx` 的 `variant` 联合是否支持当前用法（本次未读 `AppHeader.tsx`）。

**需要实施者在 S5 前先读 `AppHeader.tsx` 与 `audit-header-variants.mjs` 确认。**

### 5.7 【未确定】`audit-day-night.mjs` 的固定页面清单

`audit-day-night.mjs:227–264` 是**固定数组**，不是扫描。新增的 Screen 若使用 `BackgroundSurface` / `getOverlayTextStyle`，不会被自动审计（既不会失败也不会被覆盖）。**是否要把三个新 Screen 加进这个清单，需要所有者决定**（加进去更严格，但也可能引入新的对比度债务）。

### 5.8 【需要决定】S4 与 N3 的顺序

`NAVIGATION_REDESIGN.md:130` 写明「N4 不得与 N2 并行（两者都要改 `App.tsx`）」，且「在 N3 完成后实施」。S4（`anniversary` / `phone` 归属）如果选形态 B，会再动 `App.tsx` 与 `entries.ts`。**建议 S4 与 S1–S3 合并成一批**，避免两次改 `App.tsx` 的渲染分支。**需要拍板**。

### 5.9 【未确定】`App.tsx:186` 的 `APP_SCREEN_DIAGNOSTIC_STAGES` 是否要给新路由加阶段

`App.tsx:186` 是 `Partial<Record<ScreenName, RuntimeWorkloadStage>>`，`:599` 按 `screen` 取。**未确定**现有映射里是否有 `period`（本次未读 `:186–200` 的完整内容）。若 `period` 有诊断阶段，三个新路由是否也要加 → **需要实施者确认**。

### 5.10 【事实澄清】任务书里的两处与代码不符

1. **「`today-timeline` 跳转 `period`」**：`TodayTimelineScreen.tsx` 只有 `navigate('home')`（`:261`），**不跳 `period`**。
2. **「聊天抽屉跳转 `period`」**：`ChatDrawer.tsx` 的 `closeAndNavigate('period')` **已在 N1-a 工作区改动中删除**（`git diff` 确认），当前文件无 `period`。

这两条不需要在 N4 处理。

---

## 附：核查方法（可复现）

```bash
# 路由引用
git grep -n -- "'period'" -- app
# 深链
git grep -n -- "junluo://" -- .
git grep -n -- "CHAT_DEEP_LINK_URL" -- .
# 同步域
git grep -n -- "domain: '(period|theater|shiying|body-signal)'" -- app/src/sync
git grep -n -i -- "shiying" -- app/src/sync        # 预期：无匹配
# 跨功能依赖
git grep -n -iE "bodySignal|body-signal|period|shiying" -- app/src/theater   # 预期：无匹配
git grep -n -iE "bodySignal|body-signal|theater" -- app/src/shiying         # 预期：无匹配
# 导航图与检查
node app/tools/nav-graph.cjs
npm run check
```
