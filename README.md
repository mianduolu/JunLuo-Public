# 君落 · 优化版（phase-1）

君落是一个手绘、柔软、治愈系的 Android 陪伴 App，基于 React Native、Expo SDK 54 和 TypeScript。

本仓库是公开树的**优化版**：在上游公开源码之上进行一轮名为 phase-1 的架构改造。目标不是重新设计，而是把一套连贯的视觉与动效语言贯穿全部页面，并把设计规范从「靠人工执行」变成「靠组件与审计执行」。工作分支为 `optimization/phase-1`，构建记录与验收见 `app/src/theme/ARCHITECTURE_PROGRESS.md`。

## 下载

**优化版 APK v1.0.2**（本 fork 的[发布页](https://github.com/opanded/JunLuo-Public/releases/tag/v1.0.2)），按 ABI 选择：

| 文件 | 适用 |
| --- | --- |
| `JunLuo-Dev-1.0.2-arm64-v8a.apk` | 近几年的绝大多数手机（推荐） |
| `JunLuo-Dev-1.0.2-armeabi-v7a.apk` | 老旧 32 位设备 |
| `JunLuo-Dev-1.0.2-x86_64.apk` | 64 位模拟器 |
| `JunLuo-Dev-1.0.2-x86.apk` | 32 位模拟器 |

文件名里的 `Dev` 表示优化版/维护者构建：应用标签「君落」、包名 `com.anonymous.junluo.dev`，复用试用签名，与官方「君落试用」（`com.anonymous.junluo.trial`，标签「君落试用」）**可同机并行安装**，资料各自保存、互不覆盖。

安装与首次设置见 [USING_TRIAL.md](USING_TRIAL.md)。想要官方试用版而非优化版时，见上游发布页 `trial-2026-12-05`（`JunLuo-Trial-1.0.2.apk`）。

## phase-1 改了什么

这一轮思路有三层：**统一视觉、让动效可感知、让结构承接债务**。改动全部以真机截图与像素探针验证，过程记录在 `app/src/theme/ARCHITECTURE_PROGRESS.md`。

### 设计统一（D1–D9）

- 手绘、柔软、治愈身份贯穿全部页面：15 页副标题统一，蓝描边 `#B2D9FF` + 珊瑚点缀，页面底 `#FFF7EF`。
- 首页 2×2 四区：9 个原手绘矢量图标浮于天空，无白卡，一屏不滚动。
- 图标与空态插画为手绘矢量（如 GiftIcon），配环境动效（Breathing / SparkleField）。

### 动效语言

- **容器 morph**：枢纽图标长成整页，子页面继承天气/天空效果；返回 = 打开动画的严格逆动画（HUB-1 / HUB-2）。
- **天空连续性（SKY-A–E）**：应用根部单一天空/天气实例，跨页继承；设备端顶带像素探针实证。
- **刷新连续性**：跨页刷新不打断视觉。
- 动效验收记录：`app/src/theme/MOTION_ACCEPTANCE.md`；设计源文档：`DESIGN_LANGUAGE.md`、`MOTION_DESIGN.md`、`CONTAINER_MORPH_PLAN.md`、`SKY_CONTINUITY_PLAN.md`。

### 结构承接债务

- **设计规范由组件执行**：`src/ui` 原语（Chip / Segment / Toggle / Sheet / DatePicker / EmptyState / ListRow）。导入原语的页面 1 → 33；自定义 chip 13 → 0、segment 11 → 0、原语外 `<Switch>` 22 → 0；`audit:ui-adoption` 基线锁定，数量只许降、回升即失败，例外登记在审计脚本的 `ALLOWED` 表。
- **sync/ 分层**：504 个扁平文件 → 7 个领域目录（life / memory / reading / relay / objects / schedule / misc）。
- **巨型文件拆分**：`memoryStore` 4030 → 176 行、`ExpenseScreen` 3430 → 124 行，超千行文件 68 → 65。
- **仓储层**：新建 `src/data/`，expense + tools 域迁入；仓储/同步层之外直接访问存储的文件收敛到 188，其余域列入下一波。

### 验证方式

- `npm run check`（类型检查、依赖契约、发布配置、各项审计）与 `npm run test:public`（29 项自足评测）全绿。
- 设备端（小米 14 `f37731a3`）：珊瑚选中带迁移、天空顶带继承、EmptyState 文案、双包共存，均以像素探针与 `dumpsys` 实证并记录。

### 下一步（Wave 3）

- W3-b：继续拆巨型文件（`MemoryScreen` 3459、`AiSettingsScreen` 2694、`ChatScreen` 2640、`FocusScreen` 2633、`ScheduleScreen` 2391、`BodySignalScreen` 2381）。
- W3-c：仓储层其余域（chat / schedule / bodySignal）。
- W3-d：基线 4.0 全量重拍。

规划见 `app/src/theme/DEVELOPMENT_PLAN.md`，剩余债务见 `ARCHITECTURE_PROGRESS.md` 第七节。

## 这份源码包含什么

- Android App 的功能代码、原生模块和必要构建脚本。
- “设置 → 相处与表情 → 角色核心设定”：填写后，以这份核心替代内置的身份、性格、外形和固定背景；相处补充及“关于我”仍分开填写。
- 原有图片资源和换图说明，方便使用者自己的 Codex 修改后重新打包。

默认示例仍有“白云小姐／小仓鼠”的图片、界面称呼和部分本地固定台词。人设、模型指令、角色兜底台词本轮未改动；完全换成自己的角色时，按 `CUSTOMIZATION.md` 核对对应源文件。这里没有原使用者的聊天、记忆数据库、私人录音或模型凭据。

本仓库当前以 Android 源码及 APK 为范围，没有随包部署后端、电话服务、桌面客户端或资料中继。部分功能需要另外配置相应服务、Android 权限和可用模型额度。安装包已完成构建、签名和包级检查；其他机型上的完整功能体验仍需实际使用确认。

## 本地开发

1. 准备 Node.js 22（见 `.nvmrc` 与 `package.json` 的 `engines`）、JDK 17、Android SDK 及相应的 Android 开发环境。
2. 在 `app` 目录执行 `npm ci`。`postinstall` 会先校验被修补依赖的版本，再应用本项目需要的依赖修补；版本不匹配会直接失败。
3. 自己配置 Android SDK 路径及本机签名材料，真实值不提交。原签名文件没有随源码提供。
4. 在 App 的模型设置里填写自己的连接与 Key。不要把 Key 写进公开源码或 `EXPO_PUBLIC_*` 环境变量。应用只允许 HTTPS 或私有网段/回环地址的明文模型端点，公网 `http://` 会在请求前被拒绝。
5. 开发可使用 `npm start` 和 `npm run android`；已有定制 Android 工程，不用 `expo prebuild --clean` 覆盖它。
6. 提交前运行 `npm run check`（类型检查、依赖契约、发布配置）与 `npm run test:public`（自足评测）。

### 签名与打包

Release 不再回退 debug 签名。把本机 keystore 与口令放在 `~/.gradle/gradle.properties`（或命令行 `-P...`），不要提交：

```properties
junluoReleaseStoreFile=/absolute/path/to/release.keystore
junluoReleaseStorePassword=...
junluoReleaseKeyAlias=...
junluoReleaseKeyPassword=...
```

缺少 `junluoReleaseStoreFile` 时 `assembleRelease` 会由 `verifyReleaseSigning` 直接失败。现役 Release 构建仍需先运行 `:app:compileReleaseReactContextLifecycle`，再运行 `:app:assembleRelease`，以准备原 RN 生命周期替换类。

### 双包共存（优化版构建）

默认构建使用试用身份（`com.anonymous.junluo.trial`，标签「君落试用」）。优化版构建追加两个属性：

```
-PjunluoApplicationId=com.anonymous.junluo.dev -PjunluoAppNameKey=dev
```

标签经 `android/app/junluo-labels.properties`（ASCII + Unicode 转义）由 `resValue` 生成，`strings.xml` 不再携带 `app_name`。Java 命名空间恒为 `com.anonymous.junluo`，与 applicationId 解耦。自有用量过滤（`phoneActivityVisibility` / `phoneActivityRules` / `phoneLimitStatus`）经 `src/phoneActivity/junluoIdentity.ts` 认双包名，优化版不会把自身用量当第三方。两包同签名、不同包名，可同机并行安装。

### 包体与字体

- `splits.abi` 已开启，`assembleRelease` 产物按 ABI 拆分，不再生成四 ABI 通用包；发布时保留全部 ABI 产物。
- 内置字体使用 `Xiaolai-Subset.ttf`（约 3 MB），由 `app/scripts/subset-font.py` 从 `Xiaolai-Regular.ttf` 生成。修改界面文案后重新运行该脚本；完整源字体只用于再生成，不进入 APK。
- 用户内容与健康数据库已从 Android 云备份/设备迁移中排除，见 `junluo_backup_rules.xml` 与 `junluo_data_extraction_rules.xml`。

Windows 上原生工具执行在带空格的 JDK 路径／中文临时目录组合下可能失败，改用短路径 JDK 和英文临时目录后通过。请按自己的本机目录配置，不把维护者的路径写回源码；这不是 App 运行时依赖。

## 与上游的关系

- 上游仓库：`mianduolu/JunLuo-Public`（公开试用版）；本 fork 在 `optimization/phase-1` 上维护优化版。
- 优化版源码 ZIP：[optimization/phase-1.zip](https://github.com/opanded/JunLuo-Public/archive/refs/heads/optimization/phase-1.zip)；上游 main 在 1.0.2 发布后持续接入连接、聊天、拾荧、日程等模块的修补和优化，接入范围与验证边界见 [UPSTREAM.md](UPSTREAM.md)。
- 功能更新流程见 `UPDATING.md`。

## 功能更新

私用版本继续优先开发。已验证、允许公开的功能改动会接入本仓库，保留公开版核心设定和使用者自己的图片；两边同时改到同一处时先核对合并，再验证发布。

代码推送、APK 构建和手机安装是不同步骤；获取代码更新不会自动安装 App，也不会交换双方的聊天、记忆或 Key。安全边界与数据清单见 `SECURITY.md` 和 `PRIVACY.md`。

本仓库未附加新的开源许可证。第三方字体的原许可文件保留在 `app/assets/fonts/`；依赖保留各自许可。
