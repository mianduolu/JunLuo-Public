# 交互切换清单与非线性动效设计

## 一、按钮交互后的界面切换调查

统计方式：`scripts/audit-navigation-interactions.mjs` 扫描全部 `src/**/*.{ts,tsx}`、`App.tsx`、`index.ts`；位置来自小米 14 真机 `uiautomator dump` 的坐标。

### 总量

| 项目 | 数量 |
|---|---|
| `ScreenName` 声明的屏幕 | 37 |
| `App.tsx` 实际渲染分支 | 31 |
| 字面量 `navigate('x')` 调用点 | 84 |
| 动态 `navigate(variable)` 调用点 | 6 |
| 字面量目标屏幕 | 22 |
| 页面内 UI 状态切换（抽屉/弹窗/标签/展开） | 195 |

`navigate` 触发最多的源文件：`ChatScreen.tsx` 7、`HomeScreen.tsx` 7、`useAppRuntimeScheduler.ts` 6、`MemoryScreen.tsx` 6、`App.tsx` 6、`PhoneRestrictionFeature.tsx` 4、`LetterScreen.tsx` 4。

目标频率：`chat` 18、`home` 14、`settings` 13、`period` 7、`letter` 4、`ai-settings` 4，其余 16 个目标各 1–3 次。

UI 状态切换最多的文件：`MemoryScreen.tsx` 64、`ScheduleScreen.tsx` 35、`PeriodScreen.tsx` 22、`ChatScreen.tsx` 14、`AppearanceSettingsScreen.tsx` 10、`LetterScreen.tsx` 9。

### 入口位置（真机 1080×2400）

首页 11 个页面入口：

| 入口 | 目标 | 位置（中心点） |
|---|---|---|
| 设置齿轮 | settings | (967, 184) |
| 白云问候卡（画像/标题） | assistant-diary | (192, 607) |
| 往来 | letter | (205, 954) |
| 记忆 | memory | (541, 954) |
| 与你 | period | (876, 954) |
| 记账 | expense | (205, 1290) |
| 日程 | schedule | (541, 1290) |
| 共读 | co-reading | (876, 1290) |
| 专注 25:00 | focus | (286, 1734) |
| 现在该做 | today-timeline | (795, 1734) |
| 来说说话吧 | chat | (540, 2136) |

设置页 8 个跳转入口，纵向排列于 x∈[50,1031]，y 起点依次为 459 / 696 / 932 / 1169 / 1405 / 1642 / 1878 / 2131：模型连接、答卷诊断与维护、本机小管家、记忆设置、主动联系与生活、相处与表情、白云小姐语音通话、君落草稿箱。左上角返回按钮在 (50,163)–(171,284)。

聊天抽屉 9 个操作：搜索聊天记录、白云与连接、近况、认识、往来、与你、日程、爱心语料、记忆本、返回主页（含遮罩关闭）。

6 个动态导航站点：`ChatDrawer`、`ChatScreen`（记忆整理回调）、`HomeScreen`（功能网格）、`MemoryScreen`、`SettingsScreen`（分区入口）、`TheaterSearchPanel`。另有 `useAppRuntimeScheduler.ts` 的 6 处定时/事件自动跳转。

### 切换分类

| 类别 | 数量级 | 现有动效 |
|---|---|---|
| 路由切换（screen 变化） | 31 个渲染分支、90 个调用点 | ✅ 方向感知贝塞尔转场 |
| 抽屉/侧栏 | 4 个主要抽屉 + 多处面板 | ✅ 仅聊天抽屉弹簧；其余待接入 |
| 模态/弹窗/底部动作单 | 195 处状态切换中占比最大 | ⚠️ 多为直接显隐，缺统一入场 |
| 标签/分段切换 | 各页面内 10+ 处 | ⚠️ 多为瞬间切换 |
| 列表新条目插入 | 聊天消息为主 | ✅ 消息入场；通用列表待接入 |
| 按钮按压反馈 | 全页面 | ✅ `ScalePressable` |
| 对话头像/气泡 | 每条新消息 | ✅ 预备—弹簧—跟随 |
| 启动加载 | 1 | ✅ 程序鱼动画（2400ms + 520ms 淡出）|

### 动效强化记录（用户反馈“短到不可见”后）

第一版转场 300~360ms / 位移 22~28dp 在真机上不可辨。已整体放大：

| 参数 | 原值 | 现值 |
|---|---|---|
| 前进转场时长 | 360ms | 620ms |
| 返回转场时长 | 300ms | 520ms |
| 前进位移 | 28dp | 92dp |
| 返回位移 | 22dp | 74dp |
| 转场缩放 | 无 | 0.94 → 1 |
| 转场淡入起点 | 0.35 | 0.10 |
| 气泡弹簧 | 360ms | 620ms |
| 头像弹簧 | 420ms | 720ms |
| 抽屉弹簧 | 320ms | 560ms |
| 预备动作 | 70ms | 130ms |
| 气泡位移 | 12dp | 28dp |
| 启动动画 | 1400ms | 2400ms |

真机 15fps 录屏抽帧量化：前进转场跨 7 帧约 466ms，返回跨 5 帧约 333ms，中间帧可见明确缩放/淡入/侧边留白。`perceptible-motion-durations` 护栏锁定最短时长，防止再次缩短到不可见。

## 二、非线性动效体系

所有曲线与弹簧集中在 `theme/motion.ts`，禁止 `linear` 与裸写时长。

### 1. 路由转场

- 前进：从右 28dp 滑入 + 透明度 0.35→1，`curve.enter [0.22,1,0.36,1]`，360ms。
- 返回：从左 22dp 滑回，`curve.soft [0.33,1,0.68,1]`，300ms。
- 回首页：仅原地呼吸 + 淡入，280ms。
- 动画层嵌在静态根容器内；天空层在 `transitionHost` **之外**，始终挂载、不参与位移/缩放/透明度，转场只驱动内容层。因此内容滑入时露出的是同一片天空，不再是容器底色（`SKY_CONTINUITY_PLAN.md` S2/S6）。
- 路由转场只保留位移与淡入，**不使用 0.94 缩放**（`SKY_DECISIONS.md` 决定 6）。`App.tsx` 从 `useScreenTransition` 的 transform 中过滤掉 scale；系统“减弱动效”仍直接跳终态。
- 天空/天气层是 App 根容器的唯一一份实例，不随 `screen` 重建；`backgroundActive` 只保证组件不卸载，不保证跨页可见连续，可见连续由根层承担。

### 2. 抽屉与面板

- `springSpec.panel`（duration 320 / dampingRatio 0.92）驱动位移与轻微缩放过冲。
- 遮罩用同一进度值钳制透明度，避免闪跳。
- 其他抽屉（记忆侧栏、与你功能栏、往来侧栏）后续复用同一 `usePanelSpring`。

### 3. 模态、底部动作单

- 入场：70ms 预备缩小至 0.96 → `springSpec.bubble` 过冲回 1，同时 translateY 24→0。
- 遮罩淡入 180ms `curve.soft`。
- 出场：更快，`curve.exit [0.42,0,1,1]`，160ms，不回弹。
- 一次只强调一个主角；内容列表晚 45ms 跟随（stagger.step）。

### 4. 标签与分段切换

- 指示条用 `springSpec.snap`（220ms / dampingRatio 1）滑到新位置。
- 内容用 0.65→1 透明度 + 8dp 位移，`curve.soft`，避免整页重绘感。
- 用户快速连点时取消前一次动画，以最新目标为准。

### 5. 列表插入与移除

- 新条目：`ChatBubbleEntrance` 的预备回拉 + 弹簧过冲；透明度延后 70ms。
- 移除：不立即抽走高度，先 160ms 淡出与缩到 0.96，再提交数据变更，避免列表跳动。
- 滚动惯性与入场互不覆盖：入场只作用于 `createdAt` 在 2 秒窗口内的新消息。

### 6. 对话头像与气泡

- 头像：互补 `scaleX = 2 - s` / `scaleY = s` 做体积守恒挤压拉伸；预备压缩到 0.9 → `springSpec.avatar`（420ms / dampingRatio 0.6）回弹；旋转 -14°→0° 跟随；等待回复时 900ms 周期 ±2.5dp 非线性浮动。
- 气泡：按角色左右分向，70ms 预备回拉 → `springSpec.bubble` 过冲；淡入延后 70ms，让头像先出场，避免两个主角同时动。
- 减弱动效下两者直接落到终态，不做浮动。

### 7. 启动加载动画（程序鱼）

参考 `vibe-motion/procedural-fish`：12 节链脊，头部沿闭合样条运动，后续关节按固定弧长跟随，横向波动从头部向尾部逐渐放大，鳍随局部脊线角度旋转，尾鳍随总弯曲展开。此处用 Reanimated 工作值在 UI 线程以正弦波近似：

- 每条鱼 10 段椭圆，段半径从头到尾递减；第 i 段横向位移 `sin(t * 2π * freq - i * phase) * amp * (i / n)`，即波向尾部放大。
- 鱼群沿 3 条轨道用 `withRepeat(withTiming(1, curve.soft), -1, true)` 往返游动，各自不同延迟。
- 背景叠加缓慢上升的气泡与漂移微粒，全部非线性缓动。
- 启动 1400ms 后整层淡出并卸载；减弱动效时静态显示后直接结束。
- 组件：`src/components/StartupSplash.tsx`，挂载点 `App.tsx` 根容器。

## §2.8 形态转场（shape morph）

适用于“同一件东西改换形态成为下一屏主角”的页面切换：首页 → 聊天是第一个实例（按钮变成输入条）。**不改变导航**：`navigate('chat')`、返回栈、返回键行为都与原来一致，morph 只接管表现层（`useScreenTransition` 传 `skip`，不播放路由位移）。

### 1. 两段连续动作 + 镜像返回（双向 1000ms）

| 段 | 时间 | 进度 | 动作 | 曲线 |
|---|---|---|---|---|
| 交接 | 0–120ms | 0 → 0.12 | 首页按钮 55ms 内让出位置；“来说说话吧”胶囊在按钮原位淡入 | `curve.enter` |
| 流 | 120–1000ms | 0.12 → 1 | 问候卡与四区错相渐隐并上移 110/88dp（沉入云层）；胶囊边移动边把宽度、圆角、底色插值到输入条并收进 dock，占位文案交叉淡入；`+ / 录 / 发送` 以 `springSpec.bubble` 错相（`stagger.step`，420ms 起）从输入条两侧“滴”出 | `curve.glide`（单段） |
| 返回 | 0–1000ms | 1 → 0.12 → 0 | **前进的镜像**：`flow` 以 `mirror(glide)` 回放、`交接` 以 `mirror(enter)` 收口；按钮先收回，输入条退回胶囊，首页元素重新浮起 | 镜像曲线 |

- 全链路共用一个 `progress` 值（`useMorphController`），首页退场、聊天淡入、胶囊几何、水滴按钮都由它派生，不会各自计时漂移。
- `progress` 用 `withSequence` 串起；单段内仍是 `withTiming` + 贝塞尔，**没有 linear**。
- **流是单段**：图标弧线、页面生长与落位共用 `curve.glide` 一段。旧的 `travel/settle` 两段在 p=0.6 处造成 0 → 4.5/s 的速度断点，页面生长中段的“顿挫”正源于此；`curve.glide [0.42,0,0.22,1]` 两端零斜率，与 `交接` 的零斜率终点和终态静止速度连续。
- **返回是镜像，不是第二条时间线**：贝塞尔控制点关于 (0.5,0.5) 反射——`(x1,y1,x2,y2) → (1-x2,1-y2,1-x1,1-y1)`——依次回放 `flow`、`lead`。返回是前进的严格时间反演，以相同速度原路回退；旧的 `close/return` 两段 `curve.exit` 设计以 ∞ 斜率撞上 0.45 再从 0 重启，返回段顿挫正源于此。
- 胶囊宽度 / 圆角 / 底色用插值：`width`、`borderRadius`（角落半径 28→19）、`backgroundColor`（白 → 暖白）、`translateY`；按钮用 `scale 0.3→1 + translateX` 从条内滑出。

### 2. 分层与遮挡

- 首页退场：问候卡 `start 0.06 / end 0.55`，四区 `0.1 / 0.6`，按钮 `0 / 0.055`（先让位，避免与胶囊重影）。
- 聊天入场：整个 chat host 透明度 `0.3 → 0.66` 线性映射到 progress，实现“首页沉下去、聊天从同一片天空里长出来”；转场期间 `display:none` 暂缓，背面由根天空层保证连续。
- 真实输入条在 morph 期间 `opacity: 0`，由 `ComposerMorphBar` 全权代表；morph 结束时两者同一帧交接，避免按钮和占位文案重影。
- 冷启动首次进聊天时输入条还没测量：morph 先保持首页，等 `ChatScreenView` 量到输入条后 `notifyReady()` 才开跑（900ms 兜底）。

### 3. 复用

`src/components/motion/MorphTransition.tsx` 导出：

| API | 作用 |
|---|---|
| `useMorphController()` | 建一个控制器：`progress / active / source / target / drops / hostX / hostY` 与 `forward() / backward() / notifyReady()` |
| `MorphProvider` / `useMorph()` | 跨屏共享控制器；无 Provider 时是 no-op |
| `useMorphRect('source'\|'target')` | 把任意 View 的窗口矩形填进 source/target |
| `useMorphExit({ start, end, rise })` | 通用退场样式（idle 时恒等），任意页面可用来“沉入云层” |
| `MorphChatHost` | 目的地宿主：morph 时按进度淡入，静止时恒等 |
| `ComposerMorphBar` | 首页胶囊 → 聊天输入条的现成表现层（可传 label / placeholder / glyphs） |

例：把「记忆 → 记忆详情」也做成同款转场，只需在详情页写

```tsx
const source = useMorphRect('source');   // 列表卡片
const target = useMorphRect('target');   // 详情头卡
const exit = useMorphExit({ end: 0.5, rise: -90 });
```

并在导航处调用同一个控制器的 `forward()`；`ComposerMorphBar` 换成该页自己的形状层即可。

### 4. 减弱动效

`useReducedMotion()` 为真时 `forward/backward` 直接把 `progress` 置到终点、动作水滴置到终态，不注册 `withSequence/withSpring`；`active` 立即归零，因此所有派生样式回到恒等，页面直接落到最终布局。真机“移除动画”开关已验证：进出聊天都是直接切换，无中间帧。

### 5. 验收

`scripts/audit-motion.mjs` 增加两条护栏：

- **rule 5**：morph 原语必须存在 `withSequence`、`curve.enter / glide / exit`、`springSpec.bubble`、`useReducedMotion`、`flowMirrorEasing / leadMirrorEasing`（返回必须是镜像），且 `morph.lead + flow` 落在 900–1100ms；禁止 `morph.close/return` token；
- **rule 6**：`HomeScreen` 必须仍用 `useMorphExit` 与 `useMorphRect('source')`，`ChatScreenView` 必须仍 `useMorph()`；丢掉任何一处就退化成硬切。

真机 1080×2400 / 440dpi、15fps 抽帧：起始、退场中、胶囊变形、输入条就位、水滴分出、稳定态、返回中、回到首页共 8 帧，见 `screenshots/after-unify/motion/morph/`。

## §2.9 文本交叉淡入（refresh 的 `separate`）

数据刷新用 `CrossFade`（`src/components/motion/RefreshFade.tsx`）做一次性交接：旧内容留在下层不透明，新内容在上层淡入，槽位不出现空白，也没有两层半透明叠在页面底色上的亮度洼地。这条规则对卡片和天空成立，**对文字不成立**：两行字落在同一像素区域，无论新旧各占多少透明度，都会互相压印。

### 1. 问题与证据

`l1-home-final-title.png` 的 f019–f024（15fps，约 320ms）里，旧标题“编了一小段旋律”与新标题“巡视自己的小领地”在同一条基线上叠成糊字。硬切换掉了“空一帧”，却换成了“糊八帧”，两种都不舒服。差异在内容类型：图片/卡片叠化读作溶解，文字叠化读作重影。

### 2. 规则

文本类槽位（首页标题、状态行、后台状态行）必须显式开启 `separate`：

- 旧层：`opacity 1 → 0`，同时 `translateY 0 → -refresh.textRise`（默认 8dp，向上）；
- 新层：`opacity 0 → 1`，同时 `translateY +8dp → 0`（从下方落位）；
- 两者基线始终相差 `refresh.textRise`（8dp），`0 < progress < 1` 内新旧不会落在同一像素行；
- 用一个贝塞尔时钟驱动两侧（同一条 `curve.soft`），新层 opacity 与旧层 opacity 之和恒为 1，横向亮度不塌陷；
- 曲线统一 `curve.soft`，时长沿用 `refresh.crossfade`（320ms），旧层在 `refresh.crossfade + refresh.exit` 后卸载；
- 新层终态 `translateY = 0`，最终布局与被替换内容逐像素一致，不留永久偏移；
- 一次只换一行：同一时刻多个文本槽位各自独立交接，不做级联延迟。

### 3. 为什么默认关闭

卡片与天空沿用旧行为（旧层全程不透明垫底）：

- 天空渐变是整屏连续背景，位移会把色带边缘挪出视口，露出接缝；
- 卡片/图片叠化时旧层保持不透明，避免“两张半透明图叠在页面底色上”的中间亮度塌陷；
- 位移 8dp 对整块卡片是可见的错位，对 11–28px 的文字才是“换行”的手感。

因此 `separate` 是 opt-in，默认 `false`；调用方不改时行为与之前逐帧一致。

### 4. API

```tsx
// 默认：保持原样（卡片、天空）
<CrossFade contentKey={key}>{children}</CrossFade>

// 文字：旧标题上移淡出，新标题从下方落位
<CrossFade contentKey={`title-${title}`} separate>

// 需要更大错位时显式给值
<CrossFade contentKey={key} separate={{ rise: 12 }}>
```

| 取值 | 行为 |
|---|---|
| `false`（默认） | 旧层不透明垫底，新层只淡入；卡片 / 天空用 |
| `true` | 使用 `refresh.textRise`（8dp）做纵向错开 |
| `{ rise: number }` | 自定义位移；终态仍归零 |

### 5. 减弱动效

`useReducedMotion()` 为真时：旧层立即卸载，新层不带 entering 动画直接挂载，不产生任何中间帧。位移模式不改变这一点。

### 6. 验收

`scripts/audit-motion.mjs` rule 7 增加：

- `refresh.textRise` 必须存在且落在 6–14dp；
- `CrossFade` 必须有 `separate` 且默认 `false`；
- 位移模式必须用 `translateY` 且位移量来自 `refresh.textRise`。

真机复测点（本次未连设备）：首页标题/状态行/后台状态行在 15fps 抽帧下应看到旧字上移淡出、新字从下方落位；减弱动效下直接切换；卡片与天空的叠化不变。

## §2.10 容器图标展开（hub morph）

适用“生活 / 此刻”这类**多图标按钮打开子页面**：主图标原地放大上浮，其他三区退后渐隐，页面从图标矩形长成整屏。与 §2.8 共用控制器和 1000ms 镜像时序，但枢纽页不做聊天胶囊。方案与所有者决定见 `CONTAINER_MORPH_PLAN.md`。

### 1. 两级形态

| 阶段 | 进度 | 动作 |
|---|---|---|
| 点击确认 | 0–0.12 | 选中区主图标整簇不动；页面宿主已挂载但 opacity 0、scale s0 |
| 上浮 / 退后 | 0.08–0.45 | 主图标沿 `sin(πt)` 弧线上浮 30dp、放大到 1.32；子图标按象限散开 12dp、缩到 0.9 并在 p≈0.31 前淡完；其他三区 scale→0.84、上浮 20dp、opacity→0.12，背后出现天空底色云纱 |
| 页面生长 | 0.30–0.95 | `q=(p-0.30)/0.62`；页面从主图标矩形 `s0=clamp(宽/屏宽,0.18,0.34)` 长大，圆角 22→0，路径带 8dp 横弧与 14dp 中段抬升 |
| 交接 | 0.44–0.58 | 选中簇淡完；页面已盖住图标位置，图标成为视觉锚点而不是残影 |
| 落位 | 0.6–1 | 页面全屏；1000ms 后 `finish()` 清 `kind/hubScreen` |

返回是前进的镜像（1000ms）：`flow` 以 `mirror(curve.glide)` 回放、`交接` 以 `mirror(curve.enter)` 收口；页面先缩回图标，选中簇在 0.58→0.44 淡回，其他三区从 0.84/0.12 回到 1/1，云纱归零。life/now 在 `phase==='back'` 期间保持挂载，直到 `finish()`；否则没有可缩回的对象。

### 2. 几何与层级

- **主图标是锚点，整簇是动画对象。** `useMorphAnchor(zone)` 把主图标的 `measureInWindow` 写进 `anchors`；页面和弧线都按主图标算，不用整簇 200dp+ 的宽度，否则页面一出现就接近半屏。
- **生活区内移。** 393dp 屏上主图标放大后左缘会越界，`wantCx` 把它夹到屏幕内（约 +41dp），既不出界也形成“向画面中心靠”的位移；此刻区基本不动。
- **文字不缩放。** 选中区只对整簇做 opacity，主图标单独做 translate+scale；子图标各自扇出，父级 opacity 自然叠加。
- **天气层不动。** `AppSkyLayer` 始终在根层、morph 之外；枢纽页不新增 `BackgroundSurface`，页面内的 `SkyScrim` 跟着页面缩放，读作纸片长成页面而不是第二片天空。
- **景深近似。** 本仓库 Paper + RN 0.81 没有可用的真模糊（`filter` 只在 Fabric 生效、无 blur 依赖、SVG 滤镜 Android 无实现），v1 用缩退 + 上浮 + 渐隐 + 云纱。云纱是 `expo-linear-gradient` 的一条全宽横带，颜色取当前天空最底色，4 个 stop：透明 → 0.38 → 0.38 → 透明，整体 opacity 0→0.52，scale 1→1.03。
- **不加 `renderToHardwareTextureAndroid`。** 整页纹理会按缩小后的尺寸缓存，放大到 1 时全页发虚。

### 3. 复用

`src/components/motion/MorphTransition.tsx` 新增：

| API | 作用 |
|---|---|
| `kind / hubScreen / anchors / forwardHub(screen)` | 控制器扩展；`forwardHub` 不等 target，立即起跑；`finish` 清意图，`backward` 保留到结束 |
| `useMorphAnchor(zoneKey)` | 主图标锚点（life/now 作页面源，baiyun/profile 只提供退后方向） |
| `useZoneMotion(zoneKey, sub?)` | 簇级 fade / 退后；主图标弧线；子图标扇出；非 hub morph 恒等 |
| `useMorphVeil(skyColor)` | 云纱 opacity/scale，只由同一个 progress 派生 |
| `MorphHubHost({ zoneKey })` | 页面宿主：从锚点矩形长到全屏；静止时恒等 |

`theme/motion.ts` 的 `hubMorph` 只放几何 token，时长继续用 `morph.lead/flow`（返回为同两段的镜像），因此规则 5 的 900–1100ms 窗口不变。

### 4. 减弱动效

`forwardHub` 与 `forward` 共用“直接 `progress=1`、`active=0`”分支：页面直接全屏，图标/云纱/退后都不注册中间帧；返回同理直接落终态。

### 5. 验收

- `scripts/audit-motion.mjs` **rule 8**：hub 原语、`forwardHub`、两条返回挂载、聊天覆盖层门控、`hubMorph` 几何范围一起检查。
- 真机 15fps 抽帧：选中图标有弧线、其他三区包围盒缩小且渐隐、页面首帧中心与图标误差 ≤12dp、页面至少 6 帧中间态、返回是逆过程、天气跨 morph 连续。
- `dumpsys gfxinfo` 掉帧 <5%；不达标按计划 §8.2 先去掉光晕、再缩短生长段。

## 三、活起来的插画（向量素材与持续动效）

界面此前以静态为主：全项目只有 `StartupSplash` 与 `ChatEntrance` 用到循环动画。本节定义“插画会呼吸”的一套持续动效，让页面在没人操作时也是活的。

### 1. 素材
- 位图插画已用 `tools/vectorize.py`（vtracer，彩色分层 + 样条）转为 `assets/vector/**`，保留手绘轮廓，丢了部分蜡笔颗粒（已获所有者同意）。
- 通过 `react-native-svg-transformer` 以 React 组件方式导入，可逐路径控制（眨眼、耳朵摆动）。
- 位图仍在仓库中作为回退，切换按页面逐个进行，不一次性替换。

### 2. 动效原语（`src/components/motion/`）

| 原语 | 行为 | 默认参数 | 用途 |
|---|---|---|---|
| `SoftFloat` | 上下缓慢漂移 | ±4dp，4200ms，`curve.soft` 往返 | 悬浮的插画、卡片 |
| `Breathing` | 缩放缓呼吸 | 1 → 1.025，3600ms | 云团主体、头像 |
| `Wobble` | 轻微旋转摆动 | ±1.6°，3000ms，错相位 | 耳朵、翅膀、图标 |
| `Squash` | 体积守恒挤压 | scaleX/scaleY 互补，`springSpec.snap` | 点击反馈、跳一下 |
| `SparkleField` | SVG 星点/心形随机闪烁 | 4–12 个，错开 300–900ms；`peakOpacity` 可压到 0.5 | 卡面装饰、空态 |
| `IdleEmptyScene` | 云团呼吸 + 低透明度星点，共用一个时钟 | 1 → 1.02，3600ms，4–6 星 | 有吉祥物插画的空态 |
| `DrawOn` | 路径逐笔描出 | `strokeDashoffset`，900–1400ms | 首屏图标入场 |

规则：
- 全部非线性缓动，禁止 `linear`；周期 ≥ 2500ms，避免焦躁。
- 同一屏同时漂移的元素 ≤ 3 个，其余静止，避免“整页在抖”。
- 每个元素相位错开（`stagger.step` 的倍数），禁止同步呼吸。
- 尊重“减弱动效”：直接落终态，不注册循环。
- 动画只用 Reanimated 工作值，不在 JS 线程逐帧 `setState`。

### 3. 使用位置
- 首页：九个入口（六个网格 + 两个工具卡 + 聊天按钮）共用一个 4200ms 时钟；六个网格图标按索引错相摆动，工具卡与聊天按钮幅度略小。问候卡云团 `Breathing`；问候卡角落 5 个低透明度星点（`SparkleField`，2600ms，峰值 0.5）；聊天按钮按压 `Squash`。
- 聊天：助手头像 `Breathing`（1.02 / 3600ms），等待回复时 `SoftFloat`（±2.5dp）；新气泡入场沿用 §2.6。
- 白云日记：“云云此刻的心情”卡右上角 5 个低透明度星点（`SparkleField`，2600ms，峰值 0.5），卡片其它内容静止。
- 空态：空态云团 `IdleEmptyScene`（内部一个时钟同时驱动呼吸与 4–6 个低透明度星点）。纯文字空态保持静止。
- 子页图标：进入时 `DrawOn` 一次（1100ms），之后静止。已接入白云的视线（镜头徽标）、君落秘密包（锁徽标）、设备与同步（轨道装饰）；不循环，也不与其它循环叠加。

### 4. 性能红线
- 同屏循环动画**驱动** ≤ 3 个：`withRepeat` 或 `useIdleClock` 的一次调用计为一个驱动，由同一驱动派生的多个 `useAnimatedStyle` 不重复计数。允许单一共享时钟驱动多个元素（如首页九个入口）。
- 每个动画只驱动 `transform` 与 `opacity`，不动布局属性。
- 列表滚动时不叠加循环动画（滚动结束再恢复）。
- 真机核对：页面静止 10 秒，`dumpsys gfxinfo` 掉帧 < 5%。

## 四、验收规则

按 `UI_REVIEW.md` 的 8 个采样点复拍，其中动画类必须包含：转场连续帧、抽屉弹簧帧、消息入场帧、启动动画连续帧。每次改动后跑 `npm run check`、`npm run test:public`，并在真机核对 `FATAL EXCEPTION` 为 0。
