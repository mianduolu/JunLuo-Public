# 存储边界地图（STORAGE_MAP）

本文件是 W1-c 的只读盘点结果：当前代码把数据放在哪里、哪些文件直接读写、哪些是真正的入口、哪些只是散落访问，以及把它们收敛到 `src/data/` 仓储层的拆分与迁移顺序。

- 统计脚本：`app/scripts/audit-storage-access.mjs`（`npm run audit:storage-access`）。
- 基线文件：`app/scripts/storage-access-baseline.json`。
- 重新生成本文第二节的表：`npm run audit:storage-access -- --inventory`。
- 本文件只描述现状与目标，**不包含任何代码改动**；迁移在 W2-d / W3-c 执行。

## 一、口径

"直接接触存储"有两种数法，两者都对，不能混用：

| 口径 | 规则 | 文件数 | 来源 |
|---|---|---|---|
| 提及口径 | 文件里出现 `expo-sqlite` / `openDatabase` / `RKStorage` / `AsyncStorage` | 348 | `tools/arch-metrics.cjs`，即 `ARCHITECTURE_REVIEW.md` 的数字 |
| 访问口径 | 实际发起读写：AsyncStorage / `*StorageBridge` 调用与导入、`expo-sqlite` 导入、`openDatabase`、SQL 执行调用 | 399（3191 次） | `scripts/audit-storage-access.mjs` |

两个集合有 336 个交集：

- 12 个文件只在类型声明、再导出或 key 目录里出现存储字样（如 `sync/index.ts`、`sync/syncDomainCatalog.ts`），不算访问点。
- 63 个文件没有 import 存储模块，却通过**注入的 `SQLiteDatabase` 句柄**执行 SQL（如 `schedule/todoStore.ts`、`memory/memoryProcessingWorker.ts`），或者导入 sync 的 storage bridge。评审的提及口径看不到它们，但它们确实是访问点。

因此本文件用**访问口径 399 个文件 / 3191 次**作为后续迁移的分母；`ARCHITECTURE_REVIEW.md` 的 348 保留为历史基线。源文件总数在并行开发中仍在增长（评审基线 1993），但新增的 UI/导航文件不接触存储，存储文件数由基线单独锁定。

### 数据落点

| 存储 | 数量 | 说明 |
|---|---|---|
| SQLite 数据库 | 11 个领域库 / 13 个库名 | `junluo-memory.db`、`schedule`、`todo`、`expense`、`focus`、`period`、`theater`、`shiying`、`body-signal`、`camera-observation`、`phone-activity`；另有同步库 `junluo-sync.db` 与 `junluo-sync-v2.db` |
| AsyncStorage key | 285 个字面量 | 208 个文件里出现 `junluo.` key；117 个 key 在 2 个以上文件里重复出现 |
| sync storage bridge | 28 个文件（25 个导出实例） | `sync/sync*StorageBridge.ts`；另有 24 个 `*AsyncStoragePort.ts` |
| 域内 outbox 表 | 11 张 | `memory_/todo_/schedule_/expense_/wallet_/focus_/period_/body_signal_/theater_/activity_/…_sync_domain_outbox` |

`junluo-memory.db` 同时承载记忆、礼物（`gift_*`）、白云帖（`baiyun_post_*`）与生活流水；`junluo-expense.db` 同时承载账本与钱包。库与领域不是一对一，这是备份与迁移边界模糊的直接原因。

## 二、按领域统计

由 `npm run audit:storage-access -- --inventory` 生成。角色：页面 `*Screen.tsx` / `src/screens`，组件 `.tsx`，store `*Store.ts` / `*Storage.ts`，适配 `*Schema|Database|Migration|Backup|Apply|Capture|Port|Bridge|Derivation|Probe*`，其余为业务模块。

| 领域 | 文件数 | 访问次数 | AsyncStorage | SQLite | 角色分布 | 访问最多的文件 |
|---|---|---|---|---|---|---|
| memory | 34 | 376 | 26 | 350 | 适配 1 · 模块 28 · 页面 1 · store 4 | memory/memoryStore.ts (108)<br>memory/memoryProcessingWorker.ts (30)<br>memory/memoryIngestionLedger.ts (29) |
| chat | 13 | 119 | 119 | 0 | 模块 6 · store 7 | chat/chatStorage.ts (71)<br>chat/notebookStore.ts (8)<br>chat/heartCorpusStore.ts (6) |
| schedule | 29 | 227 | 33 | 194 | 适配 6 · 模块 6 · 页面 1 · store 16 | schedule/scheduleStore.ts (33)<br>focus/focusStore.ts (22)<br>schedule/scheduleDatabaseSchema.ts (22) |
| expense | 2 | 56 | 0 | 56 | store 2 | expense/walletStore.ts (39)<br>expense/expenseStore.ts (17) |
| bodySignal | 22 | 144 | 18 | 126 | 适配 3 · 模块 5 · store 14 | period/periodStore.ts (18)<br>bodySignal/bodySignalSchema.ts (16)<br>bodySignal/bodySignalStore.ts (15) |
| sync | 157 | 1261 | 600 | 661 | 适配 81 · 模块 68 · store 8 | sync/syncReadingWorkspaceAsyncStoragePort.ts (39)<br>sync/syncMemoryRecordsSqliteApply.ts (33)<br>sync/syncTheaterStorySqlite.ts (32) |
| ai | 55 | 498 | 152 | 346 | 适配 4 · 组件 2 · 模块 27 · store 22 | ai/behavior/continuityLedger.ts (62)<br>shiying/shiyingReviewStore.ts (40)<br>theater/theaterBranchStore.ts (30) |
| tools | 10 | 35 | 35 | 0 | 模块 2 · store 8 | tools/browserStore.ts (5)<br>tools/githubCredentialStore.ts (5)<br>tools/mcpServerStore.ts (5) |
| settings | 4 | 18 | 18 | 0 | 组件 3 · 模块 1 | utils/weather.ts (7)<br>backgrounds/BackgroundPreferences.tsx (5)<br>fonts/FontPreferences.tsx (3) |
| other | 73 | 457 | 220 | 237 | 适配 1 · 模块 54 · store 18 | camera/cameraObservationStore.ts (31)<br>reading/readingStore.ts (21)<br>gifts/giftDeletion.ts (20) |
| **合计** | **399** | **3191** | **1221** | **1970** | | |

读数：

- `sync` 一个域占 **39.5%** 的访问（157 文件 / 1261 次）。它既是消费者，也是现状里最大的单点。
- 真正的页面只有 2 个（`memory/TogetherWalkedScreen.tsx`、`screens/TodaySleepScheduleCard.tsx`）直接接触存储，组件 5 个（`AiConfigPreferences`、`BackgroundPreferences`、`FontPreferences`、`WeatherAnimationPreferences`、`TheaterComposer`）。**散落访问主要不在页面，而在领域模块与 store 之外的工具文件里。**
- SQLite 访问（1970）是 AsyncStorage（1221）的 1.6 倍，说明"仓储层"不能只包 AsyncStorage。

### 入口模块（真正的数据读写出入口）

| 领域 | 入口模块 | 承载 |
|---|---|---|
| memory | `memory/memoryStore.ts`（108 次，4030 行） | `junluo-memory.db`；记忆 CRUD、边、评论、时间轴、检索、导入导出、`getMemoryDatabase` |
| chat | `chat/chatStorage.ts`（71 次，2182 行） | AsyncStorage `junluo.chat.*`；会话、消息、草稿、计划卡、图片补丁；并经 `chatStorageSyncBridge` 反向接入同步捕获 |
| schedule | `schedule/scheduleStore.ts`、`todoStore.ts`、`habitStore.ts`、`dayPlanStore.ts`、`goalProgressStore.ts`、`alarmStore.ts`、`focus/focusStore.ts` | `junluo-schedule.db`、`junluo-todo.db`、`junluo-focus.db` |
| expense | `expense/expenseStore.ts`、`walletStore.ts` | `junluo-expense.db`（账本 + 钱包），已接近仓储形态 |
| bodySignal | `bodySignal/bodySignalStore.ts`、`bodySignalSchema.ts`、`bodySignalActivityStore.ts`、`bodySignalSettingsStore.ts`、`period/periodStore.ts` | `junluo-body-signal.db`、`junluo-period.db`；含 `subscribeBodySignalReadingSaved` 订阅 |
| sync | 28 个 `sync/sync*StorageBridge.ts` + 24 个 `*AsyncStoragePort.ts` + `syncMemoryRecordsSqliteApply.ts` 等 SQL apply | 原始 key 捕获、快照、outbox、冲突与恢复 |
| ai | `ai/behavior/continuityLedger.ts`（62 次，2928 行）、`actionBehaviorStore.ts`、`actionChatSemanticStore.ts`、`assistantState.ts`、`persona/stickerLibrary.ts`；`shiying/*`、`theater/*` | 行为账本直接持有 SQL；时影 `junluo-shiying.db`；剧场 `junluo-theater.db` |
| tools | `toolPermissionStore.ts`、`toolAuditStore.ts`、`workflowStore.ts`、`fileToolStore.ts`、`browserStore.ts`、`mcpServerStore.ts`、`githubCredentialStore.ts` | 全部为 AsyncStorage，keys 已带 `junluo.tools.*` 前缀 |
| settings | `utils/weather.ts` 缓存；三个 `*Preferences.tsx` 组件 | 天气缓存、背景、字体、天气动画开关 |
| other | `camera/cameraObservationStore.ts`、`phoneActivity/phoneActivityStore.ts`、`posts/baiyunPostStore.ts`、`reading/readingStore.ts`、`gifts/giftStore.ts`、`voiceCall/*`、`life/*`、`nearbyWorldStore.ts`、`wishPoolStore.ts`、`letters/letterStore.ts` | 各自独立的库或 key 组 |

## 三、重复模式

### 1. 整块 JSON 读改写（120 个文件）

同一个 key 先 `getItem`、`JSON.parse`、改字段、`JSON.stringify`、`setItem`，没有事务也没有版本号。

- `chat/chatStorage.ts:228`、`:260`：sessions 与 activeSession 两个 key 一起读、分别写。
- `reading/readingStore.ts:442`、`:467`：读整库 → 改一本 → 写回整库。
- `utils/weather.ts:111`、`:116`：读缓存、必要时 `removeItem`。

后果：并发写会丢更新；同步只能靠比较整块字符串。

### 2. "读取即解析"三段式（约 99 个文件 getItem 后紧跟 JSON.parse）

```ts
// period/periodReminderSettings.ts:34
const raw = await AsyncStorage.getItem(PERIOD_REMINDER_SETTINGS_KEY);
if (raw) {
  const cleaned = sanitizeRetiredAssistantStorage({ [PERIOD_REMINDER_SETTINGS_KEY]: raw })
    .storage[PERIOD_REMINDER_SETTINGS_KEY];
```

同一文件里还会出现"宽松版 / 严格版"两份解析：

- `reading/readingStore.ts:442` `loadReadingLibrary`（catch 后返回空数组）
- `reading/readingStore.ts:454` `loadReadingLibraryStrict`（解析失败抛错）

`wishPool/wishPoolStore.ts:411`、`posts/baiyunPostStore.ts:37`、`runtime/phonePrimaryRuntime.ts:22` 是同一形状。

### 3. 页面 / 组件直接读写（7 个 .tsx）

- `memory/TogetherWalkedScreen.tsx:366`（读草稿）、`:427`（写草稿）、`:628`（清草稿）。
- `ai/AiConfigPreferences.tsx:218`（同时读 profile 与 connection settings）、`:252`（写回）。
- `backgrounds/BackgroundPreferences.tsx:76`、`:100`、`:161`、`:184`。
- `fonts/FontPreferences.tsx:61`、`:80`；`weather/WeatherAnimationPreferences.tsx:22`、`:34`。
- `theater/TheaterComposer.tsx:12`：`new TheaterDraftSession(AsyncStorage)`，把存储实例直接交给会话类。
- `screens/TodaySleepScheduleCard.tsx`：通过 `...StorageBridge` 读取睡眠计划。

这 7 个界面文件是仓储层迁移时唯一需要改动的界面；其余页面已经通过 store 间接访问。仓储层迁移期间它们继续走现有 store，不阻塞 W2-a / W3-a。

### 4. key 命名与解析重复（285 个字面量，117 个跨文件重复）

| key | 出现文件数 | 说明 |
|---|---|---|
| `junluo.chat.sessionMessage.` | 10 | 前缀 + 消息 id；`chatStorage`、三个 sync 模块、备份各写一份 |
| `junluo.chat.sessionMessages.` | 9 | 同上（复数形式并存） |
| `junluo.chat.primaryMessages` | 8 | `chat/chatStorage.ts:29`、`backup/backupService.ts:174`、`backup/androidBackupService.ts:146`、`sync/syncChatCoreRecoveryProbe.ts:33` 等 |
| `junluo.chat.sessions` | 7 | 同上；`sync/syncChatCoreRecoveryProbe.ts:301` 直接 `RawAsyncStorage.getItem('junluo.chat.sessions')` |
| `junluo.backgroundSettings` | 6 | `BackgroundPreferences.tsx:76`、`sync/...StorageDerivation.ts:21`、`backup/backupService.ts:173` 各自解析 |
| `junluo.autonomy.settings.v1` | 5 | 运行设置与兼容层各一份 |
| `junluo.proactiveMessage.settings` | 5 | `proactiveMessages.ts` 与 `unifiedContactStore.ts` 各定义一次 |
| `junluo.tools.files.imports.v1` 等 | 4–5 | 工具域每个 key 都被 sync 的 bridge / derivation / backup 再写一遍 |

同一条聊天的 key 在 **store、sync 捕获、备份校验** 三处各自解析一次，是三套行为一致性的来源。

### 5. SQL 散落在领域模块（63 个文件通过注入句柄执行 SQL）

- `ai/behavior/continuityLedger.ts:640` 起 39 处 `runAsync` / `getAllAsync`；AI 行为账本自己建表、查询。
- `memory/memoryProcessingWorker.ts:354`、`:430`；`memory/memoryIngestionLedger.ts`：后台处理直接写 `memory_*` 表。
- `schedule/todoStore.ts:237`、`:331`；`theater/theaterBranchStore.ts:81`；`gifts/giftDeletion.ts:24`。
- `posts/baiyunPostDraft.ts:64`、`:91`：帖子草稿的 SQL 不在 `baiyunPostStore` 里，而在一个"草稿"模块里。

这些文件没有 import `expo-sqlite`，所以评审的提及口径漏掉了它们；它们也是最难迁移的一批，因为拿不到连接归属。

### 6. 前缀扫描与 key 生命周期（39 个文件用 `getAllKeys()`）

- `reading/readingStore.ts:516`：扫描 `junluo.reading.*` 找孤儿章节。
- `chat/chatStorage.ts:1320`、`:1951`：扫描 `junluo.chat.sessionMessages.*`。
- `storage/secretStore.ts:77`：密钥层也依赖全量 key 扫描。

仓储层如果只暴露"按 id 读"，这些清理逻辑会无处安放，所以每个 repo 需要显式的 `migrate` / `scan` 方法。

### 7. 双向依赖：store 反过来 import sync

`chat/chatStorage.ts:5` 导入 `chatStorageSyncBridge`，并把它当 `AsyncStorage` 用；`reading/readingStore.ts:2`、`wishPool/wishPoolStore.ts:2`、`tools/toolPermissionStore.ts:1` 同理。28 个 bridge 文件把"同步捕获"嵌进了存储调用本身。

这意味着**仓储层不能只包住 store**：仓库层必须提供变更事件/outbox，sync 改为订阅仓库，否则拆掉 bridge 就同时拆掉了同步。

## 四、建议的仓储层拆分

目标目录 `src/data/`。每个 repo 只暴露四类方法：

- **读**：按 id / 时间范围 / 查询对象返回领域对象，不返回行数组。
- **写**：单条与批量写入，带幂等键或 revision，内部负责事务。
- **订阅**：`subscribe(cb)` 或 outbox 游标，供 sync 与页面刷新使用。
- **迁移**：建表、schema 版本、导入/导出、清理孤儿数据。

| repo | 覆盖域 | 方法类别 | 当前入口 | 难度 | 理由 |
|---|---|---|---|---|---|
| `data/expenseRepo` | expense | 读 / 写 / 迁移 | `expenseStore`、`walletStore` | **低** | 2 个文件、1 个库、已按 `load*` / `create*` / `apply*` 分好；页面不直接访问；W2-d 已排期 |
| `data/settingsRepo` + `data/keyRegistry` | settings、tools 的偏好键 | 读 / 写 / 订阅 / 迁移 | 4 个 preferences + 8 个 tool store | **低** | 全是小对象 JSON；先把 285 个 key 收敛到 `data/storageKeys.ts`，再统一 `readJson/writeJson` codec |
| `data/toolsRepo` | tools | 读 / 写 / 迁移 | `toolPermissionStore`、`toolAuditStore`、`workflowStore`、`fileToolStore`、`browserStore`、`mcpServerStore` | **低** | 8 个 store、35 次访问、无 SQL；隔离度高，可作为仓储层的第一个样板 |
| `data/readingRepo`、`data/lettersRepo` | other | 读 / 写 / 订阅 / 迁移 | `readingStore`、`letterStore` | **中** | AsyncStorage 整块 JSON + 前缀扫描；需要保留 `migrateReadingStorageIfNeeded` 与孤儿修复 |
| `data/bodyRepo` | bodySignal | 读 / 写 / 订阅 / 迁移 | `bodySignalStore`、`period/periodStore` | **中** | 已有 `subscribeBodySignalReadingSaved`；但有 BLE 写入、两个库、11 张 outbox 表中的两张 |
| `data/scheduleRepo` | schedule | 读 / 写 / 订阅 / 迁移 | `scheduleStore`、`todoStore`、`habitStore`、`dayPlanStore`、`goalProgressStore`、`alarmStore`、`focusStore` | **中高** | 16 个 store、3 个库、提醒投递有幂等约束；`scheduleStore` 已有清晰方法名，主要是搬连接与事务 |
| `data/chatRepo` | chat | 读 / 写 / 订阅 / 迁移 | `chatStorage` | **高** | 2182 行、71 次访问、会话是分 key 存储；`syncChatStorageBridge` 嵌在写入路径里；备份与恢复探针直接读原始 key |
| `data/memoryRepo` | memory | 读 / 写 / 订阅 / 迁移 | `memoryStore` + 同域 34 个访问文件 | **高** | 4030 行、70 个 importer、108 次访问、15 张表；记忆检索/嵌入/反馈与 AI 强耦合 |
| `data/aiStateRepo` | ai | 读 / 写 / 订阅 / 迁移 | `continuityLedger`、`actionBehaviorStore`、`actionChatSemanticStore`、`assistantState`、`shiyingStore`、`theaterStore` | **高** | 行为账本自带 SQL；时影、剧场各一个库；sync 有对应的 derivation/apply 模块 |
| `data/syncRepo` | sync | outbox / 游标 / 冲突 / 迁移 | `syncStore`、`syncObjectJobStore`、28 个 bridge | **高** | 不是业务域，是横切层；应改为消费各 repo 的订阅/outbox，而不是继续读原始 key |

配套的共享模块（不属于任何业务域）：

- `data/storageKeys.ts`：唯一的 key 常量表，消灭 117 个跨文件重复。
- `data/codec.ts`：`readJson` / `writeJson` / `remove`，统一"空值返回默认、解析失败抛错或降级"的策略，消灭 99 处三段式。
- `data/sqlite.ts`：11 个库的连接注册表（打开、迁移、关闭、`useNewConnection` 规则），替代 25 个文件里的 39 处 `openDatabaseAsync`。
- `data/outbox.ts`：域内 outbox 的唯一写入点，sync 只读 outbox。

## 五、迁移顺序

原则：先把**扇出小、可回退**的域做成样板，再动核心数据；sync 最后改，因为它在所有域都有钩子。

| 阶段 | 域 | 为什么先做 |
|---|---|---|
| 1 | expense（W2-d） | 2 个文件、1 个库、方法已按读写命名；迁移后可以直接用 `audit-storage-access` 证明"expense 域计数归零" |
| 2 | settings + tools | 纯 AsyncStorage 小对象，先落地 `storageKeys`、`codec` 与审计基线，风险最低；同时给 W2-a/W2-b 一个可复制的仓储样板 |
| 3 | reading + letters + wishPool 等叶子域 | 整块 JSON 与前缀扫描模式相同，能验证 `migrate` / `scan` 接口是否够用 |
| 4 | bodySignal + schedule + focus | 多个库与订阅，验证 `data/sqlite.ts` 与 `subscribe`；提醒类写入需要补幂等测试 |
| 5 | chat | 先拆 bridge（让 sync 订阅仓库），再迁会话；会话分 key 是最难的数据形态 |
| 6 | memory + ai/shiying/theater | 最大、最耦合，需要 W2-c 的 `memoryStore` 拆分先落地 |
| 7 | sync | 改为消费 repo 的 outbox；此时 157 个 sync 文件里的原始 key 读取可以整体删除 |

顺序理由：第 1–3 阶段不改同步语义，只把"谁碰存储"收窄；第 4–6 阶段开始改库内读写，需要每域补 eval 与真机验证；sync 放最后，避免在迁移期间同时改数据与同步两条链路。

## 六、不建议放进仓储层的例外

以下位置应保留对存储的直接访问。它们不会被排除在扫描之外，而是在基线里显式登记、冻结当前次数；迁移时不用把它们改成 repo 调用。

1. **密钥与凭据**：`src/storage/secretStore.ts`（expo-secure-store）、`tools/githubCredentialStore.ts` 的 `github.token`、`memory/memoryEmbedding.ts` 的 API key、备份里的 `LEGACY_API_KEY_KEY`。密钥不进业务库、不进备份包，仓储层不承接。
2. **启动期初始化与库迁移**：`memoryStore.getMemoryDatabase`、`sync/syncDatabaseOpen.ts`、`expense/expenseStore.ts:69` 的建库/迁移段。它们由 app 启动时调用一次，属于装配代码；仓储层提供 `migrate()`，装配仍留在入口。
3. **备份与恢复**：`backup/backupService.ts`、`androidBackupService.ts`、`backupStorageRestore.ts`、`sqliteBackupFiles.ts`。备份需要跨域原样复制文件与 key，必须能绕过 repo 的领域校验；应作为"特权层"，通过 manifest 声明包含哪些库/前缀。
4. **同步捕获与恢复**：`sync/sync*StorageBridge.ts`、`sync/*AsyncStoragePort.ts`、`sync/syncAsyncStorageCapture.ts`、`sync/syncEmergency*`。在 sync 改为订阅 repo 之前，它们必须看到原始写入；迁完后再整体删除。
5. **维护与诊断工具**：`runtime/databaseWorkloadDiagnostics.ts`、`memory/memoryDuplicateCleanup.ts`、`sync/syncTechnicalReset.ts`、`app/scripts/audit-memory-schema.py`。这些是一次性/诊断路径，需要直接 SQL 才能检查表与索引。
6. **媒体文件系统**：`expo-file-system`（62 个文件）、`storage/safeFileWrite.ts`。大文件不进 AsyncStorage/SQLite，也不属于领域数据。
7. **外部设备协议**：`bodySignal/colmi/*` 的 BLE 认证与配对 key 写入。它们贴合设备协议，不是业务模型。

## 七、审计脚本与基线

```bash
npm run audit:storage-access                    # 检查（在 npm run check 末尾执行）
npm run audit:storage-access -- --write         # 生成/收紧基线
npm run audit:storage-access -- --inventory     # 打印第二节的领域表
```

规则：

- 每个文件的访问次数不得超过 `storage-access-baseline.json` 中记录的值。
- 基线里没有、但存在直接访问的新文件 → 违规。
- 违规时退出码 1，并打印文件、基线/当前次数与三条示例行。
- 次数下降不报错，只提示可以 `--write` 收紧基线，避免基线长期虚高。

当前基线：**399 个文件 / 3191 次**（async-storage 1221、sqlite 1970、rk-storage 0）。`npm run check` 通过。

## 八、已知边界

- 只统计静态调用点，不计算运行时实际调用频率；一个 `getItem` 在循环里调用 1000 次也只记 1 次。
- 通过参数注入的存储对象（如 `focus/focusTagStore.ts:8` 的 `storage` 参数）只有在文件导入了 bridge 时才会被计入；纯函数接收 `SQLiteDatabase` 的情况由句柄调用计数覆盖。
- 同步 bridge 的计数代表"文件与存储有关"，不代表该文件拥有数据；迁移时应以第二节的入口模块为准，而不是按 bridge 文件数估算工作量。
