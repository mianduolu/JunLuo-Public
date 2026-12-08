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
