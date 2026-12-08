# 角色素材实施决定（CHARACTER_DECISIONS）

时间：2026-12-08。依据：`CHARACTER_ASSETS_PLAN.md`、`ASSET_ATLAS.md`。

## 所有者决定

| # | 事项 | 决定 |
|---|---|---|
| 1 | 三张难拆的合体图（icon-gift / icon-with-you / icon-wallet） | **三张图全部重画**，改为"独立云 + 独立仓鼠 + 道具"三层结构 |
| 2 | 仓鼠姿态 | **补画 4–6 个姿态**，与白云状态一一对应 |
| 3 | 对话表情 | **复用已有 `[STICKER:mood]`**，不新增标记、不改模型指令、不改提示词 |

## 由此派生的任务

- **CHR-1**：重画三张入口图标为三层结构（云 / 仓鼠 / 道具），并新增 4–6 个仓鼠姿态 SVG。
- **CHR-2**：建立角色注册表 + `CharacterButton` 原语，在首页四区试点。
- **CHR-3**：对话消息复用 `[STICKER:mood]` 渲染表情/道具层。

## 硬边界

- 不改模型-facing 主体（仍是"我 / 你"），不改角色兜底台词，不改提示词。
- 所有新 SVG 必须与原手绘线稿风格一致：珊瑚 `#FFA18A` / 蓝 `#B2D9FF` 线稿、圆润笔触、透明底。
- 新素材进 `assets/vector/images/`，重新跑 `tools/vectorize.py` 前先确认源文件；若手绘 SVG 直接写入，需放在独立子目录并标注 `hand-authored`（与 vtracer 输出区分）。
- 新组件进 `src/ui/`，必须补 `audit:ui-adoption` 基线；动效走 `src/components/motion/` 原语，禁止 linear 与裸写时长。
- 每个阶段必须真机抽帧验证：素材切换、按钮状态、消息表情出现/消失。
