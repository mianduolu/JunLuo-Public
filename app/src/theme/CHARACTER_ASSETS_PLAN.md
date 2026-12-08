# 角色素材规划（路线 C）：装饰/道具叠加 · 角色拆分 · 角色按钮 · 对话表情

> 状态：**只读调查 + 方案**。本文件是唯一新增内容；没有改任何 `.ts/.tsx`、SVG、`package.json`，没有提交 Git，没有使用真机。
> 证据标记：**【事实】** = 代码/素材可直接核对；**【建议】** = 设计判断，需落地验证；**【需所有者确认】** = 涉及角色设定、构图取舍或模型-facing 行为，按 `AGENTS.md` 必须先问。
> 快照：2026-12-08，`app/assets/vector/images/**` 共 72 个 SVG（与 `ASSET_ATLAS.md` 同一快照），另加 2 个并行开发中的手绘图标。

---

## 0. 结论速览

1. **【事实】全库只有 5 张图同时画了云和仓鼠，全部在入口图标里**：`icon-with-you`、`icon-wallet`、`icon-gift`、`icon-schedule`、`icon-timeline`。24 个白云状态、24 个黑云状态、8 个 `you-portrait-*` 都**只有云**；`me-portrait-default` **只有仓鼠**（珊瑚色线稿、白身体）。
2. **【事实】“蓝色=云、珊瑚色=仓鼠”不成立**：云角色自身的手/耳就是珊瑚色实心块（`you-portrait-neutral` 的左右两块 37×54 / 31×50 珊瑚 path；`baiyun-status/guilty` 抱枕的手也一样）。按颜色族直接拆会把云的手拆给仓鼠。
3. **【事实】5 张合体图里只有 2 张适合自动拆分**：`icon-timeline`、`icon-schedule` 的两个角色在空间上不重叠；`icon-gift`（1 云 + 1 仓鼠 + 礼盒，仓鼠下半身被礼盒盖住）、`icon-with-you`（仓鼠挡在云前面）、`icon-wallet`（仓鼠与云、手机互相遮挡）都不适合；强行拆会得到**缺白身体的碎片**（本次探针已复现，见 §3.5）。
4. **【建议】拆分的价值被高估**：独立的云（`baiyun-status/*` 24 态）和独立的仓鼠（`me-portrait-default`）**已经存在**。拆分合体图主要得到的是“道具/装饰零件”和“保留原图标构图”，不是角色本体。3 张难拆的图建议**重画成图层**（手绘图 1–2 KB，`ASSET_ATLAS.md:211`），比拆 vtracer 叠层更省事、更干净。
5. **【建议】CharacterButton 的素材来源应是“云 = 24 个状态 SVG + 仓鼠 = `me-portrait-default`”，不是拆出来的图标局部**；状态切换换整张 SVG，不做换色（`metro.config.js:5-9` 已把 SVG 变成组件，支持逐 path 动效）。
6. **【事实】对话表情不需要新增模型指令**：现有回复协议已经有 `[STICKER:mood]` 标记（`chatReplyDelivery.ts:20-36`），由宿主剥离并挂接表情包。把同一次解析出的 `moodId` 映射到本地表情/道具层即可，模型指令零改动。
7. **【需所有者确认】7 件事**：合体图是否真的拆、容器道具是否保留、首页四区是否换成角色按钮、`[STICKER:mood]` 是否复用到表情层、黑云是否也要按钮态、云的珊瑚色手/耳算不算独立角色的一部分、仓鼠是否补姿态（见 §8）。

---

## 1. 调查方法与可复现证据

### 1.1 已读的仓库材料

| 材料 | 用途 |
| --- | --- |
| `app/src/theme/ASSET_ATLAS.md` | 72 个 SVG 的分类、path 数、色族、躯干 IoU、装饰/道具位置 |
| `app/src/components/JunLuoPortraitSurface.tsx` | Android 原生 Surface 的 PNG 渲染路径与开发环境 URI 改写 |
| `app/src/theme/DESIGN_LANGUAGE.md` | `readableOn`、空态、选中态、1.0/1.3 字号截图要求 |
| `app/src/assets/vectorImages.ts` | SVG 组件的注册表（24 白 + 24 黑 + 10 图标 + 1 仓鼠） |
| `app/src/ai/assistantState.ts` | 24 个 `AssistantMoodId` 与标题/肖像的映射 |
| `app/src/chat/chatReplyDelivery.ts`、`chatReplyText.ts` | 回复里的结构化标记与剥离位置 |
| `screenshots/after-unify/assets/{portraits,faces,baiyun-status,entry-icons}.png` | 逐张目视确认合体关系 |

### 1.2 本次额外做的只读试验（临时脚本，未进仓库）

- 把 72 个 SVG 逐个渲染成 700×700 PNG，人工看图标/肖像/24 态云。
- 对 5 张合体图做了一次“按颜色族 + 白区连通”的拆分层试验，输出 `cloud/hamster` 两张预览图，用来验证失败模式。
- 用 path 解析器（M/L/H/V/C/S/Q/T/A，绝对+相对）打印每个 path 的 `fill`、`d` 长度、控制点 bbox、面积占比，用来确认“哪条 path 是仓鼠白身体”。

> 这些脚本只写在 `%TEMP%`，仓库里没有新增可执行文件。**§3.3 的脚本设计是方案，不是已实现代码。**

---

## 2. 哪些素材里同时有“云朵 + 仓鼠”

### 2.1 全库结论（【事实】）

| 分类 | 数量 | 有云 | 有仓鼠 | 合体 |
| --- | ---: | ---: | ---: | ---: |
| `baiyun-status/*` | 24 | 24 | 0 | 0 |
| `black-cloud-status/*` | 24 | 24（黑云） | 0 | 0 |
| `images/you-portrait-*` | 8 | 8 | 0 | 0 |
| `images/me-portrait-default` | 1 | 0 | 1 | 0 |
| `images/entry-icons`（vtracer 10 个） | 10 | 7 | 5 | **5** |
| `images/icon-now-cloud` / `icon-profile-gear`（手绘） | 2 | 1（now-cloud） | 0 | 0 |
| `voice-call/*` | 3 | 0 | 0 | 0 |

依据：`ASSET_ATLAS.md:59-65` 的分类计数；`vectorImages.ts:72-84` 的图标注册表；`portraits.png`（`me-portrait-default` 是珊瑚色仓鼠，另外 8 张是云）；`baiyun-status.png`（24 张全是云）。

### 2.2 逐文件清单

> “云/仓鼠/容器”指该文件里**画了什么**；“建议拆分方式”指把角色变成独立透明素材的路径。
> 坐标是目视位置，viewBox 以文件根节点为准。

| 文件（`app/assets/vector/images/`） | 合体？ | 云的位置 | 仓鼠的位置/数量 | 第三类内容（容器/道具） | 角色是否互相遮挡 | 自动拆分 | 建议 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `icon-with-you.svg` | **是** | 画面主体（左上到右下，蓝色云团） | 正前方下方 1 只（珊瑚线稿，抱云） | 无（两侧珊瑚手是云的） | **是**（仓鼠压在云身上） | **否** | 重画 2 层；或保留原图不拆 |
| `icon-wallet.svg` | **是** | 右下 1 朵 | 左侧 1 只大头（珊瑚线稿） | 右上手机（蓝白条纹） | **是**（仓鼠/云/手机三重交叠） | **否** | 重画 3 层（云/仓鼠/手机） |
| `icon-gift.svg` | **是** | 右下 1 朵 | 左上 1 只（趴在礼盒盖上，下半身被挡住） | 礼盒、蝴蝶结、2 颗心；左下/右下的珊瑚块是云的手 | 否（云/仓鼠不重叠；仓鼠被礼盒挡住） | **否**（仓鼠身体不完整） | 重画；或只取“云 + 心”做按钮，仓鼠另用 `me-portrait-default` |
| `icon-schedule.svg` | **是** | 左下 1 朵 | 右上 1 只 | 日历框、两根图钉 | 否（仓鼠在右上，云在左下） | **中**（需 3 分类） | 可拆：云 / 仓鼠 / 日历框三层 |
| `icon-timeline.svg` | **是** | 左上 1 朵 | 左下 1 只 | 时间轴纸框、右上圆点 | 否（上下分离） | **高** | 可拆：云 / 仓鼠 / 纸框三层；这是唯一“干净”样本 |
| `icon-focus.svg` | 否 | 底部 1 朵 | 0 | 圆角方框、2 朵小花 | — | — | 直接当“云 + 花”候选，花可抽成装饰 |
| `icon-memory.svg` | 否 | 主体 1 朵（在看书） | 0 | 书 | — | — | 云 + 书；书属道具层 |
| `icon-correspondence.svg` | 否 | 0 | 0 | 卷轴 + 羽毛笔 | — | — | 与角色无关 |
| `icon-chat-bubble.svg` | 否 | 0 | 0 | 对话气泡 | — | — | 与角色无关 |
| `you-portrait-*.svg`（8） | 否 | 8 | 0 | 无 | — | — | 云；珊瑚色左右块是云的耳/手，不是仓鼠 |
| `me-portrait-default.svg` | 否 | 0 | 1 | 无 | — | — | 仓鼠本体；已有独立素材 |
| `baiyun-status/*.svg`（24） | 否 | 24 | 0 | `guilty` 抱枕、`hurt` 毯子、`asleep` Zzz、`angry` 怒气线 | — | — | 云；道具与姿势强耦合 |

### 2.3 为什么 `you-portrait` / `baiyun-status` 不是合体图

**【事实】** `you-portrait-neutral.svg` 只有 20 条 path，颜色分布是：蓝色/近白 17 条，珊瑚 3 条；两条最大的珊瑚 path 的 bbox 是两个**对称的侧块**：

```
#FEA48E bbox=-0,57,36,110   (37×54, 面积 5.7%)
#FEA590 bbox=157,63,188,112 (31×50, 面积 4.5%)
```

脸的蓝色小 path（眼睛/嘴）都在中部，没有仓鼠的耳朵、眼睛、身体。对照 `me-portrait-default`：整只仓鼠是**珊瑚色线稿 + 白身体**，`F7F9FD` 白底 path 是身体，珊瑚 `FEA58F` 等是轮廓和五官。如果一个文件里真有仓鼠，必然能找到“白区被珊瑚轮廓包围、且内部有珊瑚五官”的结构；`you-portrait` 没有。

**【事实】** `baiyun-status/guilty` 的两只“手”也是珊瑚实心块（抱着抱枕），`asleep` 的左右手同理。`ASSET_ATLAS.md:216-218` 已写明：云状态里的暖色件绝大多数是腮红、内耳、口腔；真正的独立装饰只有 Zzz、怒气线、闪光点这类 1–3 条。

**【风险】** 所以拆分脚本**不能**用“珊瑚色 → 仓鼠”的规则；否则会把云的耳/手/腮红/抱枕全部搬给仓鼠。判定必须结合**轮廓颜色 + 白身体区域 + 图层的叠放顺序**。

---

## 3. 拆分方案

### 3.1 四条硬约束（【事实】）

1. **vtracer 是 stacked 分层**：后画的 path 盖住前面的；一个“眼睛”通常由 4–8 条 path 叠成，一个部件 ≠ 一条 path（`ASSET_ATLAS.md:197`、`:281`）。
2. **绝对坐标 + viewBox 不统一**：全库 36 种 viewBox，云状态 30 种（157–191，`ASSET_ATLAS.md:280`）。拆出来的两张图必须共用同一个画布坐标系，否则叠加会错位。
3. **颜色量化噪声**：全库 1,008 个不同 fill，同一颜色有 2–4 个近似值（`ASSET_ATLAS.md:282`）。用精确颜色匹配会漏掉抗锯齿边缘。
4. **角色会互相遮挡**：`icon-with-you` / `icon-wallet` / `icon-gift` 的仓鼠被云、手机、礼盒挡住；被挡住的部分在原图里**根本不存在像素**，任何拆分都只能得到“缺口”，要补必须重画。

### 3.2 推荐流水线（【建议】）

**不要“按颜色一律切两半”。** 用“角色标注 + 遮罩投票 + 原 path 复用”的三段式：

```
输入 SVG
  │
  ├─ 0. 角色清单（人工，一次性）
  │     roles.json: { "cloud": [...], "hamster": [...], "container": [...] }
  │     或 "auto" 让脚本给建议，人工在 preview 上改
  │
  ├─ 1. 渲染原图 4×（≥1024），得到像素标签图
  │     blue / coral / white / other 四类
  │
  ├─ 2. 生成角色遮罩
  │     a) 蓝色轮廓像素是云种子；珊瑚种子只取“与白区相邻的轮廓像素”，
  │        实心珊瑚块（云的手/耳/腮红/抱枕）不作为种子
  │     b) 白像素用“最近的轮廓颜色”逐像素归属（BFS，不做整块投票）
  │     c) 人工种子可覆盖：点几下“这块是仓鼠”
  │     d) 容器按声明矩形 / 画布占比 >85% 归 container
  │
  ├─ 3. path → 角色 投票
  │     每条 path 单独渲染成 alpha 蒙版，
  │     与 cloud/hamster/container 三个遮罩求重叠像素，
  │     取最大者；最佳 < 60% 记 ambiguous，进人工清单
  │
  ├─ 4. 输出
  │     cloud.svg / hamster.svg / props.svg
  │     保留原始 d、原始顺序、原始 fill；
  │     外面套 <g transform="..."> 归一到 512 画板
  │
  └─ 5. 报告 + 自检
        split-report.json：每条 path 的归属、重叠率、ambiguous
        并集 alpha 与原图 alpha 的 IoU（目标 ≥ 0.995）
```

**为什么用“path 投票”而不是“mask 重新 vtracer”**：原图是矢量，重新矢量化会再损失一次曲线和颜色；投票能 100% 保留原始 `d`，接缝处不会出现双重描边。只有当某条 path 横跨两个角色（例如一条贯穿两者的白底）时才需要按遮罩裁切或人工补画。

**为什么白区必须逐像素归属**：本次探针证明“白区整体投票”会被跨角色的连通白区稀释。`icon-with-you` 画布上最大的白色区域是 279,268 px，边界票数是蓝 9,867 / 珊瑚 8,910 —— 几乎五五开，整块分给云，仓鼠的白身体就没了。

### 3.3 脚本设计（可直接落地）

建议新增：`app/tools/split-character-art.cjs`（Node，复用 `asset-atlas.cjs` 的 path 解析器，sharp 只用于光栅化）。

```
用法：
  node app/tools/split-character-art.cjs \
    --src assets/vector/images/icon-timeline.svg \
    --roles tools/roles/icon-timeline.roles.json \
    --out assets/vector/characters/icon-timeline/ \
    --size 1024

输入：
  --src     源 SVG（必须含 viewBox）
  --roles   { "cloud": [pathIndex...], "hamster": [...], "container": [...] }
            缺省 auto：脚本生成建议 + ambiguous 清单，人工再改
  --out     输出目录（cloud.svg / hamster.svg / props.svg / report.json / preview.png）
  --size    光栅化边长（默认 1024）

输出：
  cloud.svg     云角色（透明背景，统一画板）
  hamster.svg   仓鼠角色（透明背景，统一画板）
  props.svg     容器/道具/装饰（可选）
  report.json   { viewBox, paths: [{index, fill, dLen, role, confidence}],
                  unionIou, ambiguous: [index...] }
  preview.png   原图 / 云 / 仓鼠 / 道具 四宫格，供人工复核
```

关键实现点：

1. **path 解析**：直接复用 `asset-atlas.cjs` 里的 `parsePath`/`bbox`（它支持 M/L/H/V/C/S/Q/T/A，含相对命令）。不要用“取 d 里所有数字的 min/max”，H/V 和相对坐标会算错。
2. **颜色分类**：先对文件内 unique fill 做贪心聚类（RGB 距离 ≤ 16，同 `ASSET_ATLAS.md:30`），再映射到 `blue / coral / white / other`。不要写死 `#8EC7FF`。
3. **白区归属**：多源 BFS，从蓝色轮廓和“贴白区的珊瑚轮廓”同时向外扩，白像素归最近种子；距离相同时归蓝（云是主体）。**不要**按连通块投票。
4. **容器识别**：显式 roles 优先；auto 模式下，bbox 面积 > 画布 85% 或 bbox 覆盖四边 ≥ 3 边的 path 归 `container`（背景白底、时间轴纸框、日历框、礼盒都属于这一类）。
5. **path 投票**：每条 path 单独渲染时，用**原始 viewBox**，不要 fit 到内容 bbox，否则位置信息丢失。
6. **输出坐标**：不重写 `d`。在原文件外面包一层：
   ```xml
   <g transform="translate(tx ty) scale(s)"> ...原始 path... </g>
   ```
   这样 24 个状态可以共用同一个 512 画板（见 §3.6）。
7. **自检**：
   - `unionIou = IoU(alpha(cloud)+alpha(hamster)+alpha(props), alpha(src))`，目标 ≥ 0.995（1,024² 下抗锯齿误差约 0.2–0.5%）。
   - 每条 path 必须有归属；`ambiguous` 不能进产物，必须人工解决。
   - 渲染 3 个缩放级别（64 / 256 / 1024）目视检查接缝是否露底、是否出现双线。

### 3.4 每张合体图的具体拆法（【建议】）

| 文件 | 拆法 | 预计工作量 | 产物 |
| --- | --- | --- | --- |
| `icon-timeline` | 云（左上）+ 仓鼠（左下）空间分离；纸框/圆点归 `container`。仓鼠白身体用 BFS 归属，不要整块投票。 | 0.5 天（脚本首次 + 人工复核） | `cloud.svg` + `hamster.svg` + `frame.svg` |
| `icon-schedule` | 云（左下）+ 仓鼠（右上）分离；日历框/图钉归 `container`。仓鼠在日历格内，白区与格子白区可能连通，必须用 BFS。 | 0.5 天 | 同上 |
| `icon-gift` | 1 云 + 1 仓鼠 + 礼盒。仓鼠趴在礼盒盖上，下半身被盖子/蝴蝶结挡住（原图没有画）；自动拆只能得到头。 | 自动不可行；重画 ~1 天 | 建议重画成 3 层 |
| `icon-with-you` | 仓鼠在云正前方，轮廓完整但云的身体被切掉一块；拆出的云会缺一块，需要补画。 | 自动不可行；重画 ~0.5 天 | 建议重画 2 层 |
| `icon-wallet` | 仓鼠、云、手机三重交叠；探针结果显示仓鼠只剩五官碎片、云只剩上半身。 | 自动不可行；重画 ~1 天 | 建议重画 3 层 |

**结论（【事实】+【建议】）**：能“干净拆”的是 **2/5**（timeline、schedule），且都需要人工 roles；**3/5 不能干净拆**。如果目标是“更多角色按钮”，**不要拆这 3 张**，直接用已有的独立云/仓鼠素材 + 重画少量道具，成本更低。

### 3.5 风险与失败模式（本次探针实测）

| 现象 | 证据 | 后果 | 对策 |
| --- | --- | --- | --- |
| 白身体被整块分给云 | `icon-with-you` 60 条 path，最大的白区 279,268 px，边界票数蓝 9,867 / 珊瑚 8,910 | 仓鼠只剩珊瑚线稿，云预览里多出仓鼠的白色身体 | 白区逐像素 BFS；roles 人工种子 |
| 容器被误分给云 | `icon-timeline` 的纸框、`icon-schedule` 的日历框都是蓝色轮廓 | 云按钮带一张日历/纸框，无法单独使用 | 三分类：`container` 独立输出或丢弃 |
| 遮挡处无像素 | `icon-gift` 左上仓鼠的下半身被礼盒盖/蝴蝶结挡住；`icon-wallet` 仓鼠被手机挡住 | 拆出的角色缺块，补画不可避免 | 这 3 张改重画 |
| 云的珊瑚手被误判 | `you-portrait-neutral` 左右珊瑚块 37×54 / 31×50；`guilty` 抱枕手同理 | 云的手被搬到仓鼠层 | 只把“包围白区的珊瑚轮廓”当仓鼠种子；实心珊瑚块跟随其相邻的蓝轮廓 |
| 近似色接缝 | 全库 1,008 个 fill，蓝有 `#8EC7FF/#91C8FE/#9CCEFF...`（`ASSET_ATLAS.md:282`） | 拆完两层颜色略深浅，叠在一起露边 | 分类用聚类，不写死色值；必要时统一到 8 色 palette |
| 抗锯齿半透明边 | 1,024² 渲染后边缘有 1–2 px 过渡 | IoU 自检会掉 0.2–0.5% | 阈值用 alpha ≥ 128；并集 IoU 目标 0.995 而不是 1.0 |

### 3.6 拆分后 viewBox 如何统一

**【事实】** 每个 SVG 都是“内容裁到 bbox 后补成正方形”（`vectorize.py:76-81`），所以 viewBox 边长随内容变化，直接按 viewBox 缩放会把不同状态的云画成不同大小（`ASSET_ATLAS.md:280`）。

**【建议】统一到 512×512 画板，按“躯干”归一，不按整张内容归一：**

1. **取躯干**：每个文件面积最大的 path（`ASSET_ATLAS.md:34`），它的 bbox 才是身体，道具/耳朵不参与。
2. **缩放**：`s = 384 / torsoBbox.width`（云的目标躯干宽 384）。
3. **对齐**：把躯干 bbox 的**底部中心**对到 `(256, 432)`；横向中心对到 `256`。
4. **锚点表**（512 画板，【建议】初值）：
   ```ts
   const CLOUD_ANCHORS = {
     body:   { x: 256, y: 300 },
     face:   { x: 256, y: 246 },
     earL:   { x: 120, y: 196 },
     earR:   { x: 392, y: 196 },
     handL:  { x: 88,  y: 330 },
     handR:  { x: 424, y: 330 },
     ground: { x: 256, y: 448 },
   };
   const HAMSTER_ANCHORS = {
     body: { x: 256, y: 372 },
     earL: { x: 206, y: 306 },
     earR: { x: 306, y: 306 },
   };
   ```
5. **仓鼠叠在云前**：仓鼠目标躯干宽 150，底边对到 `(256, 430)`，与云的 `ground` 对齐；这样“云底板 + 仓鼠前景”不需要每个按钮单独调偏移。
6. **验收**：24 个云状态做 flipbook（同一画板逐帧叠），量 `face` 锚点漂移；**≤ 10 px（512 的 2%）** 可接受。`guilty/hurt/shy` 因为大道具/大腮红，必须用 `face` 锚点而不是 bbox，否则身体会跳。
7. **PNG 回退**：`JunLuoPortraitSurface` 只认 PNG（`JunLuoPortraitSurface.tsx:24-26`、`:43-47`），如果按钮也要走原生 Surface，就按同一套 transform 导出 512 PNG；否则按钮统一用 `react-native-svg`，不要混用。

---

## 4. 角色注册表（S2）

### 4.1 现状（【事实】）

- SVG 组件已经按角色注册：`vectorHomeIcons`（10 个图标 + 1 个仓鼠）、`baiyunMoods`（24）、`blackCloudMoods`（24），`getVectorAssistantPortrait` 按 mood + 云形态取图（`vectorImages.ts:72-145`）。
- 24 个 mood 的标题、肖像、是否参与生成，集中在一张 catalog（`assistantState.ts:40-91`）。
- 首页 hero 已经优先用 SVG、PNG 只做 fallback（`HomeScreen.tsx:285-305`）。

### 4.2 建议的注册表结构

```ts
// app/src/theme/characterAssets.ts（建议新增）
import type { VectorImage } from '../assets/vectorImages';
import type { AssistantMoodId } from '../ai/assistantState';

export type CharacterId = 'baiyun' | 'hamster' | 'baiyun-black';
export type CharacterPose =
  | 'idle' | 'hover' | 'pressed' | 'selected' | 'thinking' | 'delighted';
export type CharacterPropId =
  | 'star' | 'heart' | 'flower' | 'bubble' | 'note'
  | 'zzz' | 'tear' | 'pillow' | 'blanket';

type PoseSet = Partial<Record<CharacterPose, VectorImage>> & { idle: VectorImage };

export type CharacterAnchor =
  | 'body' | 'face' | 'earL' | 'earR' | 'handL' | 'handR' | 'ground'
  | 'aboveHead' | 'faceL' | 'faceR';

export type CharacterAssetSet = {
  poses: PoseSet;
  moods: Partial<Record<AssistantMoodId, VectorImage>>;
  props: Partial<Record<CharacterPropId, VectorImage>>;
  anchors: Record<CharacterAnchor, { x: number; y: number }>;
};
```

### 4.3 状态 → 素材映射（【建议】初版，全部用现有文件）

| 视觉状态 | 白云（`baiyun-status`） | 黑云 | 仓鼠 |
| --- | --- | --- | --- |
| `idle` | `calm` | `calm` | `me-portrait-default` |
| `hover` | `expectant`（仅 web/桌面） | `expectant` | 同上 |
| `pressed` | `surprised`（按下 80ms） | `surprised` | 同上 + Squash |
| `selected` | `happy` | `happy` | 同上 |
| `thinking` | `confused` | `confused` | 同上 + 点点点 |
| `delighted` | `affectionate` | `affectionate` | 同上 + Sparkle |

> 仓鼠只有 1 个状态素材（`me-portrait-default`），所以 S2 里仓鼠的所有状态先复用同一张图，只靠 `Squash`/`Breathing`/`SparkleField` 区分。**这是已知缺口**，不在 S1 拆分范围内；要补仓鼠状态需要新画（【需所有者确认】优先级）。

**道具层**：

| 道具 | 来源 | 可用性 |
| --- | --- | --- |
| `star` / `heart` | `SparkleField.tsx:12-15` 的 `STAR_PATH` / `HEART_PATH` | 现成，可动 |
| `flower` | `icon-focus` 左右两朵珊瑚小花（`ASSET_ATLAS.md:217`） | 需要抽成独立 path |
| `bubble` | 新画 1–2 条 path | 需新画 |
| `zzz` | `baiyun-status/asleep` 的 Zzz | 与 `asleep` 姿势绑定，只能同姿态用 |
| `tear` | `hurt` 的蓝白泪滴（`ASSET_ATLAS.md:262` 的“泪滴”组合示例） | 同上 |
| `pillow` | `guilty` 的抱枕 | **只能配 `guilty` 躯干**（`ASSET_ATLAS.md:218`） |
| `blanket` | `hurt` 的毯子 | 同上 |

**【建议】** 把 `star/heart` 做成代码内 path（零素材成本），`flower/bubble` 做成小 SVG；`zzz/tear` 只作为“姿态自带道具”，不进通用道具层。

---

## 5. CharacterButton 原语（S3）

### 5.1 放哪

【建议】`app/src/ui/CharacterButton.tsx`，从 `src/ui/index.ts` 导出；它依赖 `motion/*`，但不依赖任何屏幕。理由：`ui/` 是现有原语层（`ui/index.ts:1-8`），`EmptyState` 已经在这里引用 `Breathing`/`SparkleField`（`EmptyState.tsx:5-6`），先例一致。

### 5.2 API

```tsx
export type CharacterButtonProps = {
  /** 底板角色。默认 'baiyun'（白云当按钮底板）。 */
  character?: CharacterId;
  /** 按钮主标签，必填。字数建议 ≤ 4（1.3 字号不截断）。 */
  label: string;
  /** 第二行说明；极矮屏可隐藏，和首页四区的做法一致。 */
  hint?: string;
  /** 前景道具；null/undefined 表示只有角色。 */
  prop?: CharacterPropId | null;
  /** 受控状态；不传则内部管理。 */
  pose?: CharacterPose;
  /** 选中态；等价于 pose='selected'，但保留语义给读屏。 */
  selected?: boolean;
  /** 点击时是否播“按下→开心→回位”的素材切换。默认 true。 */
  celebrateOnPress?: boolean;
  /** 尺寸（角色画板边长，dp）。默认 104；点击目标含 label 自动 ≥ 48。 */
  size?: number;
  /** 自身是否播呼吸；父级已有共享时钟时设 false，避免双循环。默认 true。 */
  animate?: boolean;
  /** 浅色/夜空两种文字与底板。默认 'light'。 */
  tone?: Tone;
  /** 不传则渲染为不可点的插画（空态/装饰用），不产生 Pressable。 */
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityHint?: string;
};
```

行为约定：

1. **换图不换色**：`pose` 直接映射到 `poses[pose] ?? poses.idle`，不修改 SVG 的 `fill`。这符合“点击时素材切换”的原话，也避免 `readableOn` 对插画颜色失效。
2. **底板是云**：`character='baiyun'` 时整张云 SVG 就是按钮底板；`prop` 用绝对定位叠在 `anchors` 上（`aboveHead` / `faceL` / `faceR` / `ground`，见 §3.6 的锚点表）。
3. **点击序列**：`pressed`（80ms）→ `delighted`（420ms）→ 回到传入的 `pose`。序列用 `setTimeout` + `useState`，不注册循环；reduced motion 下直接跳到 `delighted` 的静态帧。
4. **动效复用**：
   - 静止呼吸：`Breathing`（`Breathing.tsx:22-39`）。
   - 按下挤压：`Squash`（`Squash.tsx:23-63`，`springSpec.snap` 320ms）。
   - 开心星光：`SparkleField count={6} peakOpacity={0.45}`（默认 8 个、峰值 1 太吵，`SparkleField.tsx:60` 明确建议卡片 ≤ 0.5）。
   - 悬浮/漂移：如果页面已有共享时钟，用 `IdleMotif` + 该时钟，**不要**每个按钮再起 `useIdleClock`（`IdleMotif.tsx:8-11`）。
5. **文字颜色**：label 如果压在云底板上，用 `readableOn(cloudFill)`（`contrast.ts:94-112`、`DESIGN_LANGUAGE.md:81-83`）；如果 label 在页面底色上，沿用页面 token。
6. **无障碍**：`accessibilityRole="button"`、`accessibilityState={{ selected, disabled }}`、`accessibilityLabel={label}`；装饰层 `accessible={false}`。不可点时不要伪装成按钮。

### 5.3 三个使用示例

**示例 1 · 首页四区入口**（替换现在的 `Icon`，`HomeScreen.tsx:705-753`）

```tsx
const ZONE_PROP: Record<HomeZoneKey, CharacterPropId | null> = {
  baiyun: 'bubble',
  life: 'flower',
  now: 'star',
  profile: 'heart',
};

<IdleMotif key={zone.key} clock={idleClock} index={index} period={idle.floatPeriod}>
  <CharacterButton
    animate={false}                    // 外层 IdleMotif 已有共享时钟
    character={assistantStatus.cloudForm === 'black' ? 'baiyun-black' : 'baiyun'}
    pose="idle"
    prop={ZONE_PROP[zone.key]}
    label={zone.label}
    hint={compactHeight ? undefined : zone.hint}
    size={zoneIconSize + 20}
    selected={zone.key === 'baiyun'}
    onPress={zoneActions[zone.key]}
  />
</IdleMotif>
```

> 注意：四区是导航入口，label/hint 不能改字（`entries.ts:57-63`）。只换视觉，不改语义。

**示例 2 · 空态插画 + 一个动作**（`EmptyState` 的 `illustration`，`EmptyState.tsx:46-57`）

```tsx
<EmptyState
  illustration={
    <CharacterButton
      animate={false}                  // EmptyState 自己已套 Breathing + SparkleField
      character="baiyun"
      pose="thinking"
      prop="star"
      label="先放一颗星"
      size={148}
      onPress={onCreateFirstNote}
    />
  }
  title="这里还空着"
  body="写下的第一句话会留在这里。"
  actionLabel="写一句"
  onAction={onCreateFirstNote}
/>
```

> 空态已经有 `Breathing` + `SparkleField` 的动效（`EmptyState.tsx:50-56`），CharacterButton 自身不要再套一层呼吸，避免双循环。

**示例 3 · 聊天抽屉快捷入口**（`ChatDrawer` 底部按钮，`ChatDrawer.tsx:116-134`）

```tsx
<View style={styles.drawerCharacterRow}>
  <CharacterButton
    character="baiyun"
    prop="heart"
    pose="delighted"
    label="爱心语料"
    size={64}
    onPress={() => closeAndNavigate('favorites')}
  />
  <CharacterButton
    character="hamster"
    label="记忆本"
    size={64}
    onPress={() => closeAndNavigate('memory')}
  />
</View>
```

> 抽屉宽度有限（`layout.chatDrawerMaxWidth`，`ChatDrawer.tsx:97-99`），64dp 是上限；1.3 字号下必须截图确认不换行。

### 5.4 设计守则核对（【事实】+【建议】）

- 选中态：珊瑚填充或 2px 描边（`DESIGN_LANGUAGE.md:372-381`）。**【建议】** CharacterButton 的“选中”是**换素材**，不是把整只云染成珊瑚；如果要额外描边，用 `actionPrimary` 2px，不动 SVG 内部颜色。
- 每页最多一个珊瑚主按钮（`DESIGN_LANGUAGE.md:17`）。角色按钮属于入口/次动作，不得做成页面唯一主动作。
- 空态必须有说明（`DESIGN_LANGUAGE.md:227-231`）；CharacterButton 只是插画，标题/说明仍由 `EmptyState` 提供。
- 新增/修改文字要在 1.0 与 1.3 字号各拍一张（`DESIGN_LANGUAGE.md:388-392`）。

---

## 6. 对话表情 / 道具组合（S4）

### 6.1 不碰模型指令的边界（【事实】+【需所有者确认】）

`AGENTS.md:5-6`：模型-facing 主体仍是“我/你”；改模型指令或角色兜底台词必须先给所有者看。

【事实】现有回复协议里**已经**有结构化标记，不需要新增：

| 标记 | 位置 | 处理 |
| --- | --- | --- |
| `[STICKER:moodId]` | `chatReplyDelivery.ts:20` 定义，`:26-36` 解析并从正文剥离 | 宿主持有 `moodId`；`stickerLibrary` 非空时挂一个表情包（`:98-107`） |
| `[[COUNTER_REQUEST:...]]` / `[[NOTEBOOK_ENTRY:...]]` | `chatReplyText.ts:166-169` 剥离 | 宿主字段，不进正文 |

【建议】S4 **只消费 `[STICKER:moodId]` 解析出来的 `moodId`**，在宿主侧映射成表情/道具层；**不新增标记、不改提示词、不改兜底台词**。如果某条回复没有标记，就**不显示**表情层（默认静默），而不是猜。

> 【需所有者确认】“同一次 `[STICKER:mood]` 既挂表情包又挂角色表情层”是否可接受。它不改变模型行为，但改变了这个既有标记的显示语义。

### 6.2 消息类型扩展（【建议】）

```ts
// app/src/ai/subjectiveMessages.ts
export type MessageEmoteId =
  | 'sparkle' | 'heart' | 'flower' | 'bubble' | 'zzz' | 'tear' | 'note';

export type MessageEmote = {
  id: MessageEmoteId;
  /** 可选道具层；与 id 组合成“表情 + 道具”。 */
  prop?: CharacterPropId;
  /** 来源必须可审计；当前只允许既有标记或本地规则。 */
  source: 'sticker-marker' | 'local-mood';
};

// SubjectiveMessage 里新增：
emote?: MessageEmote;
```

> 分层注意：`SubjectiveMessage` 在 `ai/` 层，不建议反向 import `theme/characterAssets`。把 `CharacterPropId` 的联合类型放到一个中立文件（例如 `src/ai/messageEmote.ts`，只含类型与本地映射），`theme` 和 `chat` 都从那里引用。

配套改动点（【事实】现有代码的位置）：

| 文件 | 现有行为 | 需要改什么 |
| --- | --- | --- |
| `subjectiveMessages.ts:199-243` | 消息字段白名单 + `sticker` | 加 `emote?` |
| `subjectiveMessages.ts:868` | `createSubjectiveMessage` 的 metadata Pick | 加 `'emote'` |
| `chatStorage.ts:556-565` / `:831` | `isMessageSticker` 校验 + 存储校验 | 加 `isMessageEmote` 与 `(message.emote == null \|\| isMessageEmote(...))` |
| `chatStorage.ts:1188-1190` | `bodyKey` 变更判定（role/content/images/voice/sticker/...） | 把 `emote` 纳入 bodyKey，避免“只有表情变化”时不重写 |
| `chatReplyDelivery.ts:98-107` | 只在有表情包时挂 `sticker` | 同处把 `stickerCommand.moodId` 映射成 `emote`，无论表情包是否存在 |

> `emote` 是**宿主字段**，绝不进 `buildApiMessageContent`（`subjectiveMessages.ts:801-819`），否则会变成模型上下文的一部分。

### 6.3 本地映射表（【建议】，不改模型）

**先区分两套 mood id（这是两套不同的枚举，不能混用）：**

| 来源 | 类型 | 取值 | 证据 |
| --- | --- | --- | --- |
| 回复标记 `[STICKER:x]` | `ExpressionMoodId` | `happy / angry / speechless / confused / surprised / sad / like / tired / sleepy`（9 个） | `expressionLibrary.ts:38-48`；`chatReplyDelivery.ts:22-24` 用 `baiyunExpressionLibrary` 的 id 校验 |
| `assistantStatus.moodId` | `AssistantMoodId` | 24 个（`calm / affectionate / ... / tired`） | `assistantState.ts:40-91` |

**S4 第一版只消费 9 态的 `[STICKER:mood]`**（因为它是既有的、模型已经在输出的字段）：

| `ExpressionMoodId` | `emote` | `prop` |
| --- | --- | --- |
| `happy` | `sparkle` | `heart` |
| `like` | `flower` | — |
| `angry` | `bubble`（怒气泡） | — |
| `speechless` | 不显示（或省略号气泡） | — |
| `confused` / `surprised` | `bubble` | — |
| `sad` | `tear` | — |
| `tired` / `sleepy` | `zzz` | — |

**24 态（`AssistantMoodId`）的表只服务 CharacterButton 的 `pose`，不服务消息表情**；如果所有者以后允许用 `assistantStatus.moodId` 驱动消息表情（D5 的扩展），再补：

| `AssistantMoodId` | `emote` | `prop` |
| --- | --- | --- |
| `affectionate` / `happy` / `proud` | `sparkle` | `heart` |
| `shy` | `flower` | — |
| `frustrated` | `bubble` | — |
| `hurt` / `lonely` / `pained` | `tear` | `blanket`（仅 `hurt` 躯干） |
| `asleep` | `zzz` | — |
| 其余 | 不显示 | — |

**不要**让这两张表读取模型文本、做关键词匹配；它们只接受枚举 id。复用 `chatPokeExpressions.ts:9-105` 的“mood → 本地表现”先例（它已经是纯本地表）。

### 6.4 渲染方案（【建议】）

插入点：`ChatMessageBubble.tsx:185-207` 的头像列。不要在正文 `<Text>` 里插表情（`ChatMessageBubble.tsx:238-295`），否则会影响复制、搜索、读屏。

```
<View style={styles.avatarActionColumn}>
  {assistantAvatar}
  {message.emote ? (
    <MessageEmoteLayer
      emote={message.emote}
      /** 只有最新一条播动效；旧消息静态，和头像呼吸同一策略（:173-176） */
      animate={avatarIdle}
    />
  ) : null}
</View>
```

`MessageEmoteLayer` 的动效：

- 表情本体：`FadeIn`/`FadeOut`（100–120ms），与 `PokeAvatar` 的气泡一致（`ChatPokeAvatar.tsx:74-80`）。
- 道具浮动：`SoftFloat`（`SoftFloat.tsx`，`idle.avatarWaitFloat = 2.5`，`motion.ts:109`）。注意 `SoftFloat` 自己会起一个 `useIdleClock`（`SoftFloat.tsx:32`），**同屏最多 1 个实例**（只给最新一条）；所在场景已有共享时钟时改用 `IdleMotif`，不要叠两个驱动。
- 星光：`SparkleField count={5} peakOpacity={0.4}`，只给最新一条。
- 组合“表情 + 道具”：道具用绝对定位放在气泡右上或头像下方，不遮挡文字；小屏 360×640 要验证不越界。
- reduced motion：静态帧 + 0.6 透明度，参考 `SparkleField.tsx:36-40`。
- 装饰层 `accessible={false}`；消息本身的可访问文本不变。

### 6.5 需要真机验证的场景

1. **24 个 mood × 白/黑云**：按钮与头像在同一屏切换，确认没有尺寸跳动（`ASSET_ATLAS.md:280` 的 viewBox 差异）。
2. **长列表**：50 条以上消息，只有最新一条有动效；滚动帧率不低于现状（表情层最多 1 个循环，旧消息静态）。
3. **reduced motion**：系统开启“减少动画”后，表情/星光为静态，按压仍有 320ms 反馈。
4. **Android 原生 Surface 回退**：`JunLuoPortraitSurface` 的 PNG 与 SVG 按钮同屏时，z-order 正确、没有黑底（`JunLuoPortraitSurface.tsx:24-26`）。
5. **昼夜天空**：按钮 label 在白昼最亮天空/夜间最暗天空下都 ≥ 4.5:1（`DESIGN_LANGUAGE.md:347-350`）。
6. **1.0 / 1.3 字号**：四字标签不截断，抽屉 64dp 按钮不换行（`DESIGN_LANGUAGE.md:388-392`）。
7. **拆分产物渲染差异**：`react-native-svg` 与 sharp/librsvg 的 `fill-rule`、抗锯齿不同（`ASSET_ATLAS.md:287`）；64/256/1024 三个尺寸各拍一张。
8. **贴边与安全区**：刘海屏/手势条下，空态插画与按钮不被裁切。
9. **读屏**：TalkBack 只读“白云，说说话”，不读装饰层；表情层不改变消息文本。

---

## 7. 分阶段实施

### S1 · 拆分合体素材（脚本 + 产物）

- 范围：`icon-timeline`、`icon-schedule` 两张自动拆；`icon-with-you` / `icon-gift` / `icon-wallet` **不拆**，改为“重画清单”（或保留原图）。
- 产物：`app/assets/vector/characters/<name>/{cloud,hamster,props}.svg` + `report.json` + `preview.png`。
- 验收：
  - `unionIou ≥ 0.995`；
  - `ambiguous` 为空（人工 roles 解决）；
  - 64/256/1024 三档预览无露底、无双线；
  - `npm run typecheck` 不变（只加素材，不改 TS）。
- 回退：新目录没有任何 import，删目录即回退。

### S2 · 角色注册表（角色 → 素材集 → 状态映射）

- 范围：`characterAssets.ts` + 512 画板锚点 + 24×2 云状态归一化；仓鼠先复用 `me-portrait-default`。
- 验收：
  - 24 个 mood 全部解析到素材；
  - flipbook 的 `face` 锚点漂移 ≤ 10 px；
  - 仓鼠与云的 `ground` 对齐；按钮叠加时不需要逐屏偏移。
- 回退：注册表不被 UI 引用时是死代码，删除即可。

### S3 · CharacterButton + 3 个试点

- 试点：首页四区（1 个）、`EmptyState`（1 个）、聊天抽屉（1 个）。用常量 `CHARACTER_BUTTON_PILOTS = false` 控制，默认关闭。
- 验收：
  - 3 个试点在 1.0/1.3 字号、白昼/夜间、reduced motion 下各一张截图；
  - `npm run check`（含 `audit:motion`、`audit:ui-primitives`、`audit:contrast`）通过；
  - 点击态是**换素材**，不是换色；按下→开心→回位 ≤ 600ms；
  - 首页仍然禁止滚动（`audit:home-no-scroll`）。
- 回退：flag 关闭，恢复 `zoneVisuals` 旧图标。

### S4 · 对话表情 / 道具渲染

- 范围：`emote` 字段 + `chatReplyDelivery` 映射 + `MessageEmoteLayer`；只消费既有 `[STICKER:mood]`。
- 验收：
  - 无标记的回复像素级不变（截图对比）；
  - 有标记的回复出现表情层，正文/可访问文本不变；
  - 没有修改 `src/ai/**` 的提示词/人设/兜底台词（`git diff` 证明）；
  - `npm run test:public` 42/42；
  - 长列表只动最新一条。
- 回退：`emote` 渲染开关关闭；字段保留但不读。

---

## 8. 需要所有者决定的事项

| # | 决定 | 建议 | 影响 |
| --- | --- | --- | --- |
| D1 | `icon-with-you` / `icon-gift` / `icon-wallet` 是**拆**还是**重画**？ | 重画（拆会缺块，补画成本更高） | S1 工作量、图标外观 |
| D2 | 合体图里的**容器/道具**（日历框、纸框、礼盒、手机）拆完是否保留为第三层？ | 保留到 `props.svg`，按钮只取云/仓鼠 | 图标是否还能当原入口图 |
| D3 | 云的珊瑚色**手/耳**是否算角色本体？ | 算本体，跟随云；仓鼠只认“包住白区的珊瑚轮廓” | 拆分边界、按钮底板 |
| D4 | 首页四区是否改成角色按钮（视觉变，label 不变）？ | 先做 1 个试点，不一次换四区 | 首页信息层级、截图基线 |
| D5 | 既有 `[STICKER:mood]` 是否复用到角色表情层？ | 可以，不改提示词；无标记时静默 | 对话显示语义 |
| D6 | 黑云是否也要一套 CharacterButton 状态？ | 先不做，等白云试点稳定 | 24×2 素材与测试量 |
| D7 | 仓鼠只有 1 个状态，是否补画 4–6 个姿态？ | 先复用 + 动效，按钮试点后再评估 | 角色按钮的“更多样式”上限 |

---

## 9. 未做 / 未验证

1. 没有落地拆分脚本，也没有产出拆分后的 SVG；§3.3 是设计，不是实现。
2. 没有做“重画 3 张图标”的工作量估算之外的设计稿。
3. 没有验证拆分产物在 `react-native-svg` 与 Android 原生 Surface 上的渲染差异。
4. 没有验证 24 个状态归一化后的实际锚点漂移；`face` 锚点法是方案，不是测量结果。
5. 没有改动 `chatReplyDelivery` / `ChatMessageBubble`，所以“无标记回复像素不变”尚未实测。
6. 没有确认 `you-portrait` 的左右珊瑚块在角色设定里到底叫“手”还是“耳”；§2.3 只证明了它们不是仓鼠。
