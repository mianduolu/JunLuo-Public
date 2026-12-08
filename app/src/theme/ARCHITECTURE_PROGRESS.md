# 架构改造进度（ARCHITECTURE_PROGRESS）

目标：把"靠人工执行的设计规范"变成"靠组件、审计与结构执行"，并把三处结构性债务清掉。
度量工具：`app/tools/arch-progress.cjs`、`app/tools/arch-metrics.cjs`（均可重复运行）。

## 一、基线（2026-12-08，改造前）

| 指标 | 数值 | 含义 |
|---|---|---|
| 源文件 | 2017 | — |
| 导入 `src/ui` 原语的页面 | **1** | 原语存在但几乎没人用 |
| `src/ui` 之外自定义 `chip` 样式 | **13** | 颜色/选中态各写一套 |
| `src/ui` 之外自定义 `segment` 样式 | **11** | 同上 |
| 直接使用 `<Modal>` | **60** | 无统一面板原语 |
| 直接使用 `<Switch>` | **22** | 开关颜色散落 |
| 日期/时间选择实现 | **9** | 各自实现滚轮与日历 |
| `src/sync/` 扁平文件 | **504**（0 子目录，138,779 行，占 28%） | 靠文件名前缀分域 |
| 直接接触存储的文件 | **348** | 无仓储层 |
| 超过 1000 行的文件 | **68** | 复杂度集中 |

## 二、目标（本轮）

| 指标 | 目标 | 理由 |
|---|---|---|
| 导入 `src/ui` 的页面 | ≥ 8 | 让规范由组件执行 |
| 自定义 `chip` 样式 | ≤ 3 | 只允许极少数特例 |
| 自定义 `segment` 样式 | ≤ 4 | 同上 |
| `src/sync/` 扁平文件 | ≤ 40，子目录 ≥ 5 | 按领域分层 |
| 直接接触存储的文件 | ≤ 320（先做 expense / settings） | 仓储层起步 |
| 审计 | 新增 `audit:ui-adoption`，接入 check | 数量不得回升 |

## 三、执行波次

| 包 | 范围 | 状态 |
|---|---|---|
| UI-1/2/3 | 用 `Chip` / `Segment` / `Toggle` 替换页面自定义样式 + 新增采纳审计 | 进行中 |
| SYNC-1/2 | `src/sync/` 拆成 life / memory / reading / relay / objects / schedule / misc | 进行中 |
| DATA-1/2 | 新建 `src/data/`，迁移 expense 与 settings 域，下调存储基线 | 进行中 |

## 四、验收方式

1. `npm run check` 全绿（含新增 `audit:ui-adoption`）。
2. 全量 eval 42/42、`npm run test:public` 29/29。
3. `node app/tools/arch-progress.cjs` 的指标相对基线下降，并记录在本文第五节。
4. 结构改动以"重命名"为主：`git diff -w --stat` 与 `git diff --stat` 行数接近。

## 五、结果（待各包回报后填写）

| 指标 | 基线 | 现状 |
|---|---|---|
| 导入 `src/ui` 原语的页面 | 1 | **33** |
| 自定义 `chip` | 13 | **3** |
| 自定义 `segment` | 11 | **3** |
| 直接使用 `<Switch>`（`src/ui` 外） | 22 | **0** |
| 独立的日期/时间选择实现 | 9 | **6**（4 处因区间/清除/归属日语义保留，1 处为富选择实现） |
| `src/sync/` 扁平文件 | 504 | **1** |
| `src/sync/` 子目录 | 0 | **7**（life / memory / reading / relay / objects / schedule / misc，misc 下再分 45 个域目录） |
| 接触存储的文件 | 348 | **344** |
| 仓储/同步层之外仍直接访问存储 | —（新指标） | **188** |
| 存储访问审计（文件 / 次数） | 399 / 3191 | **398 / 3146** |
| 超过 1000 行的文件 | 68 | **65** |

### 已完成：设计系统接入（17 个页面，chip / segment 各降到 3）

- 13 个自定义 `chip` 文件 → 取代 10 个，剩 3 个是"非交互状态标"（相机观察历史、结构化结果、礼物样式表）。
- 11 个自定义 `segment` 文件 → 取代 8 个，剩 3 个是"阅读段状态标 / 鱼身几何 / 文本分段数据"。
- 导入 `src/ui` 原语的页面：**1 → 17**。
- 新增 `audit:ui-adoption` + 基线：自定义样式数量与文件集只许降，回升即失败。

### 已完成：巨型文件拆分（memoryStore 4030 → 176 行；ExpenseScreen 3430 → 124 行）

- `memoryStore.ts` 拆成 `memory/store/` 下 12 个模块，**对外 141 个导出名完全不变**。
- `ExpenseScreen.tsx` 拆成 `screens/expense/` 下 29 个文件（最大 549 行），容器只留骨架与两个控制器组合。
- 超千行文件：**68 → 65**。

## 六、目的达成情况（可核对）

| 原始目的 | 判定依据 | 证据 |
|---|---|---|
| 设计规范由组件执行，而非逐文件手改 | 改一次选中色只需改 `src/ui/Chip.tsx` 与 `Segment.tsx`；页面不再持有该样式 | 自定义 chip/segment 从 13/11 降到 3/3，且 `audit:ui-adoption` 冻结数量 |
| 结构可定位 | `src/sync` 从 504 个平铺文件变为 7 个领域目录（misc 内再分 44 域） | `syncFlatFiles = 1`，`syncSubdirs = 7` |
| 数据边界清晰 | expense / tools / 偏好 / reading 四个域接入 `src/data`；页面调用不变 | 仓储/同步层之外直接碰存储的文件 **188**；`audit:storage-access` 冻结 |
| 复杂度可控 | 两个最大文件已拆；容器均 ≤ 200 行 | 超千行文件 **68 → 65**；`memoryStore` 190 行、`ExpenseScreen` 124 行 |
| 改动不再牵一发动全身 | 三次领域迁移都保持对外 API 不变，页面零改动 | expense/wallet store、reading store 均改为 repo 转发 |

## 七、剩余债务（下一轮）

| 项 | 现状 | 目标 |
|---|---|---|
| 超千行文件 | 65 | 继续拆 `MemoryScreen`(3459)、`AiSettingsScreen`(2694)、`ChatScreen`(2640)、`FocusScreen`(2633)、`ScheduleScreen`(2391)、`BodySignalScreen`(2381) |
| 仓储/同步层外直接存储 | 188 个文件 | 逐域迁移至 ≤ 50 |
| 直接使用 `<Modal>` | 60 个文件 | 收敛到 `Sheet` 原语 |
| 自定义空态 | 42 个文件命中「还没有/暂无」式空态（含内联文本，需逐文件甄别完整空态） | 收敛到 `EmptyState` 原语（礼物柜已首个接入） |

### UI-12 收尾：原语接入闸门闭环（2026-12-09）

- **chip / segment**：礼物柜过滤 chip → `Chip`（选中 = 珊瑚填充，统一语言）；相机只读徽标 ×2、开屏装饰分段、状态迁移数据字段、阅读分段状态行 ×5 共 10 处登记进 `audit-ui-adoption.mjs` 的 `ALLOWED` 表（附理由 + STALE 清理提示，与 `audit-chip-wrap.mjs` 同模式）。基线锁定 **chip 0/0、segment 0/0**。
- **switch**：已收敛到 `Toggle`，**0**（原表记 22 为陈旧值）。
- **picker**：富选择（范围/提醒/重复/农历）集中 `DateTimePickerSheet` 一处，简单日期直走 `DatePicker` 原语；**6 个文件**（包装器 + 5 调用点），基线锁定。
- **CharacterButton**：HOME-8 手绘矢量图标接管首页四区（所有者批准方向），使用量 **1 → 0**，基线锁定；原语保留供 §4.11 入口/空态/抽屉场景。
- **EmptyState**：礼物柜空态首个接入（GiftIcon 插画 + Breathing/SparkleField 环境动效），使用量 **0 → 1**。
- **设备端实证**（f37731a3，2026-12-09）：过滤行实际标签为 全部 / 我送的 / 她送的（另有「准备中」独立开关）；选中 = 珊瑚 #FF9A8B 填充，「全部」→「我送的」切换时珊瑚带从 x=55..226 移至 x=246..455（36dp pill；旧样式为白底 + 2dp 珊瑚描边，像素探针证实为填充迁移）；空态渲染「柜子里还没有礼物。」（GiftIcon 插画 + 环境动效）。


### 已完成：仓储层起步（expense + tools 域）

- `src/data/` 新建：`expenseRepo`、`settingsRepo`、`storageKeys`、`codec`、`index`。
- `expense` 域：**2 文件 / 56 次 → 0 文件 / 0 次**（数据库句柄归 `data/expenseRepo.ts`）。
- 三个工具 store（browser / workflow / permissions）：各 5 / 4 / 4 次 → 0；改由 `settingsRepo` 统一 1 次。
- 对外 API 未变：`expenseStore` / `walletStore` 变为 `export * from '../data/expenseRepo'` 的兼容层，页面与同步代码无需改动。
- 基线下调并已提交（`e01d183`），`audit:storage-access` 通过。

### 待续

- settings 域不在 `src/settings/**`，实际散在 `backgrounds/`、`fonts/`、`weather/`、`utils/weather.ts`，需要下一批收口。
- `settingsRepo.migrate()` 已提供，尚未接入启动装配。
- `expenseRepo.ts` 约 1.9k 行，后续可按 ledger / wallet 拆子模块（同目录内，不影响审计边界）。

