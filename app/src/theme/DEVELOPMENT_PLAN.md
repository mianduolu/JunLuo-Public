# 开发规划（Wave 0 – Wave 3）

制定时间：2026-12-08。依据：`ARCHITECTURE_REVIEW.md`、`DESIGN_LANGUAGE.md`、`MOTION_DESIGN.md`、基线 3.0 与 P0–P11 记录。

## 一、总体目标

1. 把"靠人工执行的设计规范"变成"靠组件与审计执行"。
2. 把"直接读写存储"收敛到仓储层，为同步、备份、迁移划清边界。
3. 把 `src/sync/`（494 文件、13.8 万行、占 28%）从扁平目录改为按领域分层。
4. 把五个巨型文件拆到单文件 800 行以内。
5. 动效从首页扩展到全应用，并保持"每页驱动 ≤ 3"。

## 二、并行原则（多子代理协作的硬约束）

- **按目录分配所有权**：每个工作包声明它可以改的目录或文件，其它包不得触碰。
- **不共用文件**：同一文件在同一 Wave 内只能属于一个包。
- **接入型改动不与动效并行**：M3 动效批次正在改聊天、空态、子页头部与首页问候卡，任何要改这些页面的包必须等 M3 结束。
- **每个包自带验证**：`npm run check`、typecheck、相关 eval；涉及界面的必须重拍截图。
- **提交独立**：每包一次或多次提交，不 push、不 force、不 amend。

## 三、Wave 0（进行中）

| 包 | 内容 | 状态 |
|---|---|---|
| M3 | 动效扩展：聊天头像、空态云团、子页图标描出、两张卡片星点 | 子代理运行中 |
| — | 基线 3.1：M3 之后全量重拍 37 屏 | 待 M3 完成 |

## 四、Wave 1（可立即并行，均不改任何现有页面文件）

| 包 | 所有权范围 | 交付物 | 验收 |
|---|---|---|---|
| W1-a 设计系统原语 | `app/src/ui/**`（新建）、`app/scripts/audit-ui-primitives.mjs` | `Chip`、`Segment`、`Toggle`、`Sheet`、`DatePicker`、`EmptyState`、`ListRow` 七个组件；内部统一使用 `colors` / `readableOn` / `motion`；禁止页面再自定义同类样式 | 原语通过 `audit:contrast`、`audit:selection`、`audit-motion`；`npm run check` 通过；类型检查通过 |
| W1-b 入口注册表 | `app/src/navigation/**`、`app/src/types/navigation.ts`、`app/tools/nav-graph.cjs` | `entries.ts`：九个入口的 label / 向量图标 / target / subPages 单一数据源；导航图工具改为读它；修正日程与聊天的漏检 | 导航图能列出 37 个路由与九个入口的下游；`npm run check` 通过 |
| W1-c 存储边界盘点 | `app/scripts/audit-storage-access.mjs`、`app/src/theme/STORAGE_MAP.md` | 统计 348 个接触存储的文件，按领域分组，给出仓储层拆分清单与迁移顺序；审计脚本拦截**新增**的直接存储访问 | 审计脚本对当前代码给出基线计数并通过；文档列出每个域的读写点 |

Wave 1 三个包互不重叠，可同时开工。

## 五、Wave 2（M3 与 Wave 1 完成后并行）

| 包 | 所有权范围 | 内容 | 验收 |
|---|---|---|---|
| W2-a 原语接入第一批 | 23 共读、19 记忆、12 工具包、21 小账本、28 爱心语料 | 用 `src/ui/` 的原语替换自定义 chip / segment / switch / 空态 | 视觉与基线逐屏对比；`audit-selection`、`audit-motion` 通过 |
| W2-b 拆分 `sync/` | `app/src/sync/**` | 按领域分 `life/ memory/ reading/ relay/ objects/`；merge/apply 抽纯函数并补单测 | 构建与全量 eval 通过；`git diff --stat -w` 确认以移动为主 |
| W2-c 拆分记忆域 | `app/src/screens/MemoryScreen.tsx`、`app/src/memory/**` | 容器 + 分区组件；`memoryStore.ts` 4030 行按读写职责拆分 | eval 42/42；记忆相关页面截图对比 |
| W2-d 仓储层第一域 | `app/src/data/**`、`app/src/expense/**` | 记账域走仓储；页面不再直接碰存储 | `audit-storage-access` 中 expense 域计数归零 |

## 六、Wave 3（收尾）

| 包 | 内容 |
|---|---|
| W3-a 原语接入第二批 | 其余页面 |
| W3-b 巨型文件拆分 | `ExpenseScreen`、`chatReplyRuntime`、`continuityLedger`、`ChatScreen`、`FocusScreen` |
| W3-c 仓储层其余域 | chat、schedule、bodySignal |
| W3-d 基线 4.0 | 全量重拍 + 存档；更新 `BASELINE_*.md` |

## 七、贯穿全流程的固定要求

- 不改人设、模型指令、角色兜底台词（AGENTS.md）。
- 保留试用标识 `com.anonymous.junluo.trial`；复用 `release-test.keystore`；不替换签名。
- **试用版 / 维护者版共存**：维护者版用 `-PjunluoApplicationId=com.anonymous.junluo.dev -PjunluoAppNameKey=dev` 构建（applicationId `com.anonymous.junluo.dev`、标签「君落」），与试用版（`com.anonymous.junluo.trial`、「君落试用」）同签名、不同包名，可并行安装。标签经 `android/app/junluo-labels.properties`（ASCII + Unicode 转义）由 `resValue` 生成，`strings.xml` 不再携带 `app_name`。own-usage 过滤器（`phoneActivityVisibility` / `phoneActivityRules` / `phoneLimitStatus`）经 `src/phoneActivity/junluoIdentity.ts` 认双包名，维护者版不会把自身用量当第三方。Java 命名空间恒为 `com.anonymous.junluo`，与 applicationId 解耦。
- **共存验证（小米 14 `f37731a3`，2026-12-09）**：维护者版 APK md5 `8D3CDA00505F7F8E0AA31F8F44D484D5`、装机 lastUpdateTime `2026-12-09 03:14:57`、versionName 1.0.2；aapt badging `package: com.anonymous.junluo.dev` + `application-label:君落`；签名证书 SHA-256 `e07e2bd6bc98484fd17c3fa0f655630cc2989041f46b56828659b6e08c015d9e` 与试用版一致。`pm list packages` 仅剩 trial + dev（preview 已卸载）；两包先后启动均到前台（mCurrentFocus 各自命中，pid 8786 / 8788 并行）。试用版 APK 备份 md5 `5ABF01713966A55F86499EB080A504A4` 未变。
- 不 push / force / reset / amend；截图目录不进 Git。
- 改 app 代码前查阅 Expo SDK 54 与相关库文档。
- 每批次结束重拍受影响屏幕并更新 `COMPARISON.md`；未复核的屏标"未复核"。
- 设备时钟若被临时修改，必须恢复 `auto_time=1` 并核对。

## 八、待所有者决定（不阻塞 Wave 1）

| 事项 | 说明 | 建议 |
|---|---|---|
| 聊天 / 一起专注的头部形态 | 仍是登记例外，未统一到 `AppHeader` | 单独一轮，先出方案再改 |
| 设计规范中的"待所有者确认的修订" | 选中文字深色、`actionPrimaryInk`、浅底强调文字规则 | 确认后去掉标注 |
| 14 同步身份改名弹层按钮 | 未纳入 P5-1，仍是绿色 | 纳入 W2-a |
| 设备上的测试数据 | 专注历史里可能有 `reading` 记录 | 手动清理 |
| 1.3 字号副标题截断（7 页） | 已记录，未改 | 保持现状 |

## 九、风险与回退

| 风险 | 缓解 |
|---|---|
| 原语接入改变视觉 | 每批与基线逐屏对比，异常即回退该页 |
| `sync/` 拆分影响同步行为 | 先纯移动不改逻辑；补单测后再动 merge 逻辑 |
| 仓储层改动影响数据读写 | 先只读盘点，再逐域迁移；每域迁移后跑 eval 与真机验证 |
| 多代理改同一文件 | 靠第二节的所有权分配；发现越界立即停止该包 |
