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
