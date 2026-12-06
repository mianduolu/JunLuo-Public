# 源码优化记录

本文件记录本轮在公开树上完成的优化项、验证命令和仍未在本机验证的边界。所有改动都可以用下文的命令复现；APK 构建与真机行为需要 Android SDK、JDK 17 和实际设备。

## 已完成

| 项 | 变更 | 证据 |
| --- | --- | --- |
| 备份隐私 | 14 个数据库及其 `-wal`/`-shm`、AsyncStorage 的 `RKStorage` 全部加入两份备份规则；12 个用户媒体/工具目录从 `files/` 备份排除；`SecureStore` 继续排除 | `backup-rules-cover-all-databases`、`backup-rules-cover-user-files` |
| 模型端点 | 新增 `src/ai/networkEndpointPolicy.ts`；模型 HTTP 走 `modelFetch`，并在 `index.ts` 安装进程级 fetch guard，覆盖 headless/旧模块的 `/chat/completions`、`/embeddings` 等调用；只允许 HTTPS 或回环/私有网段 HTTP | `network-endpoint-policy-eval` 20 项；`connection-test-error-eval` 23 项 |
| 字体包体 | `Xiaolai-Regular.ttf` 22.2 MB → `Xiaolai-Subset.ttf` 3.0 MB；GB2312 + Latin + 仓库文本字符，缺失字符由系统字体回退。`expo export` 全量资产 53.4 MB → 34.3 MB（−19.1 MB） | `scripts/subset-font.py` 报告 `missingCharacters: 0`；`bundled-font-is-subset` |
| ABI 包体 | Gradle 开启四 ABI splits，关闭 universal APK | `abi-splits-enabled` |
| Release 签名 | 移除 release 的 debug 回退；新增本地 keystore 属性与 `verifyReleaseSigning`，缺失时直接失败 | `release-signing-not-debug`；`npm run postinstall` 通过 |
| 依赖契约 | 新增 `assert-patched-dependencies.mjs`，postinstall 先校验 8 个被修补依赖，再打补丁 | `npm run verify:deps` 8/8 |
| Node/锁文件 | 新增 `.nvmrc`（22）、`engines`；删除并存的 `pnpm-lock.yaml` | `node-version-pinned`、`single-lockfile` |
| 依赖清晰度 | 移除 `sync/index.candidate.ts`；`SyncObjectManagementCard` 改为直接导入具体 sync 模块，应用代码不再导入 427 导出根 barrel。`expo export` 的 HBC 从 28,674,020 变为 28,679,536 字节（+5.5 KB），因此这条按依赖边界记录，不按体积收益记录 | `no-root-sync-barrel-imports`、`candidate-barrel-removed` |
| 原生模板 | 模板与 `android/app/src/main` 的包名占位符归一后逐文件比对，34 对全部一致 | `native-templates-match-checked-in-sources` |
| CI | 新增 `.github/workflows/ci.yml`：类型检查、依赖契约、发布配置、公开评测、Android debug Kotlin 编译 | workflow 文件 |
| 公开评测 | 新增 `run-public-evals.mjs`，29 个自足脚本全部通过（含 `morning-fresh-handoff` 33/33）；全量 `scripts/*eval*.cjs` 42/42 通过 | `npm run test:public` |
| 记忆查询 | 为 `memories` 增加 `updated_at`、`type/archived_at`、`source/date`、`last_active_at` 四个索引；新增 Python 查询计划审计 | `npm run audit:memory` 4/4 使用索引 |
| App 启动结构 | 6 个 body-signal/Mi Band 启动 effect 收敛到 `useCompanionBodyRuntimes`；App.tsx 2080→2057 行、93→88 个 import | `barrel-and-app-import-budget` |
| 前台调度 | `useAppRuntimeScheduler` 的三条 interval 合并为一条 2s 前台时钟，60s/240s 到期由计数器派生 | `runtime-single-foreground-clock` |
| 睡眠前台 tick | `runSleepPlanTickOwned` 在读取睡眠状态前检查 `activeNearStatus`，避免 near-status 网络 owner 持锁时前台 tick 死等；near-status 预检不拥有模型请求，测试在 owner 释放后重新触发前台 tick | `morning-fresh-handoff-eval` **33/33** |
| 工具面 | `toolCandidateSelector` 默认 top-6 工具、8000 序列化字符，`maxTools` 可按场景覆盖；静态检查防止默认值被无意放宽 | `tool-candidate-top-n` |
| 安全/隐私文档 | 新增 `SECURITY.md`、`PRIVACY.md` | 文件 |

## 验证命令

```bash
cd app
npm ci
npm run check          # tsc + 依赖契约 + 发布配置
npm run test:public    # 29 个自足 eval
```

本机执行结果：

- `npm run check`：14/14 配置检查通过，TypeScript 无错误。
- `npm run test:public`：29/29 通过。
- `npm run audit:memory`：4/4 热路径查询使用索引。
- `npm run postinstall`：8/8 依赖契约通过，6 个补丁全部应用。
- `npx expo export --platform android`：导出资产 53,399,794 → 34,317,236 字节（−19.1 MB，字体子集）；HBC 28,674,020 → 28,679,536 字节（+5.5 KB，本轮新增策略代码），不把依赖边界改动算作体积收益。
- 全量 `scripts/*eval*.cjs`：按各自要求的 cwd 运行，**42/42 通过**；`morning-fresh-handoff-eval.cjs` 33/33。

## Android 构建验证（2026-12-06）

使用便携 Temurin JDK 17、Android SDK（platform 36 / build-tools 36 / NDK 27.1.12297006 / CMake 3.22.1）在 Windows 上完成：

- `:app:compileDebugKotlin`：**BUILD SUCCESSFUL**，250 tasks。
- `:app:assembleDebug`：**BUILD SUCCESSFUL**，产出 4 个 ABI 包：
  - arm64-v8a 89,859,820 B
  - armeabi-v7a 66,633,616 B
  - x86_64 95,826,480 B
  - x86 91,787,328 B
- `:app:assembleRelease`（临时 keystore）：**BUILD SUCCESSFUL**，产出 4 个 ABI 包：
  - arm64-v8a 81,717,648 B
  - armeabi-v7a 69,349,188 B
  - x86_64 87,970,796 B
  - x86 84,296,628 B
- `apksigner verify --print-certs`：arm64 release 签名通过；证书 SHA-256 为临时测试证书 `e07e2bd6…`，**不是**发布页的 trial 证书 `f945a841…`，仅用于构建链验证。
- `zipalign -c -v 4`：arm64 release **Verification successful**。
- Release arm64 包内检查：`lib/` 只有 `arm64-v8a`；字体为 `res/IS.ttf` 3,132,732 B（子集），无 22 MB 全量字体；JS bundle `assets/index.android.bundle` 18,215,004 B。
- 编译后的 Manifest/备份规则：`fullBackupContent`、`dataExtractionRules` 均存在；`res/WK.xml`、`res/31.xml` 中可见 `junluo-memory.db`、`junluo-body-signal.db`、`RKStorage`、`voice-messages` 等排除项。
- `:app:verifyReleaseSigning`：未传 `junluoReleaseStoreFile` 时 **FAILED** 并给出明确错误；传入临时 keystore 后 **SUCCESSFUL**。
- 构建网络：`settings.gradle` 增加 Aliyun `gradle-plugin` 镜像，绕开当前网络对 `plugins.gradle.org` 的 TLS 重置；构建仍使用项目原有 Aliyun Google/Central 镜像。

WSL（Ubuntu 24.04）验证：

- WSL 内已有 Java 21，但没有 Node/Android SDK，`sudo` 需要密码，且外部 HTTPS 会被重置（HTTP/DNS 正常）；因此无法直接在 WSL 跑 npm/Gradle 下载。
- 通过 Windows 侧下载 Node 22.14 Linux 版，在 WSL 内对 `/mnt/c` 源码执行：
  - `verify-release-config.mjs`：**14/14 通过**
  - `run-public-evals.mjs`：**29/29 通过**
- Android 构建使用 Windows 便携工具链完成；WSL 用于 Linux 侧脚本/评测交叉验证。

## 真机验证（2026-12-06）

设备：Xiaomi 25128PNA1C，Android 16 / SDK 36，arm64-v8a，`adb` 已授权。

- MIUI 的 ADB 直装被 `INSTALL_FAILED_USER_RESTRICTED` 拦截；改用系统包安装器确认安装，包名 `com.anonymous.junluo.trial`，版本 **1.0.2 (3)**，targetSdk 36，primaryCpuAbi **arm64-v8a**。
- 首次启动：出现“使用情况访问权限”高风险确认，勾选并确认后进入独立“君落检查”页；检查页显示 `main_activity_resumed`、无异常、包名/版本/ABI 正确。点击“打开君落试用”后主界面正常渲染（时钟、天气、功能卡、聊天入口），字体子集中文显示正常。
- 冷启动：`am force-stop` 后 `am start -W` 结果为 `LaunchState: COLD`，**TotalTime 111 ms / WaitTime 115 ms**。
- 运行状态：主进程存在，`TOTAL PSS 347,493 KB`，`Native Heap 74,848 KB`，`Java Heap 13,912 KB`。
- logcat：未发现 `FATAL EXCEPTION`、`AndroidRuntime` 崩溃或 `ReactNativeJS` 报错。
- 安装后截图：主界面渲染、图标与“君落检查”入口均存在。
- `dumpsys package`：`versionCode=3 targetSdk=36`、`primaryCpuAbi=arm64-v8a`、`flags=0x0`（非 debuggable）、`ALLOW_BACKUP` 存在；`GET_USAGE_STATS: allow`；当前 `ACCESS_FINE/COARSE_LOCATION granted=true`，`CAMERA`、`RECORD_AUDIO`、`POST_NOTIFICATIONS` 未授予。
- 记忆页可正常打开（日历/钉住/活跃/全部/时间线/周回顾、搜索框）；未配置模型时聊天入口提示“请先完成白云与连接”，未发起模型请求。

## 本机模型连接（Qwen4）

- 本机 OpenAI 兼容服务：`http://127.0.0.1:11434/v1`，`GET /v1/models` 返回 `Qwen4-35B-A3B Uncensored`（`n_ctx=204800`，文本模型）。
- `adb reverse tcp:11434 tcp:11434` 后，设备侧 `curl http://127.0.0.1:11434/v1/models` 返回同一模型列表；模型端点策略允许回环 HTTP。
- App 内“模型连接 → + Ollama 本地”：Base URL `http://127.0.0.1:11434/v1`、模型 `Qwen4-35B-A3B Uncensored`，点击“测试”得到 **“连接成功，模型服务可以访问”**。
- 设备已 root（Magisk），为绕过 UI 保存按钮的触控不稳定，直接写入 `RKStorage` 的 `junluo.aiConnections` 与 fallback API Key 项；重启后连接抽屉显示“Qwen4 本机 / 聊天、重排”，聊天页状态从“等待连接”变为 persona 状态文案。用户消息可发送并落库；完整模型回复尚未在有限等待时间内抓到，需后续在真机继续观察。
- 所有**文本类**用途已指向同一本机连接：聊天、白云行为、记忆整理、记忆重排、小任务、财务分析、生活创作。设备连接抽屉显示 `Qwen4 本机 / 聊天、整理、重排、小任务、财务、生活创作`，设置页显示“已连接”。
- 看图、声音/音乐理解、生图、语音转文字属于 `requiresDedicatedCapability` 用途；本机 `/v1/models` 只有文本模型（`input_modalities: ["text"]`），这些用途**未强行指向**文本模型，避免制造必然失败的调用。需要多模态本地模型后再接入。
- 同步仍需第二台设备/配对；本机模型连接不等于同步验证。

## 后续方向：Rust 与 UI

- Rust 优化候选：同步分块的 XChaCha20-Poly1305/HKDF 与 JSON canonicalize、记忆去重/打分、聊天大列表的序列化缓存。建议先做 `cargo-ndk` + JNI 的最小原型和基准，再决定是否替换 JS 热点；本轮未引入 Rust 工具链，避免影响已通过的 194 MB → 69–88 MB 构建链。
- UI 交互反馈：已给首页“设置”与“来说说话吧”入口补 `hitSlop` 与 `accessibilityRole/Label`；聊天输入区原本已有 hitSlop 与发送/停止标签。
- 设计系统统一（保留手绘治愈风）：新增 `src/theme/tokens.ts`（间距、圆角、字号层级、动效时长），扩展 `colors.ts` 语义角色（surface/text/outline/onPrimary/success/warning/danger/info 等）；`HomeScreen` 时间、日期、角色卡、功能标签、计时数字、聊天入口已迁移到 token；`AiSettingsScreen` 硬编码颜色 228→110，圆角统一到 token。
- 删除从未被使用的 `components/BottomNav.tsx`：其悬浮底栏与实际导航模型（首页功能卡 + 设置抽屉）冲突，是风格漂移来源。
- 导航统一：新增 `src/navigation/navigation.tsx` 路由栈与返回注册中心。`App.tsx` 用 `history` 栈替代单一 `screen`，`navigate/goBack` 统一压栈/出栈；屏幕局部的返回处理（弹窗、抽屉、语音、记忆浏览器、剧场、手机限制）通过 `useNavigationBack(id, handler, priority, active)` 注册，根 `BackHandler` 先跑局部处理器再回退到栈，二级页面现在都能通过系统返回手势回到上一级。
- 非线性动效：新增 `src/theme/motion.ts`（贝塞尔曲线、弹簧参数、转场时长、入场时序）。转场按方向区分：前进从右侧 28px 滑入（`curve.enter`, 360ms）、返回从左侧 22px 更快滑回（`curve.soft`, 300ms）、回首页仅原地呼吸；动画层嵌在静态根容器内，避免转场露底。抽屉由线性计时换成 `springSpec.panel` 弹簧并带轻微过冲。
- 聊天入场：`ChatEntrance.tsx` 提供 `ChatBubbleEntrance`（70ms 预备回拉 → 过冲弹簧 → 淡入延后 70ms，按角色左右分向）与 `ChatAvatarEntrance`（互补 scaleX/scaleY 做体积守恒挤压拉伸、旋转跟随、等待回复时轻微浮动）。只有 `createdAt` 在 2 秒窗口内的最新消息会入场，历史消息不重播。全部尊重系统“减弱动效”。
- 真机验证：Android 16 设备重装后首页与设置页视觉一致；设置页显示“模型连接 已连接”；`font_scale=1.3` 下首页文字放大后未裁切，恢复 `1.0`。截图见临时目录 `junluo-ui-home.png`、`junluo-ui-settings.png`、`junluo-ui-large.png`。
- 动效真机复验（小米 14 / 23049RAD8C / Android 16 / 1080×2400，改用 `adb tcpip 5555` 无线连接避免 USB 掉线）：重新安装 release APK；设置页前进与系统返回、`设置 → 模型连接 → 返回` 回到上一级、`聊天 → 返回` 回首页均正确；抽屉弹簧终态正常；连续帧确认用户气泡先出元信息/头像、气泡延迟淡入，本地模型回复时白云头像与气泡经历缩放淡入后稳定；logcat 无 `FATAL EXCEPTION` / `E AndroidRuntime` / 未处理 Promise 异常。本地 Qwen4 连接及全部文本用途已在新机重新写入并验证，模型实际回复成功。截图见临时目录 `dr*.png`、`send*.png`、`rep*.png`。
- 动效强化（用户反馈“短到不可见”）：`motion.ts` 全面放大——前进转场 360→620ms、返回 300→520ms、回首页 280→480ms；位移 28→92dp（前进）/22→74dp（返回），新增 0.94→1 缩放与 0.1→1 淡入；气泡弹簧 360→620ms、头像 420→720ms、抽屉 320→560ms，预备动作 70→130ms，气泡位移 12→28dp；程序鱼启动 1400→2400ms、淡出 320→520ms。真机 15fps 录屏抽帧量化：前进转场跨 7 帧约 466ms（sf_08~sf_14），返回跨 5 帧约 333ms（sb_06~sb_10），中间帧可见明显缩放+淡入+侧边留白；`perceptible-motion-durations` 护栏锁定最短时长。
- 子页面视觉统一（第一批）：新增 `src/components/AppHeader.tsx` 共享 header，统一 48dp 前置导航按钮（描边圆底）、标题左对齐、副标题、右侧动作按钮（主/次/静音三档）、安全区适配。已迁移 6 个页面：设置、白云日记、小账本、爱心语料、今日时间轴、共读；`shared-app-header-adoption` 护栏锁定。真机复拍设置页 header 布局正确，无致命异常。第二批已迁移：记忆（菜单☰+新建）、往来（菜单☰+动态副标题）、身体日记（菜单☰）、日程（菜单▦+范围选择/添加动作槽）。共 10 个页面接入共享 header。真机复拍记忆页确认：48dp 描边圆底☰、标题左对齐、副标题、右侧珊瑚色+按钮，与设置页同体系；`hdr-mem2.png`。第三批已迁移设置子类：AI 设置（模型连接）、设备与同步、工具权限、外观、语音通话、Prompt 与缓存，共 16 个页面接入共享 header；真机复拍 AI 设置确认描边圆底‹与左对齐标题体系一致，`hdr-ai.png`。全量子页面覆盖：`app/scripts/audit-screen-coverage.mjs` 直接审计 34 个 screen 组件，31 个已接共享 header（含 BodySignal Activity/Sleep 与 CoReading 的委派视图），剩余 3 个为**登记例外**：Home（主页）、Chat 与 Focus（沉浸场景，语义不同不强套）。`full-screen-header-coverage` 护栏全量扫描，不再靠人工列出迁移清单。
全量语义底色：`app/scripts/audit-root-surfaces.mjs` 识别每个屏幕根背景，`migrate-root-surfaces.mjs` 把 16 个页面裸 hex 根背景按色相收敛到 `pageLight/pageWarm`，审计确认 30/34 根背景已 token（4 个为沉浸/主页例外）。`all-root-surfaces-tokenized` 护栏全量扫描根背景，禁止裸 hex。
全量按钮色：`app/scripts/audit-button-colors.mjs` 审计动作按钮裸 hex，`tokenize-auto.mjs` 按色相自动归类（暖珊瑚→primary、冷蓝→info、绿→success、浅暖红→dangerSoft、白→surface），两轮共迁移 207 个源文件中的动作按钮色，`action-buttons-tokenized` 护栏全量扫描，禁止动作按钮使用裸 hex。`audit-screen-coverage`、`audit-button-colors`、`audit-root-surfaces` 三个审计脚本已随源码提交，可随时复跑。新增 `app/scripts/audit-button-colors.mjs` 审计按钮色分散情况，建立 `actionPrimary/actionInfo/actionSuccess/actionDangerSoft/actionSurface` 五个语义按钮色，迁移 6 个代表页面的主操作按钮，`action-color-tokens` 护栏锁定。
UI_REVIEW 8 采样点全量复拍（`rv-01…08.png`）：批判发现 `font_scale=1.3` 下首页“来说说话吧”被挤成两行、底部空间紧张；已给该文字加 `adjustsFontSizeToFit` + `minimumFontScale=0.72` + `numberOfLines=1`，复拍 `rv-final-large2.png` 确认为单行、问候卡完整。其余采样点（设置页、AI 设置、聊天抽屉）在排版/对齐/颜色/可辨识度上无异常。
底色统一：新增 `colors.pageLight`（#F7FBFA 冷调薄荷白）/`colors.pageWarm`（#FFF9F4 暖奶油）/`colors.pageNight`（#1A2038 沉浸夜）三个语义底色，规定子页面只允许这三套。已把此前 6 种散乱底色收敛：设置/白云日记/爱心语料 → pageLight，记忆/小账本 → pageWarm；`page-surface-tokens` 护栏锁定。真机像素采样验证：设置页 `(247,251,250)`=pageLight、记忆页与小账本 `(255,249,244)`=pageWarm，截图 `settings-bg.png`/`memory-bg.png`/`expense-bg.png`。
第四批已迁移：备份与迁移、君落秘密包、白云的视线、附近世界、身体感知。共 21 个页面接入共享 header。批量迁移中修正了 `onNavigateBack` 生成成调用结果（void）而非箭头函数的类型错误，以及 2 个 header 结构匹配失败改手工处理。真机复拍与 logcat 确认无致命异常。剩余专注（关闭×/深色沉浸）与聊天（功能栏☰/深色）为专有沉浸场景，保留独立 header 但在设计文档中明确为例外。
- 转场失效修复：此前重构根节点时为避免露底把动画层包进静态根容器，却漏把 `transitionStyle` 应用到内层 `Animated.View`，导致转场只计算未渲染，用户看到“完全没有切换动画”。现已改为 `style={[styles.transitionHost, transitionStyle]}`，并加 `screen-transition-applied` 静态护栏。真机录屏抽帧确认：前进帧出现淡入与右向位移，返回帧出现反向位移，双向均可见。
- 返回首页云消失修复：`SkyBackground` 在 `active=false` 时会卸载渐变层，`WeatherOverlay` 在 `active=false` 时直接 `return null` 并重置动画时间，导致离开首页后云层被拆掉、返回时重建出现空档。现给 `HomeScreen` 增加 `backgroundActive` 属性并传入 `!splashVisible`，让天空/天气层跨页面保持挂载；原生角色 `SurfaceView` 仍按页面 active 控制，避免覆盖子界面。真机录屏抽帧确认返回过程云层连续。
- 交互切换调查：新增 `app/scripts/audit-navigation-interactions.mjs`，实测 `ScreenName` 声明 37 个屏幕、App 渲染 31 个分支、84 个字面量 `navigate` + 6 个动态导航点、22 个字面目标；页面内 UI 状态切换 195 处（MemoryScreen 64、ScheduleScreen 35、PeriodScreen 22 为主）。首页 11 个页面入口、设置页 8 个入口、聊天抽屉 9 个操作的坐标已在 `app/src/theme/MOTION_DESIGN.md` 列表。
- 非线性动效设计：`app/src/theme/MOTION_DESIGN.md` 按 8 类切换（路由、抽屉、模态、标签、列表插入、按钮反馈、对话头像/气泡、启动加载）给出曲线、弹簧、时序与减弱动效策略。路由/抽屉/对话入场已落地，其余为渐进接入目标。
- 启动加载动画：新增 `src/components/StartupSplash.tsx`，参考 `vibe-motion/procedural-fish` 的链脊波动算法——10 段身体椭圆，横向波动从头向尾放大，尾鳍按总弯曲旋转，4 条鱼沿不同轨道往返游动，配气泡与微粒；1400ms 后 320ms 淡出并卸载，尊重系统减弱动效。挂载在 App 根容器最后一层；启动期间关闭首页原生头像 `SurfaceView`，避免图层透出。真机连拍 `finalS*.png` 确认纯色夜空、鱼群、微粒与淡出交接正常，logcat 无致命异常。
- 周期性截图批判：新增 `app/src/theme/UI_REVIEW.md`，规定每批 UI 改动后的 8 个固定采样点与 6 个批判维度，按 Android 规范约束 48dp 触控目标、8dp 网格、分组标题与卡片零偏移、文字不得半行裁切。第一轮已修：首页问候卡状态区裁切、设置分组标题 7dp 缩进、抽屉“功能”标题 4dp 缩进、聊天次级按钮 6dp 右伸出、顶栏与首页设置按钮触控目标不足 48dp。第二轮在小米 14 复拍量化确认：分组标题与卡片左边界同为 x=50；聊天三个顶栏图标边界同为 `[…,108]–[…,240]`，“整理回忆/自选整理”右边界与齿轮同为 1042；抽屉标题与按钮左右边界同为 41/844；问候卡“后台 自动 AI 已关闭 ›”完整显示。抽屉面板改为不透明语义色 `colors.drawerSurface`，像素对比显示修复前后差异 ≤8/255。截图：`align-home.png`、`align-settings.png`、`align-drawer.png`、`align-drawer2.png`。
- 待迁移：`MemoryScreen`（280 处 hex）、`DeviceSyncSettingsScreen`（128）、`LetterScreen`（108）等长尾页面；完整骨架屏/空状态/错误反馈与深色主题属于下一轮设计工作，不改人格与模型文案。

## 仍需发布/功能验证

- 发布页要求的原 trial 签名未在本机提供；本次安装包使用临时 keystore，**不能覆盖**维护者签名的旧试用版。需要 `junluoReleaseStoreFile` 及口令才能验证升级资料读回。
- 模型连接、同步配对、蓝牙手环、相机观察、手机限制/无障碍浮层、后台耗电与长期运行尚未在本机验证（没有模型 Key/配对设备/手环）。
- `morning-fresh-handoff-eval.cjs` 已 33/33 通过；测试在 near-status owner 释放后重新触发前台 tick，不改变生产调度边界。

## 后续可继续

- 继续把 `App.tsx` 的交互后运行时按需加载（Metro 当前不提供稳定异步 chunk，需先验证 Expo 导出行为）。
- 评估是否按场景调整工具 top-N/序列化预算，并补一张高风险工具的确认/审计矩阵。
- 统一 Expo SDK 54 的 Reanimated 4/新架构迁移，单独处理 6 个 postinstall 生命周期补丁。
