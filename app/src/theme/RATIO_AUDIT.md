# 多分辨率破版盘点（ApkStart 模拟器）

- 采集日期：2026-12-08
- 设备：`emulator-5554`，Android 14 / SDK 34 / x86_64（Play 镜像，无 root）
- 应用：`com.anonymous.junluo.trial` 君落试用，versionName 1.0.2 / versionCode 3
- adb：专用端口 `5044`（未操作 5037 真机）
- 结论：**36 个视口×页面组合中，破版 2、勉强 12、正常 22；没有页面完全进不去。**
- 采集脚本：`app/tools/ratio-matrix.ps1`

> **重要前提（先看）**
> 1. 截图来自**已安装的 APK（构建时间 03:16，安装于 11:09）**。采集期间另一会话已把四区首页提交到分支（`d7285f4 HOME-2`、`eabde00 HOME-3`），但**没有构建进 APK**；本机只有 `app/android/app/debug.keystore`，没有 trial release keystore，无法用同一签名重建覆盖安装。所以「首页」结论只对**已安装的九宫格首页**成立，四区首页必须在拿到 trial 签名后重跑 A/C 两组。
> 2. 采集前模拟器数据分区损坏（`/data/system/users/0/settings_secure.xml` 丢失，system_server 循环崩溃），已 `-wipe-data` 重建并重装 APK。因此所有页面都是**空数据态**：没有消息、账本、日程、小剧场。空态看不出长列表/多卡片时的底部裁切，这是本次最大盲区。

## 1. 视口矩阵

| 组 | wm size | density | 等效 dp | 代表机型 | 采集数 |
|---|---|---|---|---|---|
| A 小屏 | 720×1280 | 320 | 360×640 | 小屏手机（设备原始值） | 12/12 + 抽屉 |
| B 主流 | 1080×2400 | 440 | 393×873 | 小米 14（当前真机基线） | 12/12 + 抽屉 |
| C 宽屏/平板 | 1600×2560 | 320 | 800×1280 | 平板 / 折叠展开 | 12/12 + 抽屉 |

- C 组 800dp 已越过 600dp 平板断点。
- 截图实际像素 = `wm size` 覆盖值（不是 letterbox）：三组 PNG 分别是 720×1280、1080×2400、1600×2560。

## 2. 采集方式

```powershell
# 每组一条命令（OutDir 相对仓库根）
pwsh -File app/tools/ratio-matrix.ps1 -Width 720  -Height 1280 -Density 320 -OutDir screenshots/after-unify/ratio/A-720x1280
pwsh -File app/tools/ratio-matrix.ps1 -Width 1080 -Height 2400 -Density 440 -OutDir screenshots/after-unify/ratio/B-1080x2400
pwsh -File app/tools/ratio-matrix.ps1 -Width 1600 -Height 2560 -Density 320 -OutDir screenshots/after-unify/ratio/C-1600x2560
```

流程：`wm size`/`wm density` 覆盖 → 关系统动画 → 每页 `am force-stop` + `am start` → `uiautomator dump` 取文字/`content-desc` 锚点 → 点按中心 → `screencap` 存图 → 下一页。结束（含异常）在 `finally` 中 `wm size reset`、`wm density reset`，并把系统动画恢复为 1。

- 锚点取不到时只记 `MISS` 并继续，不盲点坐标；本次 0 个 MISS。
- 每页结果落在 `<OutDir>\results.json`（`captured/ok/miss` + 逐页状态）。
- 同步应用了一处环境修复：ApkStart 的 `apps.json` 里残留 `orientationOverride: "landscape"`，会把运行环境重启成 1280×720；已改为 `null`，`settings.json` 的 `portrait` 改为 `720x1280`、`landscape` 改为 `false`（备份为 `*.bak-ratio`）。否则所有竖屏截图都会被横屏替换。

## 3. 判定口径

- **破版**：内容被裁切/不可达，或宽屏下布局意图失效（动作与文案脱节、元素被甩到对侧）。
- **勉强**：可读可用，但有截断、异常换行、单列拉伸、间距失衡。
- **正常**：没有上述问题；空数据留白不算破版。

## 4. 逐屏结果

截图根目录：`screenshots/after-unify/ratio/<组>/`，同一行三组文件名相同。

| 页面 | A 小屏 | B 主流 | C 宽屏 | 主要问题 | 截图路径 |
|---|---|---|---|---|---|
| 首页（旧构建） | **破版** | 正常 | 勉强 | A：底部「专注 / 现在该做」被底边截断，聊天入口只剩 **6px**（实测 bounds `[40,1274][680,1280]`），页面不可滚动。C：功能卡按宽度撑到 245dp、图标仍固定 78dp，视觉间距被拉空；底部两张 372dp 方块正好占满 800dp 内容宽。**分支已改成四区首页，未进入 APK，本行不代表新首页。** | `home.png` |
| 设置 | 正常 | 正常 | 勉强 | C：无 max-width，单列列表拉到 764dp，「待连接 / 配置」状态贴到屏幕最右端。A/B 正常（「时光天空·跟…」是既有的 118 宽截断，不算比例问题）。 | `settings.png` |
| 记忆 | 勉强 | 勉强 | 正常 | A/B：顶部 tab 行是横向滚动，最右 tab（A 的「时间轴」、B 的第 7 个）在右边缘被切掉半个字；标签行同样把第 7 个 chip 切一半，无渐隐或右侧留白提示。C 反而能展开 7 个 tab。 | `memory.png` |
| 小账本 | 正常 | 正常 | 勉强 | C：摘要卡左右两列相距 ~1400px；「手动记一笔」输入框和「记下来」按钮拉到 ~750dp，单列拉伸。 | `expense.png` |
| 日程（四象限） | 勉强 | 正常 | 正常 | A：页头副标题被压成「白云小姐在排这一…」；2×2 四象限本身贴合屏高，底部不被裁。 | `schedule.png` |
| 一起专注 | 正常 | 正常 | 勉强 | C：单列表单拉到 750dp，「一起开始」全宽；一屏能放下全部控件，但输入框/按钮尺寸偏大。 | `focus.png` |
| 与你 / 身体 | 正常 | 正常 | 勉强 | C：记录时间、备注、保存按钮全宽；疼痛 3 列在 800dp 下每格 ~250dp，控件显得过大。底部「历史」被导航条切住但可滚动。 | `period.png` |
| 共读 | 正常 | 正常 | 正常 | 书架是 3 列（30.5%）随宽度缩放；C 下封面约 233dp，偏大但合理。空书架只有 2 个占位、右侧留白，是数据空态，不是破版。 | `co-reading.png` |
| 剧场（小剧场） | 正常 | 正常 | 勉强 | C：页头、新建条、搜索框全部拉满 764dp，内容区下方大片空白，标题层级在大屏偏小；没有裁切。 | `theater.png` |
| 拾荧 | 正常 | 正常 | **破版** | 任务清单里的「拾影」，应用内名称/路由是「拾荧」(shiying)。C：「现在捡一捡」按钮被 `flex-wrap` 甩到卡片右上角，与「现在回头看看」及说明文字相距 ~900px，动作和文案完全脱节（A/B 是按钮另起一行，正常）。 | `shiying.png` |
| 往来 | 勉强 | 正常 | 正常 | A：页头副标题被截成「白云苍狗·动态、评论和两小只…」；内容区正常。 | `letter.png` |
| 聊天（含抽屉） | 勉强 | 正常 | 勉强 | A：输入框占位「请先完成白云与连接」折成两行。C：输入条 ~595dp，抽屉占 82%（~656dp）无 max-width，消息气泡上限 94% 宽，长文本会拉出过长行宽。 | `chat.png`、`chat-drawer.png` |

## 5. 汇总

### 5.1 分级计数

| 组 | 破版 | 勉强 | 正常 |
|---|---|---|---|
| A 小屏 | 1（首页） | 4（记忆、日程、往来、聊天） | 7 |
| B 主流 | 0 | 1（记忆） | 11 |
| C 宽屏 | 1（拾荧） | 7（首页、设置、小账本、专注、与你、剧场、聊天） | 4 |
| **合计** | **2** | **12** | **22** |

### 5.2 最严重的 5 个页面

> 严格按口径只有 2 个「破版」。下面按「破版优先、再看勉强覆盖面」排序；第 5 名是并列的宽屏单列拉伸。

1. **首页（旧构建）** — A 破版：聊天入口仅 6px、底部工具卡被裁、整页不可滚动；C 勉强：固定方块随宽度放大导致大间距与全宽拉伸。四区首页已提交但未构建，需另测。
2. **拾荧** — C 破版：行动按钮与说明文字脱节到卡片两端（`flex-wrap` 在宽屏把按钮甩到右上角）。
3. **聊天** — A 勉强：输入占位折行；C 勉强：输入条 ~595dp、抽屉 82% 无上限、气泡行宽 94%。
4. **记忆** — A/B 勉强：顶部 tab 与标签行在最右被切半个字；C 正常。
5. **设置** — C 勉强：单列列表 764dp 全宽、状态贴到屏幕远端；小账本 / 一起专注 / 与你 / 剧场同因，并列。

### 5.3 最常见的 3 类问题

1. **宽屏没有 max-width / 断点**：设置、小账本、专注、与你、剧场、聊天抽屉、聊天输入条共 7 处，≥600dp 后单列或整块拉满 764dp 以上。这是覆盖面最大的一类。
2. **尺寸只按宽度推导的固定方块**：首页的 `featureSize`/`toolSize` 只由 `width` 计算，高度不足时把后续内容挤出屏幕；宽度变大时又把间距撑开。拾荧的 `flex-wrap` 行把按钮甩到对侧也属于「宽度变化没有约束」。
3. **单行硬截断 + 横向滚动贴边**：`AppHeader` 标题/副标题固定 `numberOfLines={1}`，小屏把「白云小姐在排这一…」「白云苍狗…」直接截掉；记忆的 tab/chip 横滚行在右边缘切半个字，没有任何渐隐或内边距提示。

## 6. 与代码的对应

> 除首页外，以下文件在当前工作树与已安装构建一致。首页行号取自提交 `fe27b91` 的 `HomeScreen.tsx`（旧九宫格首页，对应已安装构建）；当前分支已改为四区首页（`d7285f4`、`eabde00`），行号不再对应，首页代码定位仅用于解释旧构建截图。`app/tools/ratio-matrix.ps1` 在 HEAD 里已有一版草稿，本次按任务要求重写。

| 问题 | 文件:行 | 说明 |
|---|---|---|
| 首页小屏底部被裁、聊天入口 6px（旧构建） | `fe27b91:app/src/screens/HomeScreen.tsx:253-259`、`:550`、`:564-571`、`:574-585`、`:597-603` | `featureSize=(width-40-24)/3`、`toolSize=(width-16)/2` 只按宽度算；图标固定 78；`page` 是 `flex:1 + justifyContent:'space-between'` 的**非滚动**容器，高度不够时溢出底边。实测 360×640dp 下聊天入口只剩 6px。 |
| 首页宽屏大间距/全宽拉伸（旧构建） | `fe27b91:app/src/screens/HomeScreen.tsx:258-259`、`:673-677` | 卡片边长随宽度线性放大，`featureGrid` 只 `flexWrap`，没有 `maxWidth` 或 `min(cellW, cellH)` 约束。 |
| 记忆 tab/chip 右边缘切字 | `app/src/screens/MemoryScreen.tsx:2473-2487`、`:2732-2741`、`:3216-3231` | `modeBar`/`domainRow` 是横向 `ScrollView`，`modeBarContent` 只有 `gap:4`，没有右侧内边距或边缘渐隐；最右项正好压在屏幕边缘。 |
| 日程/往来副标题被截断 | `app/src/components/AppHeader.tsx:81-83` | 标题与副标题都 `numberOfLines={1}`；标题列 `flex:1`、两侧按钮固定，小屏只能截断。 |
| 聊天小屏占位折行 | `app/src/screens/ChatScreen.styles.ts:1676-1680`、`:1832-1843` | `composerRow` 一行塞下「+ / 录音 / 输入 / 发送」，`inputBar` 只 `flex:1`，A 组可用宽度不足，占位折两行。 |
| 聊天宽屏行宽过长 / 抽屉过宽 | `app/src/screens/ChatScreen.styles.ts:21-22`、`:832`、`:908`、`:1832-1843` | 抽屉 `width:'82%'` 无 max；气泡 `maxWidth:'94%'/'86%'` 是相对容器而非绝对可读宽度；输入条 `flex:1` 无上限。对比：往来抽屉有 `maxWidth:360`（`LetterScreen.tsx:1028`），可作为参照。 |
| 拾荧宽屏按钮脱节 | `app/src/shiying/ShiyingFeature.tsx:1137-1152`（结构 `:851-879`） | `pickToolbarMain` 是 `flexDirection:'row' + flexWrap:'wrap'`，`pickToolbarCopy` `flex:1 + minWidth:190`、`pickButton` `minWidth:126`；窄屏装不下会换行，宽屏装得下就把按钮推到最右，和文案断开。 |
| 设置宽屏单列拉伸 | `app/src/screens/SettingsScreen.tsx:160`、`:272`、`:307-309` | `content` 只有 `paddingBottom`，页面 `paddingHorizontal:18`，无 `maxWidth`/两列断点。 |
| 小账本宽屏单列拉伸 | `app/src/screens/ExpenseScreen.tsx:3215` | `content` 为 `paddingHorizontal:20`，金额卡/表单/主按钮随容器 100% 宽。 |
| 专注宽屏单列拉伸 | `app/src/screens/FocusScreen.tsx:2176-2179`（`prepareContent` padding 20）、`:2126-2129`（root） | 滚动内容只有 `padding:20`，没有宽度上限。 |
| 与你宽屏单列拉伸 | `app/src/screens/PeriodScreen.tsx:639` | 外层 `paddingHorizontal:18`，记录表单与保存按钮全宽。 |
| 剧场宽屏单列拉伸 | `app/src/screens/TheaterScreen.tsx` + 主题布局 | 页头/新建条/搜索框随容器全宽，无 `maxWidth`；内容区在高屏下大面积留白。 |
| 共读 3 列书架随宽度放大 | `app/src/reading/components/readingStyles.ts:284-297` | `bookCell` 固定 `width:'30.5%'`，C 下每本封面 ~233dp；仍在合理范围，记为正常。 |

## 7. 修复优先级

**P0 — 滚动兜底 / 高度约束（首页）**
- 首页 `page` 增加可滚动兜底，或给 `featureSize/toolSize` 加 `min(宽度推导, 可用高度推导)`，保证 360×640dp 下聊天入口 ≥56dp、工具卡不被底边裁切。
- 这是唯一「内容不可达」的问题，优先修。

**P1 — 固定高度改弹性（首页工具卡、拾荧动作行）**
- 首页 `featureSize`/`toolSize` 不要只依赖 `width`；高度不足时整体缩放或允许滚动。
- 拾荧 `pickToolbarMain` 在宽屏不要靠 `flex-wrap` 把按钮甩到右侧：按钮固定在文案下方，或用 `alignSelf:'flex-start'` + 受限宽度。

**P1 — 宽屏断点 / max-width（≥600dp）**
- 给设置、小账本、专注、与你、剧场、聊天（含抽屉、输入条）加统一的内容列上限（建议 560–720dp 居中）；设置类可考虑两列。
- 聊天抽屉直接照往来抽屉的 `maxWidth:360` 处理。

**P2 — 文本与横向滚动的边缘处理**
- `AppHeader` 副标题允许 2 行，或按可用宽度在窄屏隐藏副标题（避免「白云小姐在排这一…」）。
- 记忆 tab/chip 行加右侧内边距 + 渐隐；聊天小屏占位文案缩短或允许 2 行但增加输入条最小高度。

## 8. 未拍到 / 限制

- **页面：0 个未拍到。** 三组都是 12/12，抽屉也拍到了；`results.json` 中 `miss=0`。
- 需要说明的例外：
  1. **首页 = 旧构建**。分支上的四区首页（`d7285f4`、`eabde00`）没有构建进 APK；本机缺少 trial release keystore，无法同签名覆盖安装，所以首页未能复拍。新首页需拿到签名后重跑 A/C 两组。
  2. **空数据态**。`-wipe-data` 后没有消息、账本、日程、小剧场；看不到长列表/多卡片时的底部裁切，也无法判断真实聊天气泡的行宽。这一项建议在有数据后补拍 B/C 的聊天与首页。
  3. **A 组聊天入口仅 6px**，脚本是通过这 6px 命中区进入的；截图有效，但这条路径本身已记为破版。
  4. 模拟器限制（`ro.debuggable=0`、无 root、无传感器、host GPU）不影响本次静态截图，但帧率与硬件相关页面不在结论内。
  5. 采集期间另一会话提交了四区首页；本报告与采集脚本未触碰 `HomeScreen.tsx`/`entries.ts`。`ratio-matrix.ps1` 在 HEAD 里已有一版草稿，本次按任务要求重写为带 `-Screens`、锚点导航、MISS 记录和 `finally` 复原的版本。

## 9. 恢复原分辨率的验证

采集脚本每组结束时都会执行 reset；三组日志的最后一段均为：

```text
-- restoring display
wm size now: Physical size: 720x1280
wm density now: Physical density: 320
```

全部采集结束后的手动复核（与脚本内 reset 相同的两端状态）：

```text
BEFORE:
Physical size: 720x1280
Physical density: 320

AFTER:
Physical size: 720x1280
Physical density: 320
```

- 无 `Override size` / `Override density` 残留。
- 系统动画已恢复为 `window_animation_scale=1`、`transition_animation_scale=1`、`animator_duration_scale=1`。
- App 仍在 `com.anonymous.junluo.trial/com.anonymous.junluo.MainActivity` 前台。

## 10. 产物清单

```text
app/tools/ratio-matrix.ps1
app/src/theme/RATIO_AUDIT.md
screenshots/after-unify/ratio/
  A-720x1280/   home settings memory expense schedule focus period co-reading theater shiying letter chat chat-drawer (+results.json)
  B-1080x2400/  同上
  C-1600x2560/  同上
```
