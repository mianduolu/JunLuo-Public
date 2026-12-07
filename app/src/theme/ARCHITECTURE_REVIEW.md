# 架构调查：九个入口的下游、可共用依赖与优化路径

本文件基于对当前仓库（分支 `optimization/phase-1`，HEAD 为矢量化提交之后）的静态统计。
统计脚本：`app/tools/nav-graph.cjs`、`app/tools/arch-metrics.cjs`，可重复运行。

## 一、规模基线

| 指标 | 数值 |
|---|---|
| `src` 下源文件 | 1993 |
| 总行数 | 485,519 |
| 声明路由（`ScreenName`） | 37 |
| 超过 1000 行的文件 | 68 个（合计 112,670 行） |
| 页面内 `Feature / Section / Panel / Card` 组件 | 55 |

结论：**路由只有 37 个，但代码主体在页面内**。九个入口的下游不是"很多页面"，而是"少数页面里塞了很多功能"。

## 二、九个入口的下游

静态图能识别 28/37 个路由，缺失的部分来自"通过 props 传函数"和"抽屉里用 `closeAndNavigate`"，图上看不到。下表把已知缺口补上。

> **2026-12-08 更正**：W1-b 修正了导航图（识别包装函数、prop 链、常量表），现在 37/37 全映射，直接跳转边 106 条。结论与下表不同：
> - 六个入口（往来、记忆、与你、记账、日程、共读、聊天）**都能到达 33 个路由**，深度 4–5。
> - **专注、现在该做是叶子页**，只能返回首页。
> - **没有任何路由是某个入口独有的**；34 个有下游的路由全部被 ≥2 个入口共享。
> - 聊天抽屉（9 个目标）与设置页（18 个目标）是两个事实上的枢纽。
>
> 也就是说，当前导航是"两个枢纽 + 全互通"，不是树形。下表"独有下游"一列已失效，保留原文仅作对照。
>
> 存储口径同样更正：348 是"提及存储关键字"的文件数；实际发起读写的口径是 **399 个文件 / 3191 次访问**（AsyncStorage 1221、SQLite 1970），其中 63 个文件通过注入的数据库句柄执行 SQL，原口径漏掉。详见 `STORAGE_MAP.md`。

| 入口 | 直达路由 | 图上可达路由 | 独有的下游 | 页内子功能（按代码与截图估算） |
|---|---|---|---|---|
| 往来 `letter` | letter | 7 | 无 | 全部动态、筛选、标签、发布、待确认记忆、草稿箱 ≈ 6 |
| 记忆 `memory` | memory | 10 | `memory-pending` | 五个分区（日历/钉住/活跃/全部/时间轴）、语义搜索、近况、认识、待确认、清理重复 ≈ 10 |
| 与你 `period` | period | 10 | `body-signal`、`body-signal-activity`、`phone-manager` | 身体数据、身体信号、经期、剧场（10 个面板）、拾影（4 个 feature）≈ 18 |
| 记账 `expense` | expense | 7 | 无 | 账本、小金库、收支、分类占比、手动记账、计划卡 ≈ 6 |
| 日程 `schedule` | schedule | 0（图上漏） | 无 | 四象限、清单、模板、习惯、任务编辑、选择弹层、提醒 ≈ 8 |
| 共读 `co-reading` | co-reading | 6 | 无 | 书架、节目单、阅读器、共读、导出 ≈ 5 |
| 专注 `focus` | focus | 6 | 无 | 计时、标签、历史、总结 ≈ 4 |
| 现在该做 `today-timeline` | today-timeline | 6 | 无 | 时间轴、刷新、日期切换 ≈ 3 |
| 聊天 `chat` | chat | 0（图上漏；抽屉直连 9 个目标） | `favorites` | 消息、抽屉、收藏、搜索、记忆整理、工具回执、语音 ≈ 7 |

补充：聊天抽屉实际直连 `ai-settings`、`memory-current-states`、`memory-understandings`、`letter`、`period`、`schedule`、`favorites`、`memory`、`home` 九个目标。

**共同下游（多个入口都能到达）**：`settings`、`chat`、`assistant-diary`、`focus`、`today-timeline`、`co-reading`、`letter`。这意味着"设置""日记""专注"等页面是全应用的中转站，它们的头部与卡片被所有入口共享，改一处影响全局——这也是前面视觉统一改动必须谨慎的原因。

## 三、可共用的依赖（重复实现统计）

| 重复项 | 文件数 | 说明 |
|---|---|---|
| 自定义 `chip` 样式 | 13 | 每处各写宽高、圆角、选中色；D1 的颜色统一只能逐个文件改 |
| 自定义 `segment` 样式 | 11 | 同上，选中条/选中块各写一套 |
| 直接使用 `<Modal>` | 59 | 没有统一的面板原语，入场动效因此缺席（195 处状态切换里大部分是直接显隐） |
| 日期/时间选择器 | 9 | 各自实现滚轮、日历、星期选择 |
| 直接使用 `<Switch>` | 21 | 开关颜色散落，D2 的"开关统一绿色"只能逐处替换 |
| 直接接触存储（sqlite / RKStorage / AsyncStorage） | 348 | 约占全部文件的 17%，没有仓储层 |
| 直接调用模型接口 | 29 | 适配是否统一需要单独核查 |
| 页面内空态实现 | 多处 | 28 的云团空态是参考，其它页各自写 |

## 四、结构性风险

1. **`src/sync/` 是一个 494 个文件的扁平目录，共 138,779 行，占全项目 28%。**
   命名靠前缀区分（`syncMemoryRecords*`、`syncAssistantLifeState*`、`syncReadingWorkspace*`），没有子目录。这是当前最大的结构问题：任何同步相关改动都要在一个 500 文件的目录里定位。
2. **五个巨型文件**：`memoryStore.ts` 4030 行、`MemoryScreen.tsx` 3459、`ExpenseScreen.tsx` 3415、`chatReplyRuntime.ts` 2960、`continuityLedger.ts` 2928。它们同时承担状态、查询、渲染与格式化。
3. **存储访问分散**：348 个文件直接读写存储，导致"数据从哪里来"无法从页面代码判断，也让迁移、备份、同步的边界模糊。
4. **设计一致性靠人工**：chip/segment/switch/modal 各自实现，导致颜色、对比度、动效需要逐文件修（P6–P11 的工作量正好证明了这一点）。

## 五、优化建议（按收益排序）

### P-1 设计系统原语（收益最高，直接减少重复）
新建 `src/ui/`：
- `Chip`、`Segment`、`Toggle`、`Sheet`（统一入场/出场动效）、`DatePicker`、`EmptyState`、`ListRow`。
- 每个原语内部使用已有的 `colors` / `readableOn` / `motion` token，**禁止页面再写自己的 chip/segment 样式**。
- 预期：13 + 11 + 21 + 59 + 9 处重复实现收敛到 7 个组件；后续颜色/动效改动一次生效。
- 迁移顺序：先 23 共读、19 记忆、12 工具包（样式最接近），再逐步替换。

### P-2 数据仓储层
- 新建 `src/data/`，按领域提供 `memoryRepo`、`chatRepo`、`scheduleRepo`、`expenseRepo`、`bodyRepo`。
- 页面只调用仓储方法，不直接引用 `expo-sqlite` / `RKStorage` / `AsyncStorage`。
- 用 `audit-storage-access.mjs` 拦住新页面直接访问存储。
- 预期：348 个接触点降到 20 个以内；备份/同步/迁移只需改仓储层。

### P-3 拆分 `src/sync/`
- 按领域分成 `sync/life/`、`sync/memory/`、`sync/reading/`、`sync/relay/`、`sync/objects/`。
- 把 merge/apply 逻辑抽成纯函数模块（输入输出明确），可单测。
- 优先处理 5 个最大的文件（`syncAssistantLifeState` 94KB、`syncAssistantLifeStateMerge` 70KB、`syncReadingWorkspace` 54KB、`syncRelayClient` 53KB、`syncAndroidManualSync` 48KB）。

### P-4 拆分巨型页面
- `MemoryScreen`、`ExpenseScreen` 改为"容器 + 分区组件"，沿用已有的 55 个 `Feature/Section` 模式。
- 目标：单文件不超过 800 行。

### P-5 入口注册表（单一事实来源）
- 新建 `src/navigation/entries.ts`，用数据描述九个入口：`label`、`icon`（向量组件）、`target`、`subPages`。
- 首页网格、导航审计、文档生成都从这份数据读取，避免"9 个入口"这类数字在代码与文档之间对不上。

### P-6 动效共享时钟
- 已在 `MOTION_DESIGN.md` 第三节确定：一个页面一个时钟驱动多个元素，禁止每元素一个 `withRepeat`。
- 进一步可把时钟提到 `MotionContext`，跨页面复用，减少重复注册。

## 六、建议执行顺序

| 阶段 | 内容 | 依赖 | 风险 |
|---|---|---|---|
| 1 | `src/ui/` 七个原语 + 三个页面试点 | 无 | 中（视觉回归，有截图基线可对比） |
| 2 | 入口注册表 `entries.ts` | 无 | 低 |
| 3 | 数据仓储层（先 memory、chat 两个域） | 无 | 高（涉及数据读写，必须先补测试） |
| 4 | `src/sync/` 目录化 | 仓储层之后 | 中 |
| 5 | 巨型页面拆分 | 原语完成之后 | 中 |

## 七、本次未验证的部分

- 九个入口的"页内子功能"数量是按文件结构、截图与代码入口估算的，不是逐一点击统计；误差约 ±2。
- 静态导航图漏掉了通过 props 与 `closeAndNavigate` 传递的跳转，日程与聊天显示为 0 就是证据。
- "直接调用模型接口的 29 个文件"是否真的重复实现，需要读代码确认，本次只做了计数。
