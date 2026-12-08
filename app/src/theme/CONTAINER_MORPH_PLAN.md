# 生活 / 此刻：多图标容器打开形变（CONTAINER_MORPH_PLAN）

时间：2026-12-08。分支：`optimization/phase-1`。状态：**只读调查 + 方案，未改代码、未提交、未连设备**。

需求原话：

> “生活、此刻这种具有多个图标的按钮打开之后，我希望是图标以一种现代的方式通过非线性的动画轨迹放大到主页，其他按钮退后和模糊以及渐隐。彻底点开之后则是从按钮的位置放大出子页面。”

本文回答四件事：能复用多少现有 morph、模糊到底怎么落地、多个图标用谁当 morph 源、以及分步实施与风险。所有结论以当前源码为准；无法由源码判定的写“未确定”。

---

## 0. 结论摘要

1. **可以复用现有 morph 的骨架，不能直接复用表现层。** `useMorphController` 的单 `progress` 时间线、`curve.*`、`phase/active`、`useScreenTransition({skip})`、减弱动效分支都能复用；`MorphChatHost` 的 0.3–0.66 淡入带和 `ComposerMorphBar` 的胶囊几何是聊天专用的，**不适合**枢纽页“从图标长成整页”。
2. **模糊在本仓库当前技术栈下没有可用的真实现。** 依赖里没有 `expo-blur` / `@react-native-community/blur`（`package.json:39-85`）；RN 0.81 的 Android `filter` 虽然有 `FilterHelper`（`RenderEffect`），但 `BaseViewManager.java:231-236` 的 `setFilter` **只在 `UIManagerType.FABRIC` 时写入**，`app.json:9` 是 `newArchEnabled: false`，Paper 走不到 `LayerEffectsHelper.apply`；iOS Paper 同样被注释为“only for the new renderer”，Fabric iOS 也只做亮度合成、没有 blur；`react-native-svg` 15.15 的 `FeGaussianBlur` 在 Android 原生目录里没有实现。因此 **v1 用“缩退 + 渐隐 + 低饱和云纱（+ 可选柔光晕）”近似景深**；真模糊只在 Skia `BackdropBlur` / 新增 `expo-blur` / 开新架构三者中选，见 §3。
3. **morph 源选“主图标”，不是整组。** 页面从主图标的 96–108dp 矩形长出；子图标是**被动画对象**，沿 2×2 的相对方向错相散开，不参与页面几何。这样生活区（1+4）和此刻区（1+1）可以共用同一套参数。
4. **首页手绘回归与天气连续性都不需要让步。** 首页不加白卡、不改 9 种图标、不动 `useMorphExit` / `useMorphRect('source')` / 区域错相 / `CrossFade separate`；根层 `AppSkyLayer` 在 `transitionHost` 之外（`App.tsx:1907-1918`），方案不触碰它，枢纽页也不新增 `BackgroundSurface`。（首页目前仍自挂一层 `BackgroundSurface`，由天气连续性包处理；本方案同样不动它，详见 §2.5。）
5. **最高风险不是动画，是“返回时枢纽页被立刻卸载”和“整页缩放的帧预算”。** 前者必须让 life/now 在 `phase==='back'` 期间继续挂载；后者要用真机 `gfxinfo` 证明，并预置降级路径。

---

## 1. 现状核对（可复用的与不可复用的）

### 1.1 现有 morph 的实际结构

| 位置 | 事实 |
|---|---|
| `MorphTransition.tsx:63-198` | 一个 `progress` 用 `withSequence(0.12 @ enter, 0.6 @ glide, 1 @ soft)` 串起 120/480/400ms；`active` 只在动画期置 1；`phase` 是 React state |
| `MorphTransition.tsx:233-247` | `useMorphRect('source'\|'target')` 在 `onLayout` 里 `measureInWindow`，写进单槽 `source/target` |
| `MorphTransition.tsx:261-273` | `useMorphExit` 只产出 `opacity + translateY`，idle 时恒等 |
| `MorphTransition.tsx:280-297` | `MorphChatHost` 把目的地透明度映射到 `progress 0.3→0.66` |
| `MorphTransition.tsx:327-394` | `ComposerMorphBar` 用 `source/target` 两个矩形插值宽度、圆角、底色，并让三颗水滴分出 |
| `App.tsx:490`、`765-789`、`791-803` | 只建了一个控制器；`home→chat` 调 `forward()`，`chat→home` 调 `backward()`；`skip: morphing` 让路由转场让位 |
| `App.tsx:1927-1943` | 首页宿主 `absoluteFill`，非 home 且非 morph 时 `dormantHome`（`opacity:0`），morph 期间**保持可见** |
| `App.tsx:2082-2091` | `life` / `now` 是“`screen===` 才渲染”的分支，**没有常驻宿主** |
| `App.tsx:2194-2201` | morph 覆盖层与实测矩形共用同一套窗口坐标（`hostX/hostY`） |

### 1.2 复用判定

| API / 机制 | 判定 | 说明 |
|---|---|---|
| `useMorphController` 的 `progress / active / phase` | **直接复用** | 时间线与聊天共用一套；不新增第二个时钟 |
| `curve.enter / glide / soft / exit` | **直接复用** | 非线性轨迹的“路径形状”用 `sin(πt)`，缓动仍由 `progress` 的 `curve.*` 提供，不引入 `linear` |
| `useMorphRect` | **原样保留** | 聊天胶囊的 `source` 不动；规则 6 依赖它 |
| `useMorphExit` | **直接复用** | 问候卡、聊天按钮、以及**聊天模式**下的四区整体退场不变 |
| `MorphProvider / useMorph` | **直接复用** | 无 Provider 时 no-op |
| `useScreenTransition({skip})` | **直接复用** | 枢纽页打开时同样跳过路由位移 |
| 减弱动效分支 | **直接复用** | `forwardHub` 走同一套“直接落终态” |
| `MorphChatHost` | **不复用** | 淡入带写死 0.3–0.66 且只有 opacity；枢纽页需要从 `scale 0.2` 长到 1 |
| `ComposerMorphBar` | **不复用（但保留）** | 胶囊 → 输入条的几何是聊天专用；只需在 `App.tsx` 用 `kind==='chat'` 把它门控住 |
| `drops` 三颗水滴 | **不复用** | 子图标散开必须由同一个 `progress` 派生，不能再起 `withDelay` 计时器 |

### 1.3 需要扩展的部分

- 控制器增加“意图”：`kind: 'chat' | 'hub' | null`、`hubScreen: 'life' | 'now' | null`。
- 增加锚点表：`anchors: SharedValue<Record<string, MorphRect>>`。`useMorphRect` 只有单槽 `source/target`，塞不下生活/此刻两个区。
- 增加 `forwardHub(screen)`：**不等 target**，立即起跑；聊天仍走 `forward()` 的“等目标测量/900ms 兜底”。
- 增加 `MorphHubHost`、`useMorphAnchor`、`useZoneMotion`、`useMorphVeil`。
- `finish()` 同时清 `kind/hubScreen`；`backward()` 保留意图直到结束（否则返回时枢纽页会卸载）。
- `ComposerMorphBar` 的挂载条件从 `morphing` 改为 `morphing && kind==='chat'`。

---

## 2. 目标形态与几何

### 2.1 两级形态

```
t=0                 选中簇上浮/放大，子图标错相散开
                    ↓
             其他三区 scale↓ + 云纱 + opacity↓
                    ↓
             枢纽页从主图标矩形 scale↑ 到全屏
                    ↓
t=1000ms            图标被页面盖住，页面成为主角
返回：页面缩回图标 → 其他区从云纱里回来
```

### 2.2 三个几何决定

1. **主图标是页面锚点。** 生活区主图标 96–108dp（`HomeScreen.tsx:125-127`），此刻区同为 96–108dp。页面初始缩放 `s0 = clamp(anchor.width / windowWidth, 0.18, 0.34)`，而不是用整簇 206–218dp 去算——否则页面一出现就接近半屏，“从图标长出”的因果读不出来。
2. **主图标放大、整簇淡出。** 只有主图标做 1→1.32 的放大与上浮；2×2 子图标各自沿“远离主图标”的方向散 10–14dp、`scale 1→0.9`、并在 p≈0.4 前淡完。这样不会把 206–218dp 的整簇再放大 30%（生活区在 393dp 屏上本来就已经贴到屏幕左边，整簇放大会被裁掉 ~35dp）。
3. **文字不参与缩放。** 区名/提示只做 `opacity`；主图标做 `translate + scale`。否则“生活”两个字会被拉到 1.3× 再消失，像 UI 缩放事故。实现上 transform 挂在主图标外层，fade 挂在整簇（见 §5.2）。

### 2.3 非线性轨迹

进度值 `p ∈ [0,1]`，`t = clamp(p / 0.42)`；先算“放大后仍留 20dp 边”的目标中心，再走弧线：

```ts
const margin = 20;
const half = anchor.width * 1.32 / 2;
const wantCx = clamp(anchor.cx, margin + half, windowWidth - margin - half);
const inward = wantCx >= anchor.cx ? 1 : -1;       // 朝屏幕中线收
translateX = (wantCx - anchor.cx) * t + inward * 8 * Math.sin(Math.PI * t);
translateY = -30 * t;                               // 单调上浮
scale      = 1 + 0.32 * t;                          // 1 → 1.32（只作用于主图标）
```

- 生活区主图标在 393dp 屏上中心约 x=50、右侧紧跟 2×2 子图标，1.32× 后左缘会到 -21dp；`wantCx` 把它推到 x≈91（+41dp），既不出界，也形成“向画面中心靠”的位移。此刻区主图标本来就靠内，`wantCx` 基本等于原位。
- `sin(πt)` 在直线位移上再叠 8dp 的横向弧：先偏出去、再回正，抽帧能看到弧，不是“直线 + 缓动”。
- 子图标：`translateX/Y = 象限方向 * 12 * fan`、`scale 1-0.10*fan`、`opacity 1-fan`，`fan = clamp((p - 0.06 - i*0.025) / 0.18)`；4 枚在 p≈0.31 前全部散完，避免主图标向右靠时压住还没散开的子图标。
- 其他三区：`translateY -20*r`、`scale 1-0.16*r`、`opacity 1-0.88*r`，`r = clamp((p-0.06)/0.40)`；再沿“远离选中区”的方向额外推 8–10dp，形成退后视差。
- 所有 `p` 本身已经由 `curve.enter/glide/soft` 塑形，因此没有一帧是匀速的。

### 2.4 页面生长

`q = clamp((p - 0.30) / 0.62)`，`s0` 见上；页面起点用主图标在 `p=growStart` 时的中心（上浮约 -21dp、内移按 §2.3 的 `t=0.714` 计算），否则页面会从图标的“原位置”长出、与已经移动的图标错开 20–30dp：

```ts
const tAtGrow = Math.min(1, hubMorph.growStart / 0.42);
const startCx = anchor.cx + (wantCx - anchor.cx) * tAtGrow
  + inward * 8 * Math.sin(Math.PI * tAtGrow);
const startCy = anchor.cy - hubMorph.lift * tAtGrow;
translateX = (startCx - windowWidth  / 2) * (1 - q) + 8 * Math.sin(Math.PI * q);
translateY = (startCy - windowHeight / 2) * (1 - q) - 14 * Math.sin(Math.PI * q);
scale      = s0 + (1 - s0) * q;
opacity    = min(1, q * 8);        // 在图标尺寸处不出现，长到 ~8% 才显影
borderRadius = 22 * (1 - q);       // 起手是一张圆角纸片，落位归零
```

- RN 的 transform 数组按“后写的先作用”处理；顺序必须是 `[translateX, translateY, scale]`，这样位移是屏幕像素、不被 scale 缩放。
- 坐标必须换算到宿主本地：`anchor.cx - hostX`、`anchor.cy - hostY`，宿主宽高优先用自身 `onLayout` 实测（与 `ComposerMorphBar` 的 `hostX/hostY` 同一套坐标系）；直接用 `useWindowDimensions` 会在状态栏/安全区偏移的设备上差几 dp。
- 页面宿主 `absoluteFill` + `overflow:'hidden'`；枢纽页自己的 `SkyScrim`（`SkyScrim.tsx:62-85`）随页面一起缩放，顶部 72dp 透明带会先露出正在退场的首页——这是想要的“从天空里长出来”，不是闪白。
- **不要**给宿主加 `renderToHardwareTextureAndroid`：整页纹理会按缩小后的尺寸缓存，放大到 1 时全页发虚。

### 2.5 天空与天气在 morph 期间

| 层 | 处理 | 原因 |
|---|---|---|
| 根层 `AppSkyLayer`（`App.tsx:1907-1918`） | **完全不动**：不参与 `progress`、不加 transform/opacity | 它在 `transitionHost` 之外，是跨页连续的唯一保障；一动就破功 |
| 首页自挂的 `BackgroundSurface`（`HomeScreen.tsx:674`） | 不参与 morph 的 zone/greeting 样式，保持全屏；直到枢纽页盖住 | 它属于首页宿主；如果把它一起缩/淡，会露出根底色或第二片天空 |
| 枢纽页 `SkyScrim` | 跟随页面缩放，是“内容层”的一部分 | 页面上半部透明、下半部 0.98 不透明，缩放时读作一张纸片长成页面，而不是第二片天空 |
| 天气实例 / `weatherKind` | 不重建、不切换、不在转场期间暂停 | 任何“暂停再恢复”都会让云/雨相位跳一次；morph 只有 1s，保持运行最稳 |
| 首页 `dormantHome` | morph 期间保持 `opacity:1`，`finish` 后回到 0 | 现有逻辑已经用 `!morphing` 门控（`App.tsx:1930`），hub 复用同一个 `morphing` 即可 |

与天气连续性包的交界只有一处：如果它把首页的 `BackgroundSurface` 移走，`HomeScreen` 的 zone 节点位置/尺寸不变，morph 不需要改；如果它把天空层改成 context 下发，`useMorphVeil` 取色的来源要跟着改一行（`skyTheme` prop → context）。**两边都不应在枢纽页新增天气实例。**

---

## 3. 模糊：能力边界与替代方案

### 3.1 能力核对（决定方案的关键证据）

| 路径 | 现状 | 结论 |
|---|---|---|
| `expo-blur` | 不在 `package.json`（全文件搜索无 `blur`） | 需新增依赖 + 原生重建 |
| `@react-native-community/blur` | 不在依赖 | 同上 |
| RN `filter: [{ blur }]` / Android | `FilterHelper.kt:25,45,101` 确实用 `RenderEffect.createBlurEffect`；但 `BaseViewManager.java:231-236` 的 `setFilter` **只在 `UIManagerType.FABRIC` 时把 filter 写进 tag**，`LayerEffectsHelper.apply` 只读这个 tag。`app.json:9` 是 `newArchEnabled: false`（Paper） | **Paper 下不可用**；开新架构会牵动 LiveKit/WebRTC/Skia 的现有 patch，风险远超本需求 |
| RN `filter` / iOS | `RCTViewManager.m:428` 注释“property is only to be used in the new renderer”；Fabric iOS 的 `RCTViewComponentView.mm:986-1013` 只实现亮度合成 | **不可用** |
| `react-native-svg` `FeGaussianBlur` | JS/类型层与 iOS 存在，`android/src/main/java` 下没有滤镜实现 | **Android 不可用**，否决 |
| Skia `BackdropBlur` 2.2.6 | 已是依赖（`WeatherOverlay.tsx:1` 在用），但 backdrop 是否采样 RN 兄弟视图未验证 | 仅作为可选 spike |

> 结论：**在当前 Paper + RN 0.81 + 无 blur 依赖的组合下，没有可靠的真高斯模糊路径。** 不要把 `filter` 写进方案再在真机发现无效；`FilterHelper` 的存在只说明 Fabric 有实现，不代表 Paper 能走到。

### 3.2 v1：零依赖的“景深近似”

用四层叠加，让肉眼读成“退后 + 失焦 + 渐隐”，而不是只缩小：

1. **缩退**：`scale 1→0.84`、上浮 20dp、沿远离选中区的方向再推 8–10dp；
2. **降对比**：`opacity 1→0.12`（不是 0，完全消失会读成“被删掉”）；
3. **低饱和云纱**：四区背后一条全宽 `LinearGradient`（`expo-linear-gradient` 已在依赖里，`SkyScrim` 同款），颜色取当前天空最底色 `sky.colors[sky.colors.length-1]`，4 个 stop：透明 → 0.38 → 0.38 → 透明，整体 opacity `0 → 0.52`，同时 `scale 1 → 1.03`。放在所有区簇**之前**（绘制在下面），所以淡出的图标是“沉进雾里”，不会把选中的图标一起糊住。颜色 alpha 需要 `withAlpha`（目前是 `SkyScrim.tsx:19-25` 的局部函数），建议提到 `skyPages.ts` 或 `utils/color` 共用，避免 P2 复制。
4. **可选柔光晕（bokeh 近似）**：每个非选中主图标背后加一个圆形 `View`（直径约 1.6× 图标），底色取天空色、`opacity 0→0.28`、`scale 1→1.25`，没有描边。它必须挂在**整簇 fade 包装之外**，否则会被簇的 `opacity 0.12` 乘成几乎不可见。若真机上看起来像气泡，就关掉（一个布尔常量）。

云纱和光晕都只驱动 `opacity/transform`，全部由同一个 `progress` 派生，不新增动画时钟。

### 3.3 真模糊需要所有者选一条

| 方案 | 做法 | 代价 / 风险 | 建议 |
|---|---|---|---|
| **A. Skia `BackdropBlur` spike（1 小时）** | `<Canvas>` 覆盖四区，`<BackdropBlur blur={sharedValue}/>` + clip 到非选中区 | 若 backdrop 采不到 RN 兄弟视图就整条作废；Android 上 Skia 与 RN 视图的合成顺序需真机确认 | **先做**，成功则质量最好且不加依赖 |
| **B. expo-blur（需批准）** | `npx expo install expo-blur`；三种簇各盖一个 `BlurView`（共享同一个 zones `blurTarget`），或一个整层 BlurView + 选中图标 hero 覆盖 | 原生重建；SDK 54 的 `blurTarget` 签名要按实际版本核对；每帧可能对 target 做多次快照，性能要实测；选中图标不能被糊，必须有 Sharp 覆盖层 | 仅当 A 失败且所有者接受依赖 |
| **C. 开新架构 + `filter`** | `newArchEnabled: true`，静态模糊层 + 清晰层交叉淡化 | 现有 WebRTC/Skia/Reanimated patch 全部要重验 | **否决** |
| **D. RN-SVG `feGaussianBlur`** | 把图标重写成 `<Svg><G filter>` | Android 无实现 | **否决** |

### 3.4 兜底与验收口径

- 低端机 / iOS 上，v1 本来就不依赖模糊能力，画面不会退化；差异只在“失焦感”强弱。
- 验收时**不要把“高斯模糊”写成硬指标**，否则 v1 必然不通过。可测的指标是：非选中区的包围盒缩小 ≥15%、opacity ≤0.2、背后云纱可见、选中图标保持锐利、没有一帧出现“图标被裁边/糊成色块”。
- 如果所有者坚持“必须看到真模糊”，先批准 A 的一小时 spike；仍失败再讨论 B。

---

## 4. 分阶段时间线

### 4.1 前进（1000ms，`morph.lead/flow = 120/880`）

| 段 | 绝对时间（约） | 进度 p | 曲线 | 关键帧描述 |
|---|---|---|---|---|
| 0 预备 | 0–120ms | 0 → 0.12 | `curve.enter` | 选中主图标先 `scale 1→1.03` 作为点击确认；其他区不动；枢纽页宿主已挂载但 `opacity 0`、`scale s0` 藏在图标后面 |
| 1 上浮 / 退后 | 20–400ms | 0.08 → 0.45 | `curve.glide`（flow 段内） | 选中**主图标**沿 `sin(πt)` 弧线上浮 30dp、放大到 1.32（生活区同时内移约 41dp 以免出界）；子图标向四个象限散开 10–14dp 并缩到 0.9，p≈0.31 前散完；其他三区缩小到 0.84、上浮 20dp、透明度降到 0.12，并被云纱覆盖（可选柔光晕同段出现） |
| 2 页面生长 | 340–705ms | 0.30 → 0.92 | 由 p 派生（flow 段 `curve.glide`） | 页面从主图标矩形 `s0≈0.27` 开始，边放大边向屏幕中心平移，路径有 8dp 的横向弧度；圆角 22→0；`opacity` 在 q<0.02 时为 0，避免在图标尺寸处出现一张小页面 |
| 3 交接 | 395–450ms | 0.44 → 0.58 | 由 p 派生 | 选中簇 `opacity 1→0`；页面此时已覆盖到它的位置，图标成为页面视觉锚点而不是残影 |
| 4 落位 | 705–1000ms | 0.92 → 1 | flow 段尾部（`curve.glide` 减速归零） | 页面到全屏；云纱保持 0.52；其他三区已不可见；glide 尾部减速到零斜率，不再有新动作 |

**流是单段**：旧的 `travel/settle` 两段在 p=0.6 处造成 0 → 4.5/s 的速度断点，页面生长中段的“顿挫”正源于此；现在图标弧线、页面生长与落位共用一段 `curve.glide`，两端零斜率，与 `预备` 的零斜率终点和终态静止速度连续。

关键帧抽样点（15fps 录屏能覆盖）：0 / 150 / 300 / 450 / 600 / 800 / 1000ms。

### 4.2 返回（1000ms，前进的镜像：`flow` 跑 `mirror(curve.glide)`、`lead` 收 `mirror(curve.enter)`）

| 段 | 绝对时间（约） | 进度 p | 曲线 | 关键帧描述 |
|---|---|---|---|---|
| 0 镜像流 | 0–880ms | 1 → 0.12 | `mirror(glide)` | 页面沿生长路径缩回：圆角回来，选中簇在 0.58→0.44 淡回，p=0.30 时页面回到 `s0` 且 `opacity→0`——肉眼看到“页面缩回按钮”；其他三区从 0.84/0.12 回到 1/1，云纱归零；聊天水滴在前 ~300ms 内倒序回缩（`morph.retract`） |
| 1 镜像交接 | 880–1000ms | 0.12 → 0 | `mirror(enter)` | 首页 greeting、聊天按钮按 `useMorphExit` 时间表回来；`mirror(enter)` 以斜率收尾，是开场“弹出”的镜像——返回带着与开场离开时同样的脆落定 |

**返回是镜像，不是第二条时间线**：旧的 `close/return` 两段 `curve.exit` 设计以 ∞ 斜率撞上 0.45 再从 0 重启，返回段顿挫正源于此；现在镜像曲线重放前进的速度剖面，任何中间点都没有 slam-to-stop。中途反向（p 未到 1 时触发 backward）按剩余距离缩放 `flow` 镜像段时长，返回不会变慢动作。

**返回实现的三个不变量**（小米 14 录屏抽帧取证，2026-12-09；违反任何一条都会复现「home 已出现、枢纽页瞬消」的硬切）：

1. **morph 调用先于 `setHistory`**：`navigate('home')` / `goBack()` 先 `morph.backward(zone)` 再翻 history。顺序颠倒会产生 `screen='home' && phase='idle'` 中间帧，`MorphHubHost` 卸载重挂载、width 归零，页面瞬消一帧。
2. **宿主尺寸缓存 `boxes`**：`MorphHubHost` 的 onLayout 把宽高写进控制器的 `boxes` SharedValue；`pageStyle` 在本地 width=0 时回退缓存值，重挂载不空几何。
3. **`finish()` 由尾段 `withTiming` 的 onEnd 驱动**，固定定时器只作 +1000ms 安全网——UI 线程阻塞时固定定时器会截断动画（实测 p=0.405 截断）。worklet 回调内必须 `runOnJS(finish)()`：直接调 JS 闭包会进程崩溃（`CppException: Object is not a function`）。

### 4.3 与其他时长的关系

- 前进 1000ms 与聊天 morph 相同，`audit-motion` 规则 5 的 900–1100ms 窗口不用改。
- 返回 = 前进的镜像，同 1000ms 窗口；审计护栏改为“反向必须镜像”（规则 5 检查 `flowMirrorEasing/leadMirrorEasing` 接线，并禁止 `close/return` token）。
- 若所有者希望枢纽页更快，可把 `morph.lead/flow` 调低（双向一起变，镜像关系保持），但需要同步调规则 5 的窗口，属于审计改动，默认不做。

---

## 5. 需要新增 / 扩展的 API

### 5.1 控制器

```ts
export type MorphKind = 'chat' | 'hub';
export type ZoneAnchor = MorphRect;

export type MorphController = {
  // ...现有字段
  kind: MorphKind | null;                 // React state，App 用它门控覆盖层
  hubScreen: 'life' | 'now' | null;       // React state
  anchors: SharedValue<Record<string, ZoneAnchor>>;
  forward: () => void;                    // 语义不变：聊天，等 target/900ms 兜底
  forwardHub: (screen: 'life' | 'now') => void; // 立即起跑，不等 target
  backward: () => void;                   // 通用；保留 kind/hubScreen 直到 finish
};
```

实现要点：

- `forward()` 与 `forwardHub()` 都要先写 `kind`（`'chat'` / `'hub'`）和 `hubScreen`（仅 hub），再起跑；两者互斥，起跑前 `cancelAnimation` 并清掉另一个意图。
- `forwardHub` 与 `startTimeline` 共用同一段 `withSequence`，但跳过 `target.value` 等待分支；`drops` 在水滴未挂载时照常写值即可（或按 `kind` 跳过）。
- `useMorphController` 的 `useMemo` 依赖要加入 `kind/hubScreen`，否则 `HomeScreen` 拿不到“当前是 hub morph”，逐区样式不会切换。
- `finish()` 里 `setKind(null); setHubScreen(null)`；`backward()` 不清，等 `finish` 清。
- 减弱动效分支同样要 `setKind(null); setHubScreen(null)`，否则 `App` 会一直以为还在 hub morph，`ComposerMorphBar`/指针状态都不对。
- 无锚点时 `forwardHub` 不启动、直接硬切（兜底），避免用 `{0,0}` 把页面从左上角拉出来。

### 5.2 新原语

| API | 签名 | 作用 |
|---|---|---|
| `useMorphAnchor(key)` | `(key: 'life'\|'now') => { ref, onLayout }` | 把**主图标**的 `measureInWindow` 写进 `anchors[key]`；`key` 直接用 `HOME_ZONES` 的 zone key（life/now 同名） |
| `useZoneMotion(zoneKey, subIndex?)` | 返回 `{ fadeStyle, motionStyle }` | 选中：主图标弧线上浮 + 1.32、子图标错相散开；未选中：退后 + 渐隐 + 云纱；聊天 morph 时返回恒等（让原 `zonesExit` 继续生效） |
| `useMorphVeil(skyColor)` | 返回 `AnimatedStyle` | 云纱带 opacity/scale；`kind!=='hub'` 或 idle 时恒等 |
| `MorphHubHost({ zoneKey, children })` | 组件 | 页面宿主的 scale/translate/radius/opacity；idle 时严格恒等 |

> `useZoneMotion` 的两级用法：`sub === undefined` 返回簇级 `fadeStyle`（整簇 opacity）与**主图标**的 `motionStyle`（弧线/放大）；`sub` 为数字时只返回该子图标额外的扇形偏移与缩放，父级 opacity 会自然叠加，不重复计算。子图标必须抽成独立组件（`ZoneSubIcon`）再调用，避免在 `.map` 里按条件调用 hooks。

> `useZoneMotion` 需要读 `anchors[hubScreen]` 才能算“远离选中区”的径向位移；首帧若锚点缺失则退化为只上浮/缩放，不影响主效果。

### 5.3 与现有样式的关系

- `HomeScreen` 的 `zonesExit = useMorphExit(...)` **保留**，但只在 `kind !== 'hub'` 时挂到 `zonesSection`；`kind === 'hub'` 时由 `useZoneMotion` 逐区驱动。
  - 这样聊天 morph 的视觉逐帧不变，规避回归。
- `greetingExit`、`chatExit` 两种 morph 都继续用（枢纽打开时问候卡和聊天按钮同样退场）。
- `useMorphExit` 的 `active===0` 恒等保护不变，枢纽页静止时首页样式完全不受影响。

### 5.4 `App.tsx` 的接线

```ts
// navigate() 内
if (top === 'home' && nextScreen === 'chat') morph.forward();
else if (top === 'home' && (nextScreen === 'life' || nextScreen === 'now')) {
  morph.forwardHub(nextScreen);
} else if (nextScreen === 'home' && (top === 'chat' || top === 'life' || top === 'now')) {
  morph.backward();
}
```

- `LifeHubScreen` / `NowHubScreen` 的返回按钮走的是 `navigate('home')`，不是 `goBack()`；两条路径都要触发 `backward()`，否则点左上角返回会硬切。
- 渲染条件（关键）：

```tsx
{screen === 'life' || (morph.kind === 'hub' && morph.hubScreen === 'life' && morphing) ? (
  <MorphHubHost zoneKey="life">
    <InsetsSafeAreaView style={styles.safeArea}><LifeHubScreen navigate={navigate} /></InsetsSafeAreaView>
  </MorphHubHost>
) : null}
```

否则 `navigate('home')` 的那一帧 `screen` 已变成 home，枢纽页会先卸载，返回动画没有“缩回去”的对象。

- 覆盖层门控：`{morphing && morph.kind === 'chat' ? <ComposerMorphBar ... /> : null}`。
- `pointerEvents`：morph 期间枢纽宿主 `'none'`，结束后 `'auto'`；避免动画中途误触列表。

---

## 6. 文件清单与所有权建议

| 文件 | 改动 | 建议所有权 | 依赖 |
|---|---|---|---|
| `app/src/components/motion/MorphTransition.tsx` | 扩展控制器（kind/hubScreen/anchors/forwardHub）；新增 `useMorphAnchor` / `useZoneMotion` / `useMorphVeil` / `MorphHubHost`；`ComposerMorphBar` 不动 | **动效 owner（P1）** | 无；必须最先冻结 API |
| `app/src/theme/motion.ts` | 新增独立块 `export const hubMorph = { margin, lift, bow, scale, recedeScale, recedeRise, recedeOpacity, veil, pageBow, pageLift, growStart, growSpan }`；不要塞进现有 `morph` 对象 | P1 | 无 |
| `app/src/screens/HomeScreen.tsx` | 抽出 `ZoneCluster`（保持 `const MainIcon = HOME_ZONE_ICONS[zone.icon]`、`const SubIcon = ...`、`HOME_ZONES.slice(...)` 等审计字符串原样）；主图标外包 anchor View 与 motion View；整簇挂 fade；四区背后加云纱 | **首页 owner（P2）** | P1 的 API |
| `app/App.tsx` | `forwardHub` / 返回接线；life/now 常驻宿主；`ComposerMorphBar` 门控；`pointerEvents` | **导航 owner（P3）** | P1；P2 的 `MorphHubHost` 用法 |
| `app/src/screens/LifeHubScreen.tsx` / `NowHubScreen.tsx` | 可选：页头加 40dp 锚点图标（life 用 `vectorHomeIcons.memory`，now 用 `vectorHomeIcons.focus`），让“图标成为页面视觉锚点”在落位后仍可读；不写任何动画逻辑 | **枢纽页 owner（P4）** | 可独立 |
| `app/scripts/audit-motion.mjs` | 新增规则 8：`forwardHub` / `MorphHubHost` / `useMorphAnchor` 必须存在，`App.tsx` 必须接 life/now，`hubMorph` 前进 900–1100 / 反向 ≥800；规则 5/6 不动 | **工具 owner（P5）** | P1–P3 |
| `app/scripts/audit-home-no-scroll.mjs` | 只在抽组件后复核 13 项；若正则被拆散，需所有者同意后放宽到“同一文件内存在” | P5 | P2 |
| `app/src/theme/MOTION_DESIGN.md` | 新增 §2.10「容器形变」并指向本文；§2.8 复用表补一行 | P1（文档） | 实施后回填 |
| `app/src/theme/CONTAINER_MORPH_PLAN.md` | 本文 | 已由本调查产出 | — |

**并行边界**：P1 不落地，P2/P3 不要动；P2 与 P3 可并行，但 `MorphHubHost` 的 props 以 P1 冻结签名为准；P4 完全独立；P5 等代码稳定后一次补齐。

> 若把 `withAlpha` 从 `SkyScrim.tsx` 提到共享模块，会额外改 `app/src/theme/skyPages.ts`（或 `utils/color`）一行；与天空包有轻微交叉，建议由 P1 顺手完成，避免 P2 复制颜色工具。

---

## 7. 与现有约束的兼容性

| 约束 | 如何不破坏 |
|---|---|
| 首页手绘回归（`HOME_HANDDRAWN.md`） | 不加白卡；9 种图标映射不动；主图标仍 96–108dp；2×2 / 1×4 布局不动；只给图标增加 transform 与 opacity |
| 首页无滚动 / 13 项审计 | `HOME_ZONES.slice`、`MainIcon/SubIcon`、`zoneSubGrid flexWrap` 等字符串保留；抽组件时整体搬移，不重命名 |
| 聊天 morph（规则 5/6） | `forward/backward` 语义不变；`useMorphExit`、`useMorphRect('source')` 原样保留；`ComposerMorphBar` 只是加门控 |
| 区域错相浮动 | `IdleMotif` 与共享 `idleClock` 不动；morph 的 transform 挂在 `IdleMotif` 内层，叠加而不是替换 |
| `CrossFade separate` | 不改 `HomeClock` / 白云标题 / 状态行；morph 期间它们随 greeting 退场，与现状一致 |
| 天空 / 天气连续性（`SKY_CONTINUITY_PLAN.md` S2） | `AppSkyLayer` 在 `transitionHost` 外，方案不触碰；枢纽页不自挂 `BackgroundSurface`；`SkyScrim` 只在页面内缩放，根天空保持静止；不新增天气实例 |
| 减弱动效 | `forwardHub` 与 `forward` 共用“直接 progress=1、active=0”分支；`MorphHubHost` idle 恒等，直接落到全屏 |
| 动效驱动数（规则 4） | 新增样式全部由一次性 `progress` 派生，不新增 `withRepeat`；首页仍是 3 个循环驱动 |
| 导航栈 | 不新增路由、不改 `ScreenName`；history 与返回键行为完全不变，morph 只接管表现层 |

**跨包冲突点（必须提前对齐）**：`HomeScreen.tsx:674` 目前仍包着 `BackgroundSurface`，而根层已有 `AppSkyLayer`（`App.tsx:1907-1918`）。天气连续性包如果移除这层，P2 的 rebase 需要同步；如果保留，也不要再往枢纽页加第二份天气。

---

## 8. 风险

### 8.1 模糊（设计风险）

- **没有真实现**：Paper 下 `filter` 不生效、RN-SVG 滤镜 Android 无实现、依赖里没有 blur 库。v1 只能做“景深近似”。如果所有者把“高斯模糊”写成硬指标，v1 不通过，必须先批 Skia spike 或 expo-blur（§3.3）。
- **近似方案的读感**：缩退 + 渐隐 + 云纱在 15fps 抽帧下能看到“退后、变淡、沉入云层”，但**不是**失焦。加柔光晕能补一点 bokeh 感，也可能看起来像气泡；P2 真机抽帧后二选一。
- **不承诺逐帧模糊**：不要试图用 `setState` 或 JS 定时器逐帧改半径；那会把 JS 线程拖进动画，违反现有“动画只用 Reanimated 工作值”的约束。

### 8.2 Android 性能

- 整页 scale 会重放整棵显示列表（10 行列表 + `SkyScrim` 渐变 + 页面文字），650ms 内每帧都重绘；Xiaomi 14 应无压力，但低端机可能掉帧。目标：整页 scale < 8ms/帧。
- 云纱是单个全宽 `LinearGradient`，光晕是最多 3 个圆角 `View`；都只驱动 `opacity/transform`，成本远低于复制图标层或做离屏模糊。
- 不达标的降级顺序：
  1. 去掉柔光晕，只留缩退 + 渐隐 + 云纱；
  2. `s0` 提到 0.5、生长时间缩到 450ms（页面少走一段）；
  3. 生长改为“纸片占位”：先只放大一张纯色/渐变 sheet，到 0.85 再一次性淡入真实页面；
  4. 完全放弃页面 scale，只保留图标放大 + 页面淡入（会损失“从按钮长出”的因果，作为最后手段）。
- 不要用 `renderToHardwareTextureAndroid` 缓存整页纹理，否则全屏时会发虚。
- 首次进入时枢纽页要现场 mount（`LifeHubScreen` 的 ScrollView + 10 行），可能与第一段动画抢帧；`morph.lead = 120ms` 是缓冲，但不是保证。必要时在首页空闲时预挂载一个 `opacity:0` 的宿主（需评估常驻成本）。

### 8.3 与现有 morph 的叠加冲突

- 同一个控制器如果 `kind` 不清，聊天覆盖层会在枢纽 morph 时挂出来 → 必须门控，并在 `finish` 清空。
- `zonesExit`（整段退场）与 `useZoneMotion`（逐区）同时生效会双重缩放/双重淡出；用 `kind === 'hub'` 二选一。
- 返回时 `phase` 与 `screen` 的更新必须同批（都在 `navigate` 回调里），否则会先渲染一帧 home、卸载枢纽页。
- 硬件返回走 `goBack()`，页头返回走 `navigate('home')`；两条路径都必须命中 `backward()`，漏一条就是硬切。
- 快速连点：morph 期间枢纽页 `pointerEvents: none`；硬件返回中途触发 `backward()` 时 `cancelAnimation` 从当前值继续，理论安全，需真机点一次确认。

### 8.4 审计脆弱性

- `audit-home-no-scroll` 用正则在整文件里找 `const MainIcon = ...`、`HOME_ZONES.slice(...)`、`zoneSubGrid` 的 `flexWrap`。抽 `ZoneCluster` 时这些字符串必须原样保留在同一文件，否则 13 项会掉。
- 新增 `hubMorph` 后，`audit-motion` 的 `morph` 块正则只匹配 `export const morph`，不会误吃 `hubMorph`；但规则 5 的“900–1100ms”只覆盖聊天，需新增规则 8 才能守住枢纽时长。

### 8.5 视觉细节

- 主图标 1.32× 的边界由 §2.3 的 `wantCx` 夹住：生活区会右移约 41dp、此刻区基本不动；抽帧要确认子图标在 p≈0.31 前散完，不与右移的主图标压叠。
- 子图标散开 10–14dp 会超出簇的布局盒；外层 `View` 不要设 `overflow: hidden`，否则扇形会被切掉。
- 云纱颜色取天空底色的做法在极端渐变（正午最亮 / 深夜最暗）下都应成立，但 `skyTheme` 每次渲染都是新对象；把它 memo 后再传给 `useMorphVeil`，避免 worklet 每帧重捕获。
- 主图标上浮 30dp 后可能顶到问候卡；问候卡此时正在退场，允许短时重叠，但抽帧要确认没有“字压图标”的脏帧。

---

## 9. 分步实施建议

| 步骤 | 内容 | 验证 | 回退 |
|---|---|---|---|
| **S0 基线** | 不改代码，录 home → life → home、home → now → home，15fps；抽 0/150/300/450/600/800/1000ms，确认当前是硬切 | 得到对照帧 | — |
| **S1 原语** | `MorphTransition` 扩展 + `hubMorph` token；App 仍不接线（`forwardHub` 无调用者），跑 `npm run check` | typecheck + `audit:motion` 全绿 | 删新增块 |
| **S2 首页** | 抽 `ZoneCluster`、主图标 anchor、逐区 motion、云纱；聊天 morph 逐帧对比 S0（必须不变） | home↔chat 抽帧；`audit:home-no-scroll` 13/13 | 恢复单段 `zonesExit` |
| **S3 接线** | `App.tsx` 三条返回路径 + `MorphHubHost` + 覆盖层门控 | home↔life↔now 录屏抽帧；减弱动效硬切 | 移除 life/now 的 morph 分支 |
| **S4 性能/收口** | `gfxinfo`、首次 mount 抖动、zIndex 遮挡、云纱颜色昼夜 | 掉帧 <5%；无脏帧 | 按 §8.2 降级 |
| **S5 文档/护栏** | 规则 8、`MOTION_DESIGN.md §2.10`、验收截图归档 | `npm run check`、`test:public` | 单文档回退 |

---

## 10. 验收方式（录屏抽帧）

沿用 `MOTION_DESIGN.md:80` 与 `MOTION_ACCEPTANCE.md` 的做法：真机 1080×2400 / 440dpi，`adb shell screenrecord --time-limit`（或 15fps 录屏），`ffmpeg -vf fps=15` 抽帧；关闭系统窗口动画（`window_animation_scale` / `transition_animation_scale`），保留 `animator_duration_scale`。

### 10.1 前进（home → life，home → now 各一遍）

| 判据 | 期望 |
|---|---|
| 选中图标 | 第 150–450ms 之间出现 `sin` 弧线：先朝中线偏 ~10dp 再回正，scale 连续到 ≥1.25，不是直线位移 |
| 其他三区 | 同一时间段包围盒缩小 ≥15%，中心点位移 ≥15dp，opacity ≤0.2（“退后 + 渐隐”）；背后云纱可见；若启用柔光晕，能看到图标边缘向外扩散的淡光，但不得出现硬边气泡 |
| 选中图标 | 在所有帧保持锐利、不被云纱压灰；缩放曲线连续，不出现一帧内 1.0→1.3 的跳变 |
| 页面首帧 | 第一帧可见页面的矩形中心与主图标中心误差 ≤ 12dp；宽度 ≤ 0.35 × 屏宽 |
| 页面生长 | 从首帧到全屏之间至少有 6 帧中间态（15fps 下 ≥400ms），不允许 2 帧内跳满 |
| 交接 | 页面覆盖到图标位置后，图标不再以残影形式独立可见；无“两个标题同时存在”的糊帧 |
| 终态 | 1000ms 后页面全屏、首页不可见；状态栏/天空颜色与打开前连续 |

### 10.2 返回（life → home，now → home）

- 返回是前进的镜像（1000ms，`mirror(glide)` + `mirror(enter)`），任何中间点不得出现 slam-to-stop；页面先缩到图标位置（可见“缩回按钮”），再淡出；其他三区从雾里回到 1.0，回程中不得出现云纱或透明度突变；不允许出现 home 已出现、枢纽页瞬间消失的帧。
- 左上角返回与硬件返回各测一次。

### 10.3 兼容与护栏

- home ↔ chat 的 morph 与 S0 对照：形态、时长、落位一致，允许相位差 1 帧；`ComposerMorphBar` 的几何不变。
- 减弱动效：进入/返回都是直接落终态，无中间帧。
- `npm run check` 全绿（新增规则 8）；`npm run test:public` 全绿。
- `dumpsys gfxinfo`：morph 期间掉帧 < 5%（`MOTION_DESIGN.md:299`）；首页静止 10 秒不劣化。
- 白昼 / 夜间各录一组，确认云纱颜色不出现“亮色卡片”或“黑块”。

---

## 11. 需要所有者决定

| # | 事项 | 选项 | 建议 |
|---|---|---|---|
| 1 | **模糊的实现口径** | A 接受“缩退 + 渐隐 + 云纱（+ 柔光晕）”的景深近似（零依赖）；B 先做 Skia spike，成功就用真模糊；C 新增 expo-blur（原生重建 + 选中图标 Sharp 覆盖层）；D 开新架构用 `filter` | 建议 A 先落地并录屏；如所有者坚持真模糊，先批 B 的一小时 spike。C 代价最大；D 否决 |
| 2 | **选中图标是否要飞到屏幕中心** | 原地弧线上浮（页面从原矩形长出）；或先飞到中心再长页面 | 原地弧线。飞中心会让“从按钮位置长出”失去参照 |
| 3 | **枢纽页是否加页头锚点图标** | 保持现有 `AppHeader`；或在标题旁加 40dp 图标，落位后仍有“图标变页面”的记忆 | 建议加，但放在 P4，可独立回退 |
| 4 | **聊天 morph 是否也改成逐区退场** | 保持现状（整段 `zonesExit`）；或统一为逐区（视觉更细，但要重录聊天验收） | 保持现状，避免一次改两条链路 |
| 5 | **枢纽 morph 时长** | 与聊天一致 1000/940ms；或更短 820/760ms | 一致。更短会牺牲“页面生长”的可读性，还要改审计窗口 |
| 6 | **首次进入是否预挂载枢纽页** | 现场 mount；或空闲时预挂（常驻成本） | 先现场 mount，S4 用 gfxinfo 决定 |
| 7 | **iOS 是否纳入本次验收** | 只验 Android 16；或要求 iOS 也有同等模糊 | 只验 Android。iOS 的 v1 只有云纱近似；要真模糊只能另装 expo-blur |

---

## 12. 未确定事项

- Skia `BackdropBlur` 在本工程（Paper + RN 0.81 + Skia 2.2.6）下是否采样 RN 兄弟视图；必须真机 spike。
- expo-blur 在 SDK 54 的 `blurTarget` / `intensity` 实际签名与 Android fallback 行为；需查对应版本文档。
- 整页 scale 在 Xiaomi 14 上的实际帧时间；`SkyScrim` 渐变 + 10 行列表的组合是否在 650ms 内稳定 60fps。
- `measureInWindow` 对包在 `IdleMotif`（有 translateY ±3dp）里的主图标返回的是否含环境位移；若不含，锚点会有 3dp 级偏差，验收容差 12dp 可吸收。
- 柔光晕在真机上是否读作“失焦高光”而不是“气泡”；P2 抽帧后决定开关。
- 天气连续性包对 `HomeScreen` 的 `BackgroundSurface` 的最终处置；本方案假设它不被移除，也不新增。

---

## 13. 证据索引

- 现有 morph：`app/src/components/motion/MorphTransition.tsx:63`、`:233`、`:261`、`:280`、`:327`；`app/App.tsx:490`、`:765-789`、`:791-803`、`:1888-1902`、`:1927-1943`、`:2082-2091`、`:2194-2201`
- 首页四区与手绘：`app/src/screens/HomeScreen.tsx:125-134`、`:163-173`、`:456-472`、`:767-863`、`:875`；`app/src/theme/HOME_HANDDRAWN.md:18-43`
- 动效语言：`app/src/theme/motion.ts:4-16`、`:43-62`；`MOTION_DESIGN.md` §2.8、§3、§4
- 审计：`app/scripts/audit-motion.mjs:239-309`；`app/scripts/audit-home-no-scroll.mjs:74-100`、`:154-196`
- 天空：`app/src/components/sky/AppSkyLayer.tsx:27-43`；`app/src/components/sky/SkyScrim.tsx:62-85`；`SKY_CONTINUITY_PLAN.md` §1.1、§2.1
- 模糊能力：`app/package.json:39-85`（无 blur 依赖）；`app/app.json:9`（`newArchEnabled: false`）；`app/node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/uimanager/BaseViewManager.java:231-236`（`setFilter` 只在 `UIManagerType.FABRIC` 写 tag）、`:680-687`（只读 tag）；`.../uimanager/FilterHelper.kt:25,45,101,376`（Fabric 的 RenderEffect 实现）；`app/node_modules/react-native/React/Views/RCTViewManager.m:428`（iOS Paper 仅新渲染器）；`app/node_modules/react-native/React/Fabric/Mounting/ComponentViews/View/RCTViewComponentView.mm:986-1013`（iOS Fabric 只做亮度）；`app/node_modules/react-native-svg/android/src/main/java`（无滤镜实现）；`app/node_modules/@shopify/react-native-skia/src/renderer/components/backdrop/`（`BackdropBlur` 存在，行为未验证）

## 12. 所有者决定（2026-12-08）

| # | 事项 | 决定 |
|---|---|---|
| 1 | 模糊口径 | **先用景深近似**：非选中区 scale 1→0.84 + 上浮 20dp + opacity 1→0.12，背后加云纱；零依赖。Skia spike 留作后续评估 |
| 2 | 图标轨迹 | **原地弧线上浮**：沿 sin 弧线上浮约 30dp、放大 1.32×，从按钮原位置长出页面 |
| 3 | 枢纽页锚点 | **加 40dp 锚点图标**，作为 morph 视觉落点，可独立回退 |
| 4 | 聊天 morph | 保持现状，不统一改成逐区退场（避免重录聊天验收） |
| 5 | 时长 | 先按 1000/940ms 实现，真机抽帧后按可见性调整 |
| 6 | 预挂载 | 不预挂载；S4 用 gfxinfo 决定 |
| 7 | iOS | 本次仅 Android；iOS 在 v1 只有云纱，不单独适配 |

> **2026-12-09 更新（#5 时长）**：真机录屏发现前进中段（p=0.6，travel→settle 边界）与返回段（close→return 边界，∞ 斜率撞 0.45）各有一处 slam-to-stop 顿挫。改为：前进合并为单段 `flow`（`curve.glide`，两端零斜率），返回 = 前进的镜像（控制点关于 (0.5,0.5) 反射），双向均 1000ms。`morph.travel/settle/close/return` token 删除，审计规则 5/8 同步。详见 §4.1/§4.2 与 `MOTION_DESIGN.md` §2.8。
