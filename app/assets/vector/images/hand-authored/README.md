# hand-authored —— 手写角色 SVG（CHR-1）

本目录与 `assets/vector/images/` 里的 vtracer 输出**分开存放**。这里的文件是手写几何，
不是位图矢量化产物，**不要**再跑 `app/tools/vectorize.py`，也不要和 vtracer 目录混放
（`CHARACTER_DECISIONS.md` 的硬边界）。

## 画布与坐标约定

- 全部 18 个文件的 `viewBox` 都是 `0 0 96 96`（正方形、左上原点、Y 向下）。
- 内容安全区 `6..90`；透明底，无背景矩形。
- 线稿调色板（`CHARACTER_DECISIONS.md` 指定）：

  | 用途 | 色值 |
  | --- | --- |
  | 珊瑚线稿（仓鼠本体、道具描边、腮红） | `#FFA18A` |
  | 蓝色线稿（云本体） | `#B2D9FF` |
  | 近白填充（身体 / 云 / 礼盒 / 手机屏幕） | `#F7F9FD`（仓鼠）· `#F6FAFE`（云 / 道具） |
  | 浅珊瑚（内耳、腮红） | `#FFD3C6` |
  | 云的眼睛 | `#8FC7FE` |

- 线宽：仓鼠轮廓 `5`、云轮廓 `4.6`、道具轮廓 `4`（96 画布单位）。仓鼠整体缩放时
  线宽**跟着缩放**（小尺寸版本读起来就是同一张画缩印），云和道具的线宽保持恒定。

## 图标三层

三个入口图标各拆成四张，四张同 `viewBox`、同坐标系，可以直接用 `react-native-svg`
按 `cloud → hamster → prop` 的顺序叠放：

| 图标 | 云层 | 仓鼠层 | 道具层 | 叠加预览 |
| --- | --- | --- | --- | --- |
| 共读 / 礼物 `icon-gift` | `gift-cloud.svg` | `gift-hamster.svg` | `gift-prop.svg`（礼盒） | `gift-composed.svg` |
| 身体 / 与你 `icon-with-you` | `with-you-cloud.svg` | `with-you-hamster.svg` | `with-you-prop.svg`（心） | `with-you-composed.svg` |
| 记账 / 小金库 `icon-wallet` | `wallet-cloud.svg` | `wallet-hamster.svg` | `wallet-prop.svg`（手机） | `wallet-composed.svg` |

叠放顺序固定为 **云在最底、仓鼠居中、道具最前**。三个 `*-composed.svg` 就是这三层
按该顺序内联的同内容文件（无外部引用），便于直接预览或临时替身。

各层在 96 画布上的包围盒（用于按钮定位，不是硬约束）：

| 文件 | 横向 | 纵向 | 备注 |
| --- | --- | --- | --- |
| `gift-cloud` | 34–86 | 13–38 | 右上，体积小 |
| `gift-hamster` | 42–86 | 47–86 | 落地线 y=86 |
| `gift-prop` | 8–48 | 48–89 | 礼盒底边贴 y=86 |
| `with-you-cloud` | 6–84 | 13–48 | 画面主体 |
| `with-you-hamster` | 26–70 | 49–86 | 落地线 y=86 |
| `with-you-prop` | 67–83 | 4–20 | 右上角飘着的心 |
| `wallet-cloud` | 52–92 | 58–76 | 右下角小云 |
| `wallet-hamster` | 10–58 | 44–86 | 落地线 y=86 |
| `wallet-prop` | 55–82 | 12–52 | 手机，外框倾斜 -14° |

> 三层的仓鼠是各自姿势的**完整**仓鼠（不是原图里被遮挡的残片），单独取出来也能用。

## 仓鼠姿态

六个姿态共用同一套造型（`me-portrait-default` 的胖仓鼠：圆耳、白身体、珊瑚线稿、
小方眼 + 小鼻子），只有表情与手臂变化。约定：横向中心 `x = 48`，落地线 `y = 86`，
头顶约 `y = 23`，便于按钮对齐。

| 文件 | `CharacterPose`（CHR-2 注册表） | 对应白云状态（建议） | 表情 |
| --- | --- | --- | --- |
| `hamster-idle.svg` | `idle`（也可作 `hover`） | `calm` / `idle` | 圆眼、浅笑、前爪收在身侧 |
| `hamster-happy.svg` | `selected` | `happy` | 弯弯笑眼、张嘴笑、耳朵微抬 |
| `hamster-thinking.svg` | `thinking` | `confused` | 头微歪、一只眼上扬 + 眉毛、波浪嘴、右上三个点 |
| `hamster-surprised.svg` | 无（额外姿态） | `surprised` | 大圆眼带高光、O 形嘴、耳朵竖起、两只前爪抬到身体两侧 |
| `hamster-delighted.svg` | `delighted` | `affectionate` | 笑眼、大笑、两只前爪抬到脸颊旁 |
| `hamster-pressed.svg` | `pressed` | 按下态 | 整体压扁 6%（横向 +6% / 纵向 -8%）、眯眼、抿嘴 |

> `CharacterPose` 里目前没有 `surprised` 槽位；`icon-*` 的按下反馈如果想用“惊讶脸”，
> 需要 CHR-2 在枚举里补一项，或者直接复用 `hamster-surprised` 作为 `pressed` 的素材。
> `hover` 可以继续复用 `idle`（桌面端才有 hover）。

> 未与 `assistantState.ts` 的 24 个 `AssistantMoodId` 一一映射；映射属于角色注册表
> （CHR-2）的工作，本目录只提供素材。

## 预览与校验

```
node app/tools/render-character-samples.cjs
```

默认读取本目录，输出 `screenshots/after-unify/assets/characters.png`（带文件名标签的
contact sheet），并顺带校验：`sharp` 可解析、`viewBox` 为正方形、无 `<image>`、
无外部引用（`href`）/ 远程 `url()` / `<script>` / `font-family`。

## 未做

- 没有注册到 `src/assets/vectorImages.ts`（`src/**` 不在 CHR-1 的所有权范围内）。
- 没有替换 `icon-gift.svg` / `icon-with-you.svg` / `icon-wallet.svg` 原文件；是否切换见交付报告。
- 没有在真机上验证 `react-native-svg` 与 librsvg 的渲染差异（`fill-rule`、抗锯齿）。
