# 君落设计链条（DESIGN_CHAIN）

本文件把"从意图到像素、再到可验证证据"的整条链路写清楚：每一层是什么、放在哪个文件、由谁约束、怎么被强制。
它是施工地图，不是介绍文档。

## 0. 一句话

意图 → 原则 → 基础 token → 派生规则 → 组件 → 页面装配 → 导航结构 → 审计门禁 → 截图与录屏证据。
**任何一层都不能跳过，任何一条规则都要有对应的检查或证据，否则视为未落地。**

## 1. 链条总图

```
L0 意图       手绘、柔软、陪伴感，不冷硬
   ↓
L1 原则       DESIGN_LANGUAGE §1（五条原则）
   ↓
L2 基础 token  colors.ts / tokens.ts / motion.ts
   ↓
L3 派生规则    contrast.ts（readableOn）、选中态、纱幕、天空取色
   ↓
L4 组件        src/ui/* 原语、AppHeader、components/motion/*、components/sky/*
   ↓
L5 页面装配    skyPages.ts 登记表 + 页面家族 + 头部变体
   ↓
L6 导航结构    entries.ts、40 个路由、NAVIGATION_REDESIGN
   ↓
L7 审计门禁    16 个 audit/verify 脚本 + npm run check
   ↓
L8 证据        基线 1.0/2.0/3.0、逐屏对比、录屏抽帧、dumpsys gfxinfo
```

## 2. 逐层定义

### L0 意图

- **内容**：手绘蜡笔质感、珊瑚暖色、云团吉祥物、句子是"陪伴"口吻而不是工具口吻。
- **载体**：`assets/vector/**`（70 个矢量化插画）、`DESIGN_LANGUAGE.md` §1。
- **不可动的东西**：人设、模型指令、角色兜底台词（AGENTS.md 规定须先经所有者确认）。

### L1 原则（五条）

| # | 原则 | 落点 |
|---|---|---|
| 1 | 柔软手绘，不是冷硬工具 | 圆角、插画、奶白与薄荷底 |
| 2 | 两种氛围，各守边界 | 白昼子页 / 夜空沉浸页 |
| 3 | 一个主色，一个主动作 | 每页一个珊瑚主按钮 |
| 4 | 颜色只表达语义 | 颜色必须映射到角色，不做装饰性随机色 |
| 5 | 可读优先于氛围 | 任何底色上文字都要达标，禁用态也要看得清 |

### L2 基础 token

| 文件 | 内容 | 约束 |
|---|---|---|
| `app/src/theme/colors.ts` | 页面底色、动作色、状态色、文字色、家族色、`actionPrimaryInk` | 页面不得写字面色（`audit:raw-colors` 守） |
| `app/src/theme/tokens.ts` | `space` / `radius` / `type`（含 `numeric`、`eyebrow`） | 字号字重只从这里取 |
| `app/src/theme/motion.ts` | `curve` / `springSpec` / `transition` / `entrance` / `stagger` / `idle` / `splash` | 禁止 `linear`、禁止裸写时长（`audit:motion` 守） |

### L3 派生规则

这是链条里最关键的一层：**颜色不是各自写死，而是从底色推出来。**

| 规则 | 实现 | 例子 |
|---|---|---|
| 填充上的文字色 | `readableOn(底色)`，取对比度更高的深字或白字，且 ≥ 4.5:1 | 珊瑚 `#FF9A8B` 上白字只有 2.05:1 → 自动选深字 `#384052`（5.06:1） |
| 浅底上的强调文字 | `actionPrimaryInk #AE4437` | 白底/奶油底上的珊瑚文字与描边（5.46–5.70:1） |
| 选中态 | 珊瑚填充 / 珊瑚描边 / 珊瑚下划线三选一，文字随底色 | 白底胶囊用 2px 珊瑚描边；纯文字用珊瑚下划线 |
| 天空上的文字 | `getSkyTextTone`，按对比度而非亮度阈值 | 午间天空不再误选白字（原先 2.1:1） |
| 内容纱幕 | `SKY_CONTENT_SCRIM_OPACITY = 0.98` | 0.975 时夜间只有 4.46:1，故取最低达标值 |
| 禁用态 | `disabledText` ≥ 3:1，不参与 `readableOn` | 禁用按钮保持"可读的灰" |

### L4 组件

| 层 | 组件 | 作用 |
|---|---|---|
| 原语 | `Chip` `Segment` `Toggle` `Sheet` `DatePicker` `EmptyState` `ListRow` | 页面不得再自定义同类样式 |
| 头部 | `AppHeader`（back / menu / close / none） | 标题左对齐、48dp 圆底、右侧最多一个动作 |
| 动效 | `useIdleClock` `IdleMotif` `SoftFloat` `Breathing` `Wobble` `Squash` `SparkleField` `DrawOn` | 单一时钟驱动多元素，每页驱动 ≤ 3 |
| 天空 | `AppSkyLayer` `SkyScrim` | 根层唯一天空；顶部 72dp 透明、160dp 满纱幕（0.98） |

### L5 页面装配

- **登记表**：`skyPages.ts` 定义 40 个路由的天空形态（`full` 6 / `top-fade` 32 / `none` 2）与豁免（阅读器纸张、手机限制原生聊天、剧场全屏、图片背景、夜空页）。
- **页面家族**：陪伴 / 连接 / 生活 / 系统四类，决定卡片色调与分组色。
- **头部**：只能用 `AppHeader`，`audit:headers` 守；登记例外只有聊天、专注、身体数据。
- **副标题**：第三人称"白云小姐在……中"，`audit:subtitles` 守 16 条。

### L6 导航结构

- `entries.ts`：九个首页入口的单一数据源（label / 向量图标 / target / 子页）。
- 40 个路由，`period` 拆为 `period` / `body` / `theater` / `shiying`。
- `NAVIGATION_REDESIGN.md`：四区目标结构（白云 / 生活 / 此刻 / 我的）、路由映射表、N1–N5 波次。
- 铁律：不重命名路由（深链、同步、通知依赖）。

### L7 审计门禁

`npm run check` 一条链，16 项：

| 审计 | 守什么 |
|---|---|
| `typecheck` | 类型，含路由联合与登记表覆盖断言 |
| `verify:deps` | 依赖补丁 |
| `verify:release-config` | 根层天空位置、转场无缩放、刷新暂停、导入预算 |
| `audit:contrast-unit` | 对比度公式与 token 配对（15 条断言） |
| `audit:contrast` | 填充 token 可读性、浅底珊瑚文字 |
| `audit:surfaces` | 根容器底色 / 天空登记 |
| `audit:headers` | 头部只用 AppHeader，例外登记 |
| `audit:subtitles` | 16 条副标题逐字 |
| `audit:selection` | 选中态只用珊瑚；"需人工"单列 |
| `audit:day-night` | 天空文字按登记表逐页复算昼夜对比度 |
| `audit:raw-colors` | 字面色不增长（基线 167 文件 / 3281 处） |
| `audit:motion` | 无 linear、周期 ≥ 2500ms、每页驱动 ≤ 3、尊重减弱动效 |
| `audit:ui-primitives` | 原语无字面色、选中用珊瑚、文字走 `readableOn` |
| `audit:band-profiles` | 设备档案 15 条断言 |
| `audit:storage-access` | 新增直接存储访问被拦（基线 399 文件 / 3191 次） |
| `audit:sky-continuity` | 登记表覆盖 40/40、纱幕常量、禁止页面自算天空 |

### L8 证据

- **截图基线**：`screenshots/`（1.0）、`baseline-2.0/`、`baseline-3.0/`，逐屏 `COMPARISON.md`。
- **录屏抽帧**：`after-unify/motion/`（图标的帧间位移、云团面积变化）、`after-unify/sky/BASELINE.md`（切换瞬间 ΔRGB）。
- **性能**：`dumpsys gfxinfo` 掉帧对比。
- **真机日志**：`logcat` 无 FATAL。

## 3. 一条完整推演（示例：给"记忆"页加一个筛选芯片）

1. **意图**：用户要在记忆页快速筛"待确认"。
2. **原则**：只有一个主动作；颜色表达语义。
3. **token**：底色来自 `skyPages`（top-fade + 0.98 纱幕）；选中色用 `actionPrimary`。
4. **派生**：选中填充珊瑚 → `readableOn` 选深字；未选中白底 + `outline`。
5. **组件**：直接用 `Chip`，不写新样式。
6. **页面**：放进记忆页入口组，不改根容器。
7. **导航**：目标路由已存在（`memory-pending`），不需要新增路由，`entries.ts` 不必改。
8. **审计**：`audit:selection`（选中珊瑚）、`audit:contrast`（文字达标）、`audit:raw-colors`（不新增字面色）、`audit:ui-primitives`（不新建 chip 样式）。
9. **证据**：重拍记忆页，1.0 与 1.3 字号各一张，逐屏对比。

任何一步缺失，这个芯片就属于"未落地"。

## 4. 变更流程

1. **派单**：写清楚所有权（哪些文件）、验收（哪些审计、哪些截图）、回退点。
2. **实施**：按所有权改动，不跨文件。
3. **门禁**：`npm run check` → 全量 eval 42/42 → `test:public` 29/29。
4. **构建**：release APK，复用 `release-test.keystore`，覆盖安装。
5. **取证**：重拍受影响屏幕 / 录屏抽帧 / 帧率。
6. **落档**：提交 + 更新 `COMPARISON.md`，未复核标"未复核"。
7. **禁止**：push / force / reset / amend；截图不进 Git；改人设或模型文本须先问。

## 5. 当前链条的断点（诚实清单）

| 断点 | 现状 | 影响 |
|---|---|---|
| 天空迁移未完成 | 29 个路由仍是纯色根，正在迁移 | 背景连续性尚未可见 |
| 天空连续未真机验证 | 只做了代码与静态验证 | 闪动只能靠录屏发现，尚未确认 |
| 白昼基线缺失 | 只有夜间基线 | 对比度问题只在白昼暴露 |
| 纱幕余量薄 | 夜间最差 4.51:1 | 真机取色偏差可能跌破 4.5 |
| 8 Pro 支持不完整 | 只做到识别与落档案 | 加密协议与 SPP 通道未实现 |
| 选中态"需人工" | 9 条状态键靠人工判断 | 静态审计覆盖不到 |
| 规范修订待确认 | 选中文字深色、`actionPrimaryInk`、浅底强调文字 | 仍标"待所有者确认" |
| 聊天/专注头部例外 | 未统一到 `AppHeader` | 两页与其余页头部形态不同 |
| 存储散落 | 399 文件 / 3191 次 | 仓储层尚未开始 |
| `src/sync/` 扁平 | 494 文件、13.8 万行、占 28% | 未分目录 |

## 6. 速查：做一个新页面要过的 12 个节点

1. 路由名进 `ScreenName`（不改旧名）
2. 进 `skyPages.ts` 登记天空形态与豁免
3. 根容器透明 + `SkyScrim`，或登记 `pageNight`
4. 头部用 `AppHeader`，标题左对齐
5. 副标题按"白云小姐在……中"，1.0 与 1.3 各一张
6. 主按钮唯一，用 `actionPrimary`
7. 选中态珊瑚三选一，文字走 `readableOn`
8. 禁用态用 `disabledText`
9. 卡片不压薄天空；每页最多一张色调卡；无投影
10. 动效只用 `motion/*` 原语，每页驱动 ≤ 3，尊重减弱动效
11. 不直连存储；不新增字面色
12. `npm run check` 全绿 + 重拍对比 + 更新 `COMPARISON.md`
