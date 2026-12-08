# 模拟器环境（第二套测试环境）

ApkStart 0.6.6 + Android 14（API 34）Google Play x86_64 镜像，跑在宿主机 Windows 11 上。
真机（小米 14 / Android 16 / 1080×2400）仍是主环境；本环境只做流程与工具链的旁路验证。

- 采集日期：2026-12-08
- 宿主机：Windows 11 10.0.26300（build 26300），Intel Core Ultra 7 265K，95.5 GB 内存
- 首次验证截图：`screenshots/after-unify/emulator/first-launch.png`（720×1280，截图目录被 `.gitignore` 忽略）

## 环境（预检）

| 项目 | 实测 |
|---|---|
| C: 剩余空间 | 安装前 111.59 GB，安装后 94.63 GB（本环境共占 ~17 GB） |
| CPU 虚拟化 | `HypervisorPresent = True`，VBS 状态 running、HVCI 开启；`Win32_OptionalFeature` 查询 `HypervisorPlatform` 返回 `InstallState = 2`（按语义为“已禁用”），`VirtualMachinePlatform`/`Microsoft-Hyper-V-*` 返回 1（已启用） |
| WHPX 实际可用性 | `emulator.exe -accel-check` → `WHPX(10.0.26300) is installed and usable.`（以这条为准，WMI 的 InstallState 与实测不一致） |
| AEHD | 未安装，也不需要：宿主机 Hyper-V hypervisor 已在运行，AEHD 会与之冲突 |
| 端口 5044 | 安装前空闲；运行中由 ApkStart 的 adb server 占用 |
| 端口 5554 / 5555 | 安装前空闲；运行中由 emulator/qemu 占用（5554 控制台、5555 adb 直连） |
| 端口 5556 | 空闲（ApkStart 的 monitor 端口，按需监听） |
| 端口 5037 | 由仓库现有 SDK 的 adb 占用（本环境不碰） |

## 安装

GitHub Releases 在 v0.6.6 已不再提供 `*win64-full.zip`，改用“轻量便携 + 运行时包”组合，效果等同完整版：

| 文件 | 大小 | 说明 |
|---|---|---|
| `ApkStart-v0.6.6-win64-portable.zip` | 98.7 MB | Electron 外壳，无引擎 |
| `ApkStart-runtime-v0.6.6.zip` | 1366.9 MB（1,433,319,358 B） | emulator + platform-tools + system-images + vc_redist |

- 直连 GitHub 拉取会 TLS 握手失败（本机网络环境），两个包都经 `https://gh-proxy.com/` 前缀下载；Gitee 镜像的 release 只有源码包，没有二进制资产。
- 安装目录：`C:\Users\mozhi\AppData\Local\Temp\opencode\apkstart\ApkStart\ApkStart.exe`
- 下载与解压暂存：`C:\Users\mozhi\AppData\Local\Temp\opencode\apkstart\`
- 运行时目录：`%APPDATA%\apkstart\runtime`（不随便携目录移动，卸载直接删目录即可）
- 注意：外壳在 `Temp\opencode` 下，系统清理临时目录会把它删掉；运行时包在 `%APPDATA%` 不受影响，到时候把 portable zip 重新解压到任意目录即可复用现有运行时。

运行时组件（`%APPDATA%\apkstart\runtime`，共 14.48 GB）：

| 组件 | 版本/规模 | 位置 |
|---|---|---|
| Android Emulator | 37.4.2.0 | `runtime\emulator\emulator.exe`（0.54 GB） |
| platform-tools / adb | 1.0.41（37.0.3-16887417） | `runtime\platform-tools\adb.exe` |
| 系统镜像 | Android 14 / API 34 / google_apis_playstore / x86_64 | `runtime\system-images\android-34\google_apis_playstore\x86_64\`（4.33 GB） |
| AVD | `apkstart`，4 核 / 3072 MB / 6 GB data | `runtime\avd\apkstart.avd\`（9.57 GB） |
| 日志 | `app.log` | `%APPDATA%\apkstart\logs\` |

- `system.img.xz`（1069.9 MB）是压缩态；首次启动自动展开成 `system.img`（2958 MB），`runtime\system-images\...\system.img` 存在即表示已展开。
- `vc_redist.x64.exe` 未执行：宿主机已装 VC++ 2015–2022 x64 运行时（14.51.36247.00），没有额外装。
- 启动参数（`runtime\avd\apkstart.avd\emu-launch-params.txt`）：`-gpu host -memory 3072 -cores 4 -skin 720x1280 -change-locale zh-CN -dns-server 223.5.5.5,119.29.29.29`

### 启动 / 安装 / 启动应用

```powershell
# 启动（首次会自动展开镜像、建 AVD、开机，无需人工点击任何向导）
& "$env:TEMP\opencode\apkstart\ApkStart\ApkStart.exe"

# 也可以直接把 APK 交给它：自动部署运行时 → 安装 → 打开
& "$env:TEMP\opencode\apkstart\ApkStart\ApkStart.exe" "C:\Users\mozhi\JunLuo-Public\app\android\app\build\outputs\apk\release\app-x86_64-release.apk"
```

## 端口与连接命令

```powershell
$env:ANDROID_ADB_SERVER_PORT = '5044'
$adb = "$env:APPDATA\apkstart\runtime\platform-tools\adb.exe"

& $adb devices                      # → emulator-5554  device
& $adb -s emulator-5554 shell getprop ro.build.version.release
& $adb -s emulator-5554 shell wm size
& $adb -s emulator-5554 exec-out screencap -p > shot.png
```

## 设备参数

| 项目 | 值 |
|---|---|
| serial | `emulator-5554` |
| 型号 | `sdk_gphone64_x86_64`（Google Play 镜像） |
| Android 版本 | 14 |
| SDK | 34 |
| ABI | x86_64（含 ARM 转译，可装 arm64-v8a APK） |
| 分辨率 | 720×1280（`-skin 720x1280`，`wm size` 报 Physical 720x1280） |
| 密度 | 320 dpi（`wm density`）；可覆盖为 411 等做多密度抽检 |
| 构建类型 | `user`，`ro.debuggable=0`，无 `su` |
| 屏幕方向 / 传感器 | `hw.sensors.orientation=no`、`hw.gps=no`、`hw.camera.*=none` |

## 能测什么

- 流程回归：导航、页面进出、列表与弹层、设置项读写、持久化（重启后仍在）。
- `uiautomator dump`（已验证可 dump `/sdcard/window.xml`），可做元素定位脚本。
- 截图：`adb exec-out screencap -p`，720×1280 原尺寸。
- 录屏：`adb shell screenrecord /sdcard/x.mp4`（v1.3 可用）。
- logcat：全量 + `-b crash`；本次 `logcat -b crash` 为空。
- 多密度：`wm density <dpi>` 覆盖生效（实测 411），`wm density reset` 复原。
- 多分辨率：`wm size <WxH>` 覆盖（letterbox），可做窄屏/平板 dp（≥600dp）抽检。
- 冷/热启动耗时（AVD 有 quickboot 快照，数值仅供参考）。

## 不能测什么

- **1080×2400 像素基线**：这台是 720×1280 / 320dpi（≈360dp 宽），像素级与真机不可比，不能拿来当 37 屏基线的替代。
- **帧率与动画顺滑度**：host GPU 走 Windows 桌面 GL 转发，和真机 GPU 不是一回事；只判“渲染正确与否”，不判帧率。
- **天空昼夜**：Play 镜像 `user` 构建、无 root，改不了系统时间，`pageNight` 这类按时间切换的分支只能靠改代码/调试开关验，不能靠系统时钟。
- **BLE 手环 / 传感器**：无蓝牙硬件、`hw.sensors.orientation=no`、无相机、无 GPS，身体信号与相机感知的硬件路径测不了。
- **Android 16 行为差异**：镜像是 API 34；predictive back、新权限模型、新前台服务限制等 Android 15/16 行为测不到。
- **真机输入法 / 系统分享 / 通知样式**：镜像自带 AOSP 输入法与通知，和真机 ROM 不一致。
- ARM-only 应用的性能（能装，但走转译，慢且可能踩 `ndk_translation` 兼容问题）。

## 与真机的隔离约定

- ApkStart 用**专用 adb server 端口 5044**；仓库/Android Studio 的 adb 走 5037。两边互不可见（实测 5037 `adb devices` 为空，5044 才列出 `emulator-5554`）。
- **不要**对 `5555` 手动 `adb connect`：Play 镜像会弹“USB 调试”系统确认框，且会污染 studio/scrcpy 的设备列表。
- 不要在 5037 上 `adb kill-server` 或 `adb start-server` 去“清理”设备；要重启模拟器的 adb 就只操作 5044 这一路。
- 真机掉线时不要顺手把模拟器当替代品去验证真机专属项（像素基线、昼夜、手环）。

## 首次启动失败的排查要点

1. **没有硬件加速**：`& "$env:APPDATA\apkstart\runtime\emulator\emulator.exe" -accel-check`。若报 WHPX 不可用，需要管理员执行 `dism /online /enable-feature /featurename:HypervisorPlatform /all /norestart` 并重启（会开系统功能，须所有者本人操作）；Hyper-V 在跑时不要装 AEHD，两者冲突。
2. **镜像没展开**：看 `runtime\system-images\android-34\google_apis_playstore\x86_64\system.img` 是否存在（只有 `.xz` 说明还没展开）；展开失败会停在初始化，日志在 `%APPDATA%\apkstart\logs\app.log`。
3. **端口被占**：`5044`（adb server）、`5554`/`5555`（emulator）、`5556`（monitor）。被别的 adb/模拟器占了就换端口或先关掉占用进程；查看用 `Get-NetTCPConnection -LocalPort <port> -State Listen`。
4. **进程其实没起来**：`Get-Process emulator,qemu-system-x86_64,netsimd`；`runtime\avd\apkstart.avd\hardware-qemu.ini.lock\pid` 残留也会挡启动，确认无进程后删锁目录。
5. **装不进去/黑屏**：先 `adb devices` 是否 `device`（不是 `offline`/`unauthorized`），再看 `logcat -b crash`；ApkStart 自带「诊断/自检」页会翻出失败原因链（检测、连接、渲染、存储），比盲试快。
6. **GUI 卡在首次配置**：正常情况下首次启动全自动（本次未出现任何需要点击的向导）。若出现人工确认框，先记下窗口标题与按钮文字再来问，不要脚本乱点。

## 本次验证记录

- 安装 `app\android\app\build\outputs\apk\release\app-x86_64-release.apk`（88,967,248 B）→ `Success`，包名 `com.anonymous.junluo.trial`。
- `am start -n com.anonymous.junluo.trial/com.anonymous.junluo.MainActivity` → 前台，pid 4216。
- 首屏截图 `screenshots/after-unify/emulator/first-launch.png`：天空底 + 首页卡片 + 底部导航正常渲染，非白屏、非崩溃。
- `adb -s emulator-5554 logcat -b crash -d`：空，无 FATAL。
- 首次全流程无人工点击：自动展开镜像、建 AVD、开机、装 APK、拉起 Activity（`app.log`：`launch ok … first frame=true +3834ms`）。
- 收尾时已关闭整个环境（腾出 ~10 GB 内存与 CPU），quickboot 快照保留在 `runtime\avd\apkstart.avd\`，下次启动更快。
- **停止顺序有讲究**：只 `adb emu kill` 会触发 ApkStart 的看门狗自动重启（实测日志“运行时重启 1/4 次”），要真正停就先退出 ApkStart 主程序（托盘/窗口退出），再确认 `emulator` / `qemu-system-x86_64` / `netsimd` 与 5044 的 adb server 都已退出。

## AOSP AVD（可 root）

上一节那套（ApkStart + Play 镜像）是 `user` 构建、没有 `su`，改不了系统时钟，昼夜分支只能靠改代码验。这一节补的是**另一台**模拟器：AOSP `google_apis` 镜像 + `userdebug` 构建，可以 `adb root`、直接 `date` 改系统时间、`wm size` 任意改分辨率。两套并存互不替代。

### 为什么不复用 ApkStart 的运行时

| 需求 | Play 镜像（user） | AOSP（userdebug） |
|---|---|---|
| `adb root` | 不支持 | `restarting adbd as root` → `uid=0(root)` |
| 改系统时间 | 只能改代码/调试开关 | `date 010112002026.00` 直接生效 |
| `adb remount` 改 `/system` | 不行 | 可，走 overlayfs |
| 人工窗口化演示 | 有 GUI | 无头，靠截图 |

### 组件与体积（`android-build\sdk` 内新增）

| 组件 | 版本 | 体积 |
|---|---|---|
| `cmdline-tools;latest`（sdkmanager 19.0） | `commandlinetools-win-13114758_latest.zip`（143,040,480 B） | 157.1 MB |
| `emulator` | 37.3.10（build_id 16970787） | 1,077.7 MB |
| `system-images;android-36;google_apis;x86_64` | rev 7（`system.img` 4,211 MB） | 4,373.0 MB |

- 宿主机**没有装任何 Java**，`sdkmanager` 起不来。下载了便携 Temurin JDK 21.0.13.1+2（205,447,663 B，解压 328.5 MB）放在 `...\opencode\aosp-avd\jdk\`，只给 sdkmanager/avdmanager 用，没有改系统 `JAVA_HOME`/`PATH`。
- 镜像选 `google_apis` 而不是 `google_apis_playstore`：playstore 是 `user` 构建不可 root。API 36 有效，没有退到 35/34。
- 下载走 `dl.google.com` 直连，约 40 MB/s，装 emulator + 镜像共 78 s。

### AVD 参数

| 项目 | 值 |
|---|---|
| 名称 | `junluo-debug` |
| 路径 | `C:\Users\mozhi\AppData\Local\Temp\opencode\aosp-avd\avd\junluo-debug.avd\` |
| 设备档案 | `pixel_7`（Google） |
| 分辨率 / 密度 | 1080×2400 / 440 dpi |
| 内存 / data 分区 | 4096 MB / 6 G |
| 构建 | Android 16（API 36），`userdebug`，`ro.debuggable=1`，`dev-keys` |
| serial | `emulator-5560` |

`config.ini` 里改过的项：`hw.keyboard=yes`（guest `dumpsys input` 可见 `AT Translated Set 2 keyboard`）、`hw.lcd.density=440`、`hw.ramSize=4096`、`disk.dataPartition.size=6G`、`hw.gpu.mode=swiftshader_indirect`。

### 启动

```powershell
# 一条命令（脚本已写好，见 ...\opencode\aosp-avd\launch-aosp.cmd）
& "$env:TEMP\opencode\aosp-avd\launch-aosp.cmd"

# 等价的手工命令
$base = "C:\Users\mozhi\AppData\Local\Temp\opencode\aosp-avd"
$sdk  = "C:\Users\mozhi\AppData\Local\Temp\opencode\android-build\sdk"
$env:ANDROID_SDK_ROOT = $sdk
$env:ANDROID_AVD_HOME = "$base\avd"        # AVD 不在默认 ~\.android\avd
$env:ANDROID_ADB_SERVER_PORT = '5038'      # 专用 adb server，避开 ApkStart 的 5044 与 5037
& "$sdk\emulator\emulator.exe" -avd junluo-debug -port 5560 -no-window -no-audio `
  -no-boot-anim -gpu swiftshader_indirect -no-snapshot -writable-system
```

- `-no-snapshot` 是刻意的：每次都是真冷启动，测“冷启动到首帧”才有意义；代价是没有 quickboot。
- `-writable-system` 让 `adb remount` 可用（overlayfs，`verity disabled`），改 `/system` 后需重启一次才落到下一次挂载。
- `emulator.out.log` 里会出现 `ERROR | Unable to connect to adb daemon on port: 5038`——这是在 adb server 起来之前抢先注册导致的，**不影响**后续：server 起来后靠端口扫描会认到 `emulator-5560`。想消掉这行就先 `adb start-server` 再启模拟器。

### 实测数据（2026-12-08）

| 项目 | 结果 |
|---|---|
| 冷启动（到 `sys.boot_completed=1`） | **56.5 s** |
| `adb -s emulator-5560 root` | `restarting adbd as root` |
| `adb shell id` | `uid=0(root) gid=0(root) … context=u:r:su:s0` |
| 改时间 | `settings put global auto_time 0` → `date 010112002026.00` → `Thu Jan  1 12:00:00 CST 2026`（epoch 1767240000） |
| 恢复时间 | `settings put global auto_time 1` → 8 s 内自动对齐回 `Tue Dec  8 14:12:57 CST 2026`，`auto_time=1` |
| `adb remount` | `Verity disabled; overlayfs enabled`，提示“Now reboot your device”（下次开机生效） |
| 分辨率 | `wm size 720x1280` 生效（720×1280 截图正常）→ `wm size reset` 复原 1080×2400 |
| 装 APK | `app-x86_64-release.apk`（88,984,684 B）→ `Success`，5.1 s |
| 首启 | `am start -W` → `LaunchState: COLD`，`TotalTime: 550` |
| 首屏 | `screenshots/after-unify/aosp/first-launch.png`，天空底 + 四张卡片 + 底栏渲染正常 |
| `logcat -b crash` | 空；主 buffer 无 `FATAL EXCEPTION` / `ANR in` |
| 磁盘 | 装前 87.4 GB 可用 → 装后 76.1 GB（本套共 ~11.3 GB，其中 AVD 实例 4.19 GB） |

### 首次使用的手动步骤

镜像自带 GMS，App 请求定位时会弹 `com.google.android.gms/…LocationSettingsCheckerActivity`（“For a better experience… Location Accuracy”）。**点一次 `Turn on`** 即可，之后不再弹；点 `No thanks` 会在下次请求时再弹。这一台是 debug 机器，GMS 开着无妨，只是拦首屏截图。

### 与 ApkStart 的分工

| | AOSP `junluo-debug` | ApkStart `apkstart` |
|---|---|---|
| 用途 | 昼夜时钟、root 操作、任意分辨率/密度的机械抽检 | 给人看的窗口化效果、日常流程回归 |
| 有窗口 | 无（`-no-window`，只看截图） | 有 GUI |
| 分辨率 | 1080×2400 @440（可 `wm size` 任意覆盖） | 720×1280 @320 |
| Android | 16 / API 36 / userdebug | 14 / API 34 / user |
| 改时间 | 支持 | 不支持 |

昼夜验证就在这一台做：`date` 推到夜里 → 截图 → `auto_time=1` 复原。像素基线仍以真机（小米 14 / 1080×2400）为准，这台只做逻辑分支的“是不是切了”。

### 隔离约定

- **serial 必须显式 `-s emulator-5560`**。两台模拟器共用同一份 device 命名空间（`emulator-<console port>`），漏掉 `-s` 会打到 `emulator-5554`（ApkStart 那台）。
- AOSP 用 **adb server 5038**，控制台 5560 / adb 5561；ApkStart 用 **5044**，控制台 5554 / adb 5555。互不 `kill-server`。
- **5037 那一路上有两台真机相关的东西，一律不动**：不 `adb kill-server`、不 `adb start-server`、不 `install`。
- 实测（本次）：
  - `ANDROID_ADB_SERVER_PORT=5037` → 仅 `emulator-5554`
  - `ANDROID_ADB_SERVER_PORT=5038` → `emulator-5554` + `emulator-5560`
  - `ANDROID_ADB_SERVER_PORT=5044` → ApkStart 自己那一路
- **修正上一节的说法**：第 111 行写“5037 `adb devices` 为空”，本次不成立——5037 的 server 会按端口扫描认到 `emulator-5554`（`device` 状态，可操作）。所以“互不可见”要靠端口与 `-s` 自觉，不能靠 server 隔离。本次全程没有对 5554 下过任何写操作。

### 已知限制

- **无 Play 服务完整性**：是 `google_apis`，有 GMS 但缺 Play Store 与部分 Google 后台；依赖 Play 登录/支付/推送的路径测不了。
- **无 BLE**：`netsimd` 起来了但没有真实蓝牙硬件，手环配对/广播测不了；`hw.sensors.orientation` 等虚拟传感器只在“有信号”层面可用。
- **软件渲染**：`-gpu swiftshader_indirect`，帧率不代表真机（`dumpsys gfxinfo` 的 janky 比例、动画掉帧都不能作为结论），只判“渲染对不对”。
- **冷启动固定 ~1 分钟**：`-no-snapshot` 无 quickboot；要快速迭代就临时去掉该参数（但会破坏冷启动测量）。
- **AVD 在 `Temp\opencode` 下**：系统清理临时目录会连 AVD 实例一起删，重建约 78 s（镜像在 SDK 目录，不受影响）。
