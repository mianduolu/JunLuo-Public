# 主题与设计令牌

本目录是公开试用版的轻量设计系统。目标是**保留现有手绘治愈风**的前提下，消除各页面自行硬编码颜色、字号、间距造成的风格漂移。

## 文件

- `colors.ts`：保留旧键（`primary`、`card` 等），新增语义角色（`surface`、`text`、`textSecondary`、`outline`、`onPrimary`、`success`、`warning`、`danger`、`disabled`、`info` 等）。
- `tokens.ts`：`space`（4/8/12/16/20/24/32/40）、`radius`（8/12/16/24/32）、`type`（display/headline/title/subtitle/body/label/caption）、`motion`（150/220/320 ms）。
- `motion.ts`：非线性动效语言——贝塞尔控制点、弹簧参数、转场时长、入场时序、交错步长。
- `homeReadability.ts`：首页浅色/深色文字判定，属于既有功能，不在此处重复。

## 使用约定

1. 新代码不得写裸 hex；颜色一律用 `colors.*` 语义角色。
2. 字号/行高/字重一律用 `type.*`，间距用 `space.*`，圆角用 `radius.*`。
3. 同一含义在所有页面使用同一 token；例如“次要文字”始终 `colors.textSecondary + type.body/caption`。
4. 手写字体只承担角色气质，不用来承载数据；数字与状态用系统无衬线 + tabular 对齐。
5. 尊重系统字体缩放：不要固定 `height` 包裹单行文字，优先 `minHeight`。
6. 动画不得使用 `linear` 或默认 `ease-in-out`：位移用 `curve.enter`，退场用 `curve.exit`，跟随元素用 `curve.soft`，强调才用 `curve.emphasize`。
7. 弹簧只用 `springSpec.*`（Reanimated 3 中 `duration/dampingRatio` 与 `mass` 互斥，不要混用）。
8. 所有主动画必须尊重系统“减弱动效”：Reanimated 侧用 `useReducedMotion()`，RN Animated 侧用 `AccessibilityInfo.isReduceMotionEnabled()`。
9. 入场只允许新内容触发：聊天用 `entrance.freshWindowMs` 限定“刚到达”的消息，历史消息和重新打开会话保持静止。

## 非线性动效体系

- **界面切换**：`src/navigation/navigation.tsx` 的 `useScreenTransition` 按方向区分——前进从右侧滑入并淡入，返回从左侧更快滑回，回首页只做原地呼吸；动画层嵌在静态根容器内，转场时不会露出底色。
- **抽屉滑动**：`ChatDrawer` 用 `springSpec.panel` 弹簧替换线性计时，面板带轻微过冲与缩放跟随。
- **聊天气泡**：`ChatBubbleEntrance` 先做 70ms 预备回拉，再用 `springSpec.bubble` 过冲回弹；透明度延后 70ms 跟随，避免气泡与头像同时抢戏。
- **头像**：`ChatAvatarEntrance` 用互补的 `scaleX/scaleY` 做体积守恒的挤压拉伸，末尾旋转跟随；等待回复时做极轻的非线性浮动。
- 设计原则：一次只让一个主角动；先预备动作再主动作；附属动作晚于主体并更软；起止慢中间快。

## 迁移状态

- 已迁移：`HomeScreen` 的时间/日期、角色卡标题与状态、功能入口标签、计时数字、聊天入口；`AiSettingsScreen` 的颜色与圆角已收敛到语义 token（硬编码颜色 228→110）。
- 待迁移：`MemoryScreen`、`DeviceSyncSettingsScreen`、`LetterScreen` 等仍有大量硬编码颜色与字号，按“先高频页面、后长尾页”推进。
- 已删除未被使用的 `components/BottomNav.tsx`：它与实际导航模型（首页功能卡 + 设置抽屉）不一致，是风格漂移来源之一。
