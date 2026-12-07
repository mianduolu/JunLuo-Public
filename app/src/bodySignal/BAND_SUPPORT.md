# 穿戴设备型号支持调研（N4-b）

调查日期：2026-12-08。范围：`app/src/bodySignal/**` 与设备扫描入口 `app/src/screens/BodySignalScreen.tsx`（只读）。
结论先行：**本版本采用「扩展现有连接层 + 设备档案表」；小米手环 8 Pro 只做识别与标准 GATT 心率只读，不实现小米 FE95 加密协议。** 没有真机 8 Pro，未声称真机验证。

---

## 1. 现有连接层支持哪些设备、怎么识别

| 设备族 | 识别依据 | 认证 | 已验证能力 |
|---|---|---|---|
| Mi Band 6（含 Mi Smart Band 6 / Xiaomi Smart Band 6 广播名） | 广播名精确匹配；服务指纹为 `180D` 标准心率 + Huami 2021 `00000016/00000017` + `FEE0` | Huami 2021（ECDH B-163 + AES-ECB 分包） | 心率、连续心率控制、电量、活动历史；睡眠为只读时长 |
| COLMI R02/R06/R10/R12 戒指 | 广播名 `R0\d_[0-9A-Z]{4}`，或包含 R02/R06/R10/R12/Colmi/Yawell/R99/Ring | 无（自定义 `FFF0/FEE7/BE94/AE00` 通道） | 仅安全指令；R99 心率单独验证 |
| SmartHealth R99 | 服务 `be94...` + 写入/通知特征 | 无（自定义包） | 心率（单次），电量只在诊断路径 |
| 标准 GATT 心率设备 | 服务 `180D`，特征 `2A37` 可通知/指示 | 无 | 心率只读 |
| 未知设备 | 无匹配 | 无 | 无 |

识别顺序（`colmiConnection.ts` 连接流程）：

1. 扫描阶段 `rankColmiScanCandidate` 按广播名给出 strong/model/weak/nearby 置信度（`colmi/colmiDeviceFilter.ts:36-82`）。
2. 连接后 `discoverAllServicesAndCharacteristics`，由 `detectBodySignalBleCapabilities` 判断 `smarthealth_r99 / standard_gatt / Huami 2021`（`colmi/bodySignalBleCapabilities.ts:69-120`）。
3. `probeBodySignalCapabilities` 把传输能力映射为设备族与可写 purpose（`device/bodySignalCapabilityProbe.ts:64-130`）。
4. `registerPersistedBodySignalDevice` 把设备档案写入 `body_signal_devices`（`device/bodySignalDeviceRepository.ts:33-52`）。
5. 标准 GATT + Huami 2021 时走 `authenticateMiBand6AndSubscribeHeartRate`（`colmi/colmiConnection.ts:1517-1615`）；其余走 COLMI 安全初始化。

关键常量：`0000180D/2A37` 心率、`00002A39` 控制点、`00002A2B` 校时、`00000016/17` Huami 2021 通道（`colmi/colmiBleConstants.ts:26-32`）。

---

## 2. Mi Band 6 与 Xiaomi Smart Band 8 Pro 的已知差异

| 维度 | Mi Band 6 | Xiaomi Smart Band 8 Pro |
|---|---|---|
| 广播名 | 精确 `Mi Smart Band 6`（Gadgetbridge `HuamiConst.MI_BAND6_NAME`，不区分大小写） | `^Xiaomi Smart Band 8 Pro [0-9A-F]{4}$`（Gadgetbridge `MiBand8ProCoordinator`） |
| 主传输 | BLE GATT：`180D` 心率 + `FEE0` Huami 私有服务 | BLE `0000FE95` 小米服务；Gadgetbridge 将 8 Pro/9/9 Pro 声明为 `BT_CLASSIC`，主协议可走 SPP |
| 命令通道 | `FEE0/0004`（活动控制）、`FEE0/0005`（活动数据）、`FEE0/0006`（电量） | `FE95/00000051`（读/通知）、`00000052`（写）、`00000053`（活动数据）、`00000055`（上传） |
| 认证 | Huami 2021：`00000016` 写、`00000017` 读写/通知；B-163 ECDH，16 字节 key，AES 分包 | Xiaomi 加密握手：16 字节 secret（32 位 hex）；phone nonce + watch nonce，HMAC-SHA256 `miwear-auth` 派生密钥，AES-CCM（32-bit MAC），随后是加密 protobuf |
| 命令数据格式 | 自定义二进制包（活动 8 字节/分钟，电量 3 字节前缀） | Protobuf（`XiaomiProto.Command`，activity / daily summary / sleep / heart rate / spo2 / stress 等 service） |
| 心率 | 标准 `180D/2A37` 通知 + `2A39` 控制点；App 已验证连续测量 | 协议侧由 Xiaomi health service 提供；标准 `180D` 是否存在取决于固件，本版本只在运行时发现时只读订阅 |
| 电量 | `FEE0/0006` 读取，App 已验真 | Xiaomi protobuf 电量 service，未知具体字段；没有可用的 FEE0 证据 |
| 睡眠 | 复用活动历史流，按 8 字节分钟记录解析时长（未开放阶段） | Xiaomi protobuf 睡眠/阶段 service，字段与分包未在本仓库验证 |
| 血氧/压力/HRV | 账本标记 `awaiting_fixture`，不开放 | Gadgetbridge 有对应 service，但本仓库无 fixture，不开放 |
| 固件特性 | 标准 GATT 暴露 + 第三方心率开关 | 更依赖小米私有加密会话；Gadgetbridge 标记 experimental |

### 2.1 8 Pro 协议确定到的细节（可公开交叉验证）

- 服务/特征 UUID：`0000FE95-0000-1000-8000-00805F9B34FB`、`00000051`、`00000052`、`00000053`、`00000055`（Gadgetbridge `service/devices/xiaomi/XiaomiUuids.java`）。
- 认证：`XiaomiAuthService.startEncryptedHandshake()` → 手机 nonce；`computeAuthStep3Hmac()` 以 `phoneNonce||watchNonce` 为 HMAC key、16 字节 secret 为消息，再以 `"miwear-auth"` + 计数器扩展 64 字节；前 16/16/4/4 字节分别作解密 key、加密 key、解密 nonce、加密 nonce；AES-CCM tag 32 bit。
- 设备名规则：`^Xiaomi Smart Band 8 Pro [0-9A-F]{4}$`。
- Gadgetbridge 连接类型为 `BT_CLASSIC`，说明至少部分 8 Pro 固件以经典串口为主通道；本 App 只有 BLE（`react-native-ble-plx`），这是当前无法完整支持的根本原因，而不是缺少某条命令。

以上是**协议事实**，不是本仓库已验证的行为。没有 8 Pro 真机，不能声称认证、心率、活动、睡眠或电量在 8 Pro 上可用。

---

## 3. 现有代码里硬编码 Mi Band 6 的位置

> 行号以本次提交前的工作区为准；`deviceProfiles.ts`、`BandDeviceSummary.tsx`、`audit-band-profiles.mjs` 为本次新增。

| 文件:行 | 硬编码内容 | 影响 |
|---|---|---|
| `colmi/colmiDeviceFilter.ts:7` | `SUPPORTED_MI_BAND_6_NAMES` 三个精确广播名 | 8 Pro 名称不匹配，扫描只能落到 nearby/未知 |
| `colmi/colmiDeviceFilter.ts:47-62` | Mi Band 6 精确匹配 → strong 100 分 | 没有其他小米型号分支 |
| `colmi/colmiBleConstants.ts:31-32` | 只定义 Huami 2021 `00000016/17` | 没有 FE95 常量 |
| `colmi/bodySignalBleCapabilities.ts:88-101` | “标准心率 + Huami 2021” 才认作小米手环 | 8 Pro（FE95）会落到 `standard_gatt` 或 unknown |
| `device/bodySignalCapabilityProbe.ts:69-101`（改前） | 设备族只有 `mi_band_6 / smarthealth_r99 / standard_gatt / unknown`；电量/活动只在 `mi_band_6` 下开放 | 无法表达 FE95 型号 |
| `colmi/colmiConnection.ts:1517-1615` | `authenticateMiBand6AndSubscribeHeartRate` 是唯一“小米手环”认证入口 | 8 Pro 会被引导到 Huami 认证或失败 |
| `colmi/colmiConnection.ts:887-898` | 电量读取要求 `profile.family === 'mi_band_6'` + Huami auth | 8 Pro 电量不可读 |
| `colmi/colmiConnection.ts:960-975` | 活动读取要求 `profile.family === 'mi_band_6'` + Huami auth | 8 Pro 活动不可读 |
| `colmi/colmiConnection.ts:2069-2093` | 默认初始化发送 COLMI 手机名/校时/电量包 | 对 8 Pro 属错误协议，必须分支跳过 |
| `colmi/miBand6AuthSession.ts:334-391`、`miBand6AuthProtocol.ts:223-337` | 认证会话/密钥长度/endpoint 全部 Mi Band 6 | 不能复用于 FE95 |
| `colmi/miBand6BatteryProtocol.ts:1-2,18-24` | `FEE0/0006` 电量解析 | 8 Pro 无对应证据 |
| `colmi/miBand6ActivityProtocol.ts:3-7` | `FEE0/0004/0005` 活动流 | 8 Pro 数据在 FE95 protobuf |
| `colmi/miBand6TimeProtocol.ts:3-8` | `2A2B` + Huami auth 校时判定 | 8 Pro 校时未实现 |
| `miBand6SleepInspection.ts:40,89` | 睡眠检查要求 `huami2021AuthStatus === 'authenticated'` | 8 Pro 睡眠不可读 |
| `bodySignalGuardianPolicy.ts:43-44` | 全天守候只允许主设备 `family === 'mi_band_6'` | 8 Pro 不开放守候（有意保留） |
| `MiBand6SleepSection.tsx:27` | 睡眠历史列表只筛 `family === 'mi_band_6'` | 8 Pro 不会出现睡眠区块（有意） |
| `screens/BodySignalScreen.tsx:336,584,1038` | 守候文案、主设备 Mi Band 6 判断、5 分钟连续测量 | UI 层仍以 Mi Band 6 为默认 |
| `evidence/bodySignalCapabilityLedgerData.ts:132-206` | Mi Band 6 认证/心率/电量/活动/睡眠证据 | 8 Pro 没有账本条目，按默认拒绝 |

说明：`screens/BodySignalScreen.tsx` 不在 N4-b 的写入所有权内，本次没有修改；设备扫描/连接页通过连接层新增的 `bandModel` 与 `statusMessage` 显示型号与“仅识别”状态。

---

## 4. 技术路线：扩展现有连接层 + 设备档案表

**选择：扩展，而不是新增独立连接器。**

理由：

1. 扫描、权限、连接队列、断开清理、诊断日志、设备档案落库、后台守候都在 `colmiConnection.ts` 一处；另起连接器会复制这些状态机，并让“当前主设备”出现两个真相源。
2. 8 Pro 的传输发现、标准 GATT 心率订阅、设备档案、UI 能力门控可以复用现有代码；真正缺失的是 FE95 protobuf 与加密会话，属于“一个传输后端”，不是“另一套设备管理”。
3. 现有账本与写入白名单按 family 拒绝未知能力；新增 `xiaomi_fei95` family 后，未登记能力自动为 forbidden，安全边界不变。
4. 独立连接器只有在同时支持 FE95 加密、protobuf 编解码、活动/睡眠/电量字段时才划算；本版本不实现这些，先做档案与分支更符合“只实现能确定的部分”。

新增结构：

- `src/bodySignal/deviceProfiles.ts`：型号、广播名正则、传输、能力、UI 门控、支持状态。
- `device/bodySignalDeviceTypes.ts`：`BodySignalDeviceFamily` 新增 `xiaomi_fei95`。
- `device/bodySignalCapabilityProbe.ts`：按档案给出 family；FE95 不产生任何 verified 写入。
- `colmi/colmiConnection.ts`：
  - 连接前按广播名/服务解析档案；
  - FE95 设备跳过 COLMI/Huami 初始化与私有通道订阅；
  - 仅在设备真实暴露 `180D/2A37` 时只读订阅标准心率；
  - `writeColmiPacket` 对 FE95 直接拒绝，避免旧 UI 的诊断按钮误写。
- `BandDeviceSummary.tsx` + `BodyDataFeature.tsx`：显示当前型号与能力；活动/睡眠区块按档案隐藏。
- `MiBand6ActivitySection.tsx`：当前连接为 FE95 时整块隐藏。

---

## 5. 本版本实现了什么、什么标记未支持

### 已实现（静态/模拟验证）

- 扫描识别：`Xiaomi Smart Band 8 / 8 Pro / 9 / 9 Pro` 广播名 → strong 候选，带 `modelId/modelName`。
- 档案表：6 个档案（Mi Band 6、8、8 Pro、9、9 Pro、FE95 通用）；每个都有能力集与支持说明。
- 连接分支：
  - Mi Band 6：原有 Huami 2021 认证/电量/活动/睡眠路径完全不变。
  - FE95 设备：连接、发现服务、识别型号、落设备档案；不发送 COLMI/Huami 写入；不订阅 FE95 私有通道。
  - FE95 + 标准 `180D`：只读订阅标准心率（是否可用取决于固件，未在 8 Pro 真机验证）。
  - 未知设备：保持原行为。
- 写入保护：FE95 设备的 COLMI 安全指令写入直接拒绝。
- UI：身体数据页显示当前型号、支持状态与能力表；FE95 设备隐藏活动/睡眠区块；设备页的活动区块在 FE95 下隐藏。
- 单元测试：`app/scripts/audit-band-profiles.mjs`，已接入 `npm run check`。

### 未支持（明确标记）

- 小米 FE95 加密握手与 protobuf 命令（无第三方依赖，未臆造实现）。
- 8 Pro 的活动历史、睡眠、电量、血氧、压力、HRV、运动、校时、全天守候。
- 8 Pro 的 SPP/经典蓝牙主通道（App 仅 BLE）。
- 8 Pro 的标准心率：代码只在运行时发现 `180D/2A37` 时尝试只读订阅；没有真机证据，不宣称可用。
- 8 Pro 的固件升级、绑定、任意写入（账本默认拒绝）。

---

## 6. 验证状态

| 项目 | 方式 | 结果 |
|---|---|---|
| TypeScript | `npm run typecheck` | 通过 |
| 设备档案/协议分支 | `node scripts/audit-band-profiles.mjs`（模拟服务表） | 14 组断言通过 |
| Mi Band 6 回归 | 同一脚本模拟 FEE0/180D/16/17 服务 | 认证/活动/电量/连续心率分支与改前一致 |
| 8 Pro 识别 | 模拟广播名 + FE95 服务 | 识别为 `xiaomi_smart_band_8_pro`；能力全部未支持，写入白名单为空 |
| 8 Pro 真机 | **未执行**（无真机） | 未声称通过 |
| 8 Pro 认证/数据 | **未实现** | — |

已知边界：

- 8 Pro 可能只在经典蓝牙 SPP 上提供主协议；本 App 的 BLE 发现可能只能看到标准心率或完全不可用，这属于预期内的“仅识别”。
- 8 Pro 广播名若为其他语言/后缀，会落到 FE95 通用档案或 nearby，不会被误认成 Mi Band 6。
- 现有 `BodySignalScreen.tsx` 不在本包所有权内；它的连续测量/守候按钮仍按 Huami 能力禁用，不会向 8 Pro 发写包。

---

## 7. 参考资料

- 本仓库证据账本：`app/src/bodySignal/evidence/bodySignalCapabilityLedgerData.ts`（Mi Band 6 真机 fixture 与 Gadgetbridge 提交 `0a067d7313d0` 的路径记录）。
- Gadgetbridge（AGPL-3.0，仅作协议交叉验证，不复制代码）：
  - `devices/xiaomi/miband8pro/MiBand8ProCoordinator.java`（名称正则、`BT_CLASSIC`、experimental）
  - `devices/xiaomi/miband8/MiBand8Coordinator.java`
  - `devices/xiaomi/miband9/MiBand9Coordinator.java`、`miband9pro/MiBand9ProCoordinator.java`
  - `devices/huami/miband6/MiBand6Coordinator.java`、`devices/huami/HuamiConst.java`
  - `service/devices/xiaomi/XiaomiUuids.java`（FE95/51/52/53/55）
  - `service/devices/xiaomi/XiaomiBleSupport.java`（服务选择、加密通道、活动数据）
  - `service/devices/xiaomi/XiaomiAuthService.java`（nonce、HMAC-SHA256 `miwear-auth`、AES-CCM）
  - `service/devices/xiaomi/activity/**`、`services/**`（protobuf service 结构）
- 访问日期：2026-12-08；GitHub 镜像 HEAD `a0948ee1cbc2a870f91d313f8e37df5f524465f7`（2024-12-22），与账本引用的 Codeberg 提交可能不同，协议结论以路径与字段为准。
