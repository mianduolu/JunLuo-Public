# 主题与设计令牌

本目录是公开试用版的轻量设计系统。目标是**保留现有手绘治愈风**的前提下，消除各页面自行硬编码颜色、字号、间距造成的风格漂移。

## 文件

- `colors.ts`：保留旧键（`primary`、`card` 等），新增语义角色（`surface`、`text`、`textSecondary`、`outline`、`onPrimary`、`success`、`warning`、`danger`、`disabled`）。
- `tokens.ts`：`space`（4/8/12/16/20/24/32/40）、`radius`（8/12/16/24/32）、`type`（display/headline/title/subtitle/body/label/caption）、`motion`（150/220/320 ms）。
- `homeReadability.ts`：首页浅色/深色文字判定，属于既有功能，不在此处重复。

## 使用约定

1. 新代码不得写裸 hex；颜色一律用 `colors.*` 语义角色。
2. 字号/行高/字重一律用 `type.*`，间距用 `space.*`，圆角用 `radius.*`。
3. 同一含义在所有页面使用同一 token；例如“次要文字”始终 `colors.textSecondary + type.body/caption`。
4. 手写字体只承担角色气质，不用来承载数据；数字与状态用系统无衬线 + tabular 对齐。
5. 尊重系统字体缩放：不要固定 `height` 包裹单行文字，优先 `minHeight`。

## 迁移状态

- 已迁移：`HomeScreen` 的时间/日期、角色卡标题与状态、功能入口标签、计时数字、聊天入口。
- 待迁移：`AiSettingsScreen`、`MemoryScreen`、`DeviceSyncSettingsScreen` 等仍有大量硬编码颜色与字号，按“先高频页面、后长尾页”推进。
- 已删除未被使用的 `components/BottomNav.tsx`：它与实际导航模型（首页功能卡 + 设置抽屉）不一致，是风格漂移来源之一。
