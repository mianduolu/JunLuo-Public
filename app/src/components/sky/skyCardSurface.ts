import { colors } from '../../theme/colors';
import { contrastRatio } from '../../theme/contrast';

/**
 * 全天空页（首页 / 一起专注 / 身体日记）的内容卡面。
 *
 * 背景：这三页的天空是整页背景（`skyPages.ts` 的 `full`），卡片原先用
 * `colors.surface` / `colors.surfaceStrong` 等半透明白（0.72 / 0.90）。
 * 实测夜空下合成成 `#C8C6D4` / `#E2DADA`，`textSecondary #697184` 只有
 * 2.88–3.56:1（`screenshots/after-unify/daynight/REPORT.md`）。半透明卡
 * 无论加多厚都会让夜空参与合成，因此这里改为**不透明**卡面，并让文字色
 * 从卡面本身推导，而不是写死。
 *
 * `cardSolid` 是 `colors.ts` 新增的唯一 token：语义为“不透明白卡”，只给
 * 整页天空的 `full` 页使用；`top-fade` 页仍用 `surface` / `surfaceStrong`，
 * 它们落在 0.98 厚纱幕上，昼夜合成色差不到 2 个色阶。
 */
export const SKY_CARD_SURFACE = colors.cardSolid;

const MIN_TEXT_CONTRAST = 4.5;

export type SkyCardSurface = {
  /** 不透明卡面（直接用于 StyleSheet）。 */
  card: string;
  /** 卡片标题 / 主文字。 */
  title: string;
  /** 卡片正文 / 副标题：优先保留次要层级，承载不住时加深到正文色。 */
  body: string;
};

function pickReadable(card: string, ladder: readonly string[]): string {
  for (const candidate of ladder) {
    if (contrastRatio(candidate, card) >= MIN_TEXT_CONTRAST) return candidate;
  }
  // 兜底：返回对比度最高的候选，绝不静默返回不达标的第一个。
  return ladder.reduce((best, candidate) => (
    contrastRatio(candidate, card) > contrastRatio(best, card) ? candidate : best
  ), ladder[0]);
}

/**
 * 解析卡面与两种文字色。默认白卡；身体日记的暖色状态面板可传入
 * `colors.pageWarm`，正文色仍会先尝试 `textSecondary`（4.68:1）再回退。
 */
export function resolveSkyCardSurface(card: string = SKY_CARD_SURFACE): SkyCardSurface {
  return {
    card,
    title: pickReadable(card, [colors.text]),
    body: pickReadable(card, [colors.textSecondary, colors.text]),
  };
}
