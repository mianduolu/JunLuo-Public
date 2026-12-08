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
| 导入 `src/ui` 的页面 | 1 | **17** |
| 自定义 `chip` | 13 | **3** |
| 自定义 `segment` | 11 | **3** |
| `src/sync/` 扁平文件 | 504 | **1** |
| `src/sync/` 子目录 | 0 | **7**（life / memory / reading / relay / objects / schedule / misc，misc 下再分 45 个域目录） |
| 接触存储的文件 | 348 | **345**（拆分 memoryStore 后 SQL 摊到 8 个模块，属纯搬移副作用） |
| 存储访问审计（文件 / 次数） | 399 / 3191 | **399 / 3168** |
| 超过 1000 行的文件 | 68 | **67** |

### 已完成：设计系统接入（17 个页面，chip / segment 各降到 3）

- 13 个自定义 `chip` 文件 → 取代 10 个，剩 3 个是"非交互状态标"（相机观察历史、结构化结果、礼物样式表）。
- 11 个自定义 `segment` 文件 → 取代 8 个，剩 3 个是"阅读段状态标 / 鱼身几何 / 文本分段数据"。
- 导入 `src/ui` 原语的页面：**1 → 17**。
- 新增 `audit:ui-adoption` + 基线：自定义样式数量与文件集只许降，回升即失败。

### 已完成：巨型文件拆分（memoryStore 4030 → 176 行）

- `memoryStore.ts` 拆成 `memory/store/` 下 12 个模块：types / shared / database / query / mutation / state / ledger / comments / feedback / graph / maintenance / search。
- **对外 141 个导出名完全不变**，调用方零改动；模块依赖为无环 DAG。
- 超千行文件：**68 → 67**。
- 代价：SQL 从 1 个文件摊到 8 个，接触存储的文件数 340 → 345、访问次数 3163 → 3168（纯搬移副作用，不是新增访问）。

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

