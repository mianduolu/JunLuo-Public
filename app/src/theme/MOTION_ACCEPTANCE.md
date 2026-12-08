# 动效验收记录（终验）

时间：2026-12-08。设备：AOSP AVD `junluo-debug` / `emulator-5560` / Android 16 / 1080×2400 @440dpi，adb 端口 5038。

## 证据可信度约定

从这一轮起：**动效验收报告必须附设备 APK 构建哈希或 lastUpdateTime，否则证据不采信**。此前有多轮录屏因未锁定构建而结论被推翻。

## 一、形态转场（MOTION-1 / `4a031dc`）

"来说说话吧" → 聊天输入条的形态转场。10 帧录屏在 `screenshots/after-unify/motion/morph/`。

| 帧 | 可见变化 |
|---|---|
| 03-bar-travel | 首页上浮淡出，胶囊上移收缩 |
| 05-actions-split | 输入条落位，＋/录/发送错相分出 |
| 08-back-travel | 逆过程：聊天淡出、首页浮回、胶囊退回 |

前进 1000ms / 返回 940ms，全非线性。减弱动效 300ms 直接落终态。**判定：通过（连续形变，非硬切）**。

## 二、刷新交叉淡入（MOTION-2 / `94b5e00` → MOTION-3 / `cd4e19a`）

### 过程
1. 首轮抽帧拍到设置页，证据无效。
2. 二轮证明"无空白帧"，但发现**重影**：旧标题与新标题同 y 叠化，f048–f052 糊成一团（对应 MOTION-2 的"旧层不透明垫底 + 尾部整层移除"）。
3. MOTION-3 修复：新增 `CrossFade separate`，旧层上移 8dp 淡出、新层从下方 8dp 落位，三个文字槽位接入。

### 终验（修复后构建）
- HEAD `cd4e19a`，构建产物 2026-12-08 18:22:18，89,056,672 B。
- 设备 `base.apk` md5 **与本地构建完全一致**（`6c4b4dfa…a914`）。
- 帧序列 `screenshots/after-unify/refresh/l1/ghost-fixed/v4/`，拼图 `ghost-fixed-strip.png` / `ghost-fixed-strip-zoom.png`，逐帧判定 `VERIFY_FINAL.md`。

| 帧 | 旧 opacity | 旧 dy | 新 opacity | 新 dy |
|---|---|---|---|---|
| f059 | 1.00 | 0 | 0.00 | — |
| f060 | 0.78 | -5 | 0.00 | — |
| f061 | 0.16 | -19 | 0.72 | +6 |
| f062 | 0.07 | — | 0.89 | +2 |
| f063 | 0.02 | — | 0.97 | 0 |
| f065 | 0 | — | 1.00 | 0 |

五项判定：旧文案逐帧变淡 **是**；旧文案上移 **是**；新文案从下方落位 **是**；同 y 重影 **否**；空白帧 **无**。

**判定：通过（重影消除）。**

#### 第二份独立复核（关系统窗口动画，排除干扰）

`ghost-fixed/VERIFY.md`，构建同为 `cd4e19a`（md5 `6c4b4dfa…` 一致）。第一次录屏因系统窗口动画（整窗 0.86→1.0）与 320ms 淡变重叠而作废；第二次只关 `window_animation_scale` / `transition_animation_scale`，不关 `animator_duration_scale`：

| 帧 | 旧文案 | 新文案 |
|---|---|---|
| f017 | 100%，dy 0 | 未出现 |
| f018 | 23%，dy −17px | 73%，dy +6px |
| f019 | 5%，dy −21px | 93%，dy +1px |
| f020+ | 0 | 99→100%，dy 0 |

两层至少错开 23px，无同 y 糊字、无空白帧；两轮独立触发（20:30 整点轮换 + 21:00 前台重算）结论一致。收尾已恢复动画 scale 1/1、`auto_time=1`。

一份拼图曾被覆盖，已用原脚本从 `v4/` 原始帧重新生成还原（`ghost-fixed-strip.png`，530×3832），与 `VERIFY_FINAL.md` 一致。

### 仍未覆盖
- 后台 AI 状态行本轮文案未变，该槽位没有过渡可判（代码接线已审计通过）。
- 云形态 `cloudForm` 由模型写入，自动 AI 关闭且无模型连接，无法触发，未伪造。
- 记忆列表的 `LinearTransition` 只有代码与审计证据，未拿到抽帧。
- 页头 220ms tone 只看到两态，未拿到中间帧。

## 三、首页九种图标恢复（HOME-7 / `16b6c0c`）

此前把九种手绘插画踩平成两种（云团+道具），是设计倒退。已恢复：白云气泡、生活读书云 + 羽毛笔/钱包/日历/礼盒、此刻专注卡 + 时间轴纸页、我的手绘齿轮。两张截图在 `screenshots/after-unify/home-icons-restored/`。

`audit:home-no-scroll` 增至 13 项，新增"首页必须 ≥9 种不同 icon""禁止退回 character/zoneProps"等断言，防止再犯。

## 四、工具链状态

`npm run check` exit 0；全量 eval 42/42；`npm run test:public` 29/29；工作区干净。

## 五、morph 顿挫修复与镜像返回（MORPH-2）

时间：2026-12-09。设备：小米 14 `f37731a3`（arm64，root）。构建：release APK 4 变体，mtime 2026-12-09 02:51:47；设备 `base.apk` md5 **`5ABF01713966A55F86499EB080A504A4`** 与本地完全一致，lastUpdateTime `2026-12-09 02:52:03`，versionName 1.0.2。签名复用试用签名（junluo-test），`pm install -r` 兼容。

### 顿挫根因与修复

旧设计把 `morph.flow` 拆成 travel/settle 两段、p=0.6 处分界 → 分界点速度不连续 → 中段停顿（用户可感知）。修复为单段 `morph.flow = 880`（`curve.glide = [0.42, 0, 0.22, 1]`，两端零斜率）；前进 = lead(120, enter) + flow(880, glide) = 1000ms。`morph.travel/settle/close/return` 全部删除，`audit-motion.mjs` 规则 5/8 钉死镜像设计。

### 镜像返回设计

子页面返回首页 = 打开动画的严格逆动画：

- `mirrorEasing(bezier) = Easing.bezier(1-b[2], 1-b[3], 1-b[0], 1-b[1])`；
- backward = flow 镜像 1→0.12（880ms）+ lead 镜像 0.12→0（120ms）= 1000ms，与前进等长；
- `from > 0.12` 按剩余距离缩放 flowMs；`0.02 < from ≤ 0.12` 单段 lead；安全网 = 段时长 + 1000ms；
- 落定页返回走完整镜像（`finish()` 不归零 progress，backward 读 from=1）；
- chat 返回补 kind 门控：`backward()` 非 hub 分支设 `kind='chat' + hubScreen=null + kindSync/hubSync`，`finish()` 落定时清除，reducedMotion 分支一致；
- drops 回缩保留 `curve.exit`/`reverseEasing`；消费端全部由 progress 阈值派生，镜像时间线无需改消费端。

### 判读证据（录屏抽帧，小米 14 screenrecord ~119fps VFR）

判读脚本：`mirror-check.js`（page% 与参考帧中心色 tol 26 的像素占比、SLAM=|vel|>12、DIFF>60、PLATEAU=|vel|<0.4 连续≥3 帧、MIRROR=归一化曲线平均绝对误差）；30fps 降采样粗扫 + 60fps 紧贴窗复核。

| 场景 | 触发 | 窗口（30fps） | MIRROR | 结论 |
|---|---|---|---|---|
| chat 前进/返回 | 胶囊 tap / 硬件返回 | fwd f020–f045 / bwd f019–f033（60fps 紧贴窗） | **4.5%** | 单调无 PLATEAU，无 DIFF≥60 |
| hub-back | life 图标 tap / 硬件返回 | fwd f077–f108 / bwd f204–f234 | **2.7%** | 单调无 PLATEAU，无 DIFF≥60 |
| hub-topback | life 图标 tap / 左上角返回 tap | fwd f077–f108 / bwd f207–f236 | 13.0%（窗口相位差） | 逐帧曲线与 hub-back 几乎一致 |

- **hub 双返回同形**：前进条程 f079–f088 → 雾底 page%≈3 → 扫入落定 f106；返回 77→3 连续下降 → 三区从雾恢复 → 落定。同一 morph 经硬件返回与左上返回两种触发，逐帧曲线一致（返回下降段 hub-back f208–f217 vs topback f211–f221，相位差 ~3 帧属触发延迟）。
- **恢复尾段微平定性**：hub-back f223–f225 / topback f227–f229 在 page%≈28% 处 3 帧微平（~100ms）。60fps 复核（bwdrec60）q75L 171→192 连续爬升、仅 50ms 微平；代码路径：glide 两端零斜率 → 镜像 easing `bezier(0.78, 0, 0.58, 1)` 尾端零斜率 → 恢复 ramp `r=(p-0.06)/0.4` 线性传导减速。**结构性慢相（滑行落定），非冻结**，低于 133ms 真停顿阈值，两向镜像对称要求尾端都零斜率，不改代码。
- **伪旗定性**：chat 30fps f095–f097 page% 凸起 = 24px 网格采样伪影（60fps 中心色每帧在变 243→241）；SLAM 标志（chat f100 vel=-12.5 等）= 条在途/落定快变非硬切；hub-back PLATEAU f79–f87 = 珊瑚条过中心的条程段 page% 不敏感伪旗（真平仅 2 帧 67ms）。
- **home 状态漂移**：天空/云随时间漂移（q35L 33→52、q75 215→189），centre 色不变——非 morph 缺陷，判读以 centre 色与曲线形状为准。
- 旧 `transition_animation_scale=0` 录屏（morph 走瞬时分支）归档为 `*-scale0.mp4`，不作证据。

### reduced-motion 机制链（录屏加固依据）

`transition_animation_scale==0` → `NativeProxyCommon.getIsReducedMotion()=true` → JSI 上下文创建时注入 `_REANIMATED_IS_REDUCED_MOTION` → `useReducedMotion()` 模块常量 → morph 瞬时分支。**app 进程必须生于 scale=1**：录屏脚本两阶段——phase 1 scale=0 做 uiautomator dump 定位，phase 2 relaunch 前恢复 scale=1 再录制。

### 判定

**通过**。chat 与 hub（life/now 双区、硬件返回与左上返回双触发）的返回均为打开动画的严格镜像：等长 1000ms、镜像 easing、逐帧曲线误差 2.7–4.5%（紧贴窗）、无中段停顿、无硬切帧、无「home 已出现、枢纽页瞬间消失」帧。

工具链：`npm run check` exit 0；`npm run test:public` 29/29。录屏/帧目录/日志在 `screenshots/after-unify/hub-morph/phone/`（git-ignored）。

## 六、天气/天空跨页继承（SKY-E）

时间：2026-12-09。设备：小米 14 `f37731a3`（arm64，root）。构建：维护者版 dev APK（`com.anonymous.junluo.dev`，标签「君落」），设备 `base.apk` md5 **`8D3CDA00505F7F8E0AA31F8F44D484D5`** 与本地一致，lastUpdateTime `2026-12-09 03:14:57`，versionName 1.0.2；签名证书 SHA-256 `e07e2bd6bc98484fd17c3fa0f655630cc2989041f46b56828659b6e08c015d9e` 与试用版一致（PKG-1 共存约定）。设备时间 03:23 CST → 夜间天空（最佳继承判读时段）。

### 验证目标

子页面必须**继承**根层天气/天空效果（继承关系，不只根层挂载）：子页顶部 72dp（≈198px，审计 §8 全透明区）须呈现夜间天空深蓝渐变 + 星星 sprite，而非 pageLight 纯色页底（≈240 均匀）。

### 方法（两阶段，绕开 dump idle 限制）

- **Phase A（scale=0）**：`sky-locate.ps1` 定位坐标。scale=1 下 `uiautomator dump` 报 `ERROR: could not get idle state`（星星 360ms interval 重渲染不受 scale 门控，WeatherOverlay:574），dump 须在 scale=0 阶段做；健壮重试模式（5 次、/sdcard 路径、UTF-8 读取、>100 字节校验）在 scale=0 下全部成功。四区中心坐标复用 trial 版 home dump（`ui-p1.xml`，同 bundle 布局）：说说看 (203,1182)、记录生活 (725,1182)、专注计时 (280,1784)、我的 (876,1784)；枢纽深层入口由 dev 版 dump 确认（生活枢纽「日程」(540,1365)、设置「外观」(540,1776)）。
- **Phase B（scale=1）**：`sky-verify.ps1` force-stop 重生于 scale=1 → 盲 tap → `screencap` → `sky-probe3.js` 顶带判读（y=0.5–8.0% 每 1% 行均值 rgb/lum/spritePx；DARK-SKY <120 = 天空透传，SOLID-LIGHT >200 = 纯色页底）+ `sky-band-detail.js` 暗/亮/蓝主导分解（暗部 lum<120 像素的 blue-dominance B-R>10 占比）。

### 判读证据（8 张截图，`screenshots/after-unify/sky-inherit/phone/`）

| 页面 | 顶带均值 lum | 判读 | y=0.5% 暗部主色（blue 主导占比） | 星星 sprite 总数 |
|---|---|---|---|---|
| 01-home（根层挂载） | 143 | MIXED* | 43,41,76（100%） | 2299 |
| 02-生活枢纽 | 100 | **DARK-SKY 继承** | 43,41,76（100%） | 2140 |
| 03-日程（深层页） | 94 | **DARK-SKY 继承** | 49,47,81（100%） | 2555 |
| 04-设置 | 85 | **DARK-SKY 继承** | 41,39,74（100%） | 2750 |
| 05-外观设置 | 63 | **DARK-SKY 继承** | 36,34,70（100%） | 2017 |
| 06-此刻枢纽 | 52 | **DARK-SKY 继承** | 27,25,62（100%） | 1061 |
| 07-白云对话 | 61 | **DARK-SKY 继承** | 41,39,74（100%） | 1490 |
| 08-返回首页 | 136 | MIXED*（与 01 同形，状态复原） | 49,47,81（100%） | 2328 |

- **继承成立的核心证据**：全部 6 个子页顶带 y=0.5% 暗部 = `43,41,76` 级深蓝、blue-dominant 100%，与 home 根层逐像素同色；星星 sprite 计数 1061–2750/行采样；无任何子页出现 pageLight 纯色（≈240 均匀、非蓝主导）。
- ***home MIXED 定性**：暗部（0.5–5%）= 天空渐变（blue 100%），亮行 = 状态栏白色时钟文字（y=1.5–2.5%，253,253,253）与首页白色大字时钟组件（y=5.5–8%，255,255,255）——是前景内容而非不透明页底；08-home-after 与 01-home 同形，往返后状态复原。
- **子页顶带渐亮带**：子页 y=5–8% 出现 lum 76–137 的渐变（如 03 的 156,128,135 暖调 = 日程页珊瑚色头部装饰），属 SkyScrim 雾底与页面内容的正常叠合，暗部天空色不被遮蔽。
- **静态审计同证**：`audit-sky-continuity.mjs` §8 钉死天气继承（页面禁挂 WeatherOverlay、BackgroundSurface 禁声明 ownsSky、ownsSky=false 默认透传、App 必传 weatherKind/effectsReady、顶部 72dp 全透明）；§6 钉死根层单实例；`verify-release-config.mjs` 同步校验——check 链全绿即静态侧通过。

### 判定

**通过**。夜间天空下，生活枢纽、日程（深层）、设置、外观设置、此刻枢纽、白云对话 6 页顶部 72dp 全部呈现根层天空的深蓝渐变与星星 sprite（与根层逐像素同色、blue-dominant 100%），无纯色页底遮蔽；返回首页后状态复原。天气/天空为**跨页继承**而非根层独占。

工具链：`npm run check` exit 0；`npm run test:public` 29/29。截图/探针脚本（`sky-probe3.js`、`sky-band-detail.js`、`sky-locate.ps1`、`sky-verify.ps1`）在 `screenshots/after-unify/sky-inherit/phone/` 与本地 android-build 目录（git-ignored）。
