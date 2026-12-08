import { colors } from '../../theme/colors';
import { compositeOver, contrastRatio, readableOn, relativeLuminance } from '../../theme/contrast';
import type { SkyHeaderTone } from './SkyReadabilityContext';

/**
 * 页头自身的一层柔和底（SKY-C，`SKY_DECISIONS.md` §六 决定 7）。
 *
 * 为什么需要：夜空下 `AppHeader` 的标题 `colors.text`、副标题
 * `colors.textSecondary` 直接压在天空上只有 1.0–2.2:1。页头自带宽高与页头
 * 一致的半透明底后，文字落在可预测的合成色上，与背后的天空亮暗无关。
 *
 * 厚度以 `audit:day-night` 的“页头契约”实测为准（不以观感决定）：
 * - 浅色底 0.95：`pageLight` 0.86 叠在最亮档白昼天空上时 `textSecondary`
 *   只有 4.27:1（最差 `#70B7FF`；0.90 为 4.38，0.94 为 4.50）；0.95 是使
 *   全部 12 个“浅底白昼采样”≥4.5:1 的最低档（最差 4.53:1）。
 * - 深色底 0.80：夜间 `rgba(255,255,255,0.7)` 副标题在夜空本身有 8.2:1，
 *   0.55 也够；但 Provider 在根层，日程子屏等“继承 Provider 但背后不是天空”
 *   的不透明浅色表面同样会拿到深色底，0.55 时副标题只有 2.72:1、白字 3.82:1。
 *   0.80 在浅色表面上白字 8.56:1、副标题 5.18:1，而在夜空上几乎与夜空同色
 *   （观感不变）。
 *
 * 文字色不写死：由 `readableOn` / `contrastRatio` 从该底色的最差合成色推导。
 */
export const SKY_HEADER_PLATE_ALPHA: Record<SkyHeaderTone, number> = {
  light: 0.95,
  dark: 0.8,
};

/** 页头底色色相：浅底取 `pageLight`，深底取 `pageNight`（不新增字面色）。 */
const PLATE_SURFACE: Record<SkyHeaderTone, string> = {
  light: colors.pageLight,
  dark: colors.pageNight,
};

/** 标题的候选文字色：浅底从正文色里选，深底从白字里选。 */
const TITLE_LADDER: Record<SkyHeaderTone, readonly string[]> = {
  light: [colors.text],
  dark: [colors.onPrimary],
};

/**
 * 副标题的候选文字色，按层级从“次要”到“主要”排列：先用语义上的次要色，
 * 底色承载不住时再加深（浅底 → `colors.text`；深底 → 纯白），保证
 * “层级尽量保留、对比度绝不跌破 4.5:1”。
 */
const SUBTITLE_LADDER: Record<SkyHeaderTone, readonly string[]> = {
  light: [colors.textSecondary, colors.text],
  dark: [colors.nightTextMuted, colors.onPrimary],
};

const MIN_TEXT_CONTRAST = 4.5;

/** 没有天空主题时的兜底背景集合：两套页面极端底色。 */
const FALLBACK_SKY = [colors.pageLight, colors.pageNight] as const;

function withAlpha(hex: string, alpha: number): string {
  const digits = hex.replace('#', '');
  const channel = (offset: number) => digits.slice(offset, offset + 2);
  // 8 位十六进制（#RRGGBBAA）与 `SkyScrim` 一致；alpha 量化到 1/255。
  const alphaChannel = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `#${channel(0)}${channel(2)}${channel(4)}${alphaChannel}`;
}

export type SkyHeaderSurface = {
  tone: SkyHeaderTone;
  /** 页头底色（半透明，直接用于 StyleSheet）。 */
  plate: string;
  /** 该底色叠在最差天空上的不透明合成色，对比度按它计算。 */
  plateBase: string;
  title: string;
  subtitle: string;
  /** 标题文字色，返回按钮的字形同样使用。 */
  glyph: string;
  titleRatio: number;
  subtitleRatio: number;
};

/** 把半透明文字色合成到不透明底上再算对比度（`contrastRatio` 只按白底合成）。 */
function contrastOn(ink: string, background: string): number {
  const effective = ink.startsWith('rgba') ? compositeOver(ink, background) : ink;
  return contrastRatio(effective, background);
}

/**
 * 取该 tone 下最不利的合成底色：浅底取最暗的一份（把深色文字压到最低对比），
 * 深底取最亮的一份（把浅色文字压到最低对比）。
 */
function worstPlateBase(tone: SkyHeaderTone, skyColors: readonly string[]): string {
  const plate = withAlpha(PLATE_SURFACE[tone], SKY_HEADER_PLATE_ALPHA[tone]);
  const sources = skyColors.length > 0 ? skyColors : FALLBACK_SKY;
  let worst: { base: string; luminance: number } | null = null;
  for (const sky of sources) {
    let base: string;
    try {
      base = compositeOver(plate, sky);
    } catch {
      // 天空色不是不透明 #RRGGBB（例如运行时混入 rgba）时跳过这一份。
      continue;
    }
    const luminance = relativeLuminance(base);
    if (!worst || (tone === 'light' ? luminance < worst.luminance : luminance > worst.luminance)) {
      worst = { base, luminance };
    }
  }
  return worst?.base ?? compositeOver(plate, colors.pageLight);
}

function pickInk(
  ladder: readonly string[],
  background: string,
  tone: SkyHeaderTone,
): { ink: string; ratio: number } {
  for (const candidate of ladder) {
    const ratio = contrastOn(candidate, background);
    if (ratio >= MIN_TEXT_CONTRAST) return { ink: candidate, ratio };
  }
  // 兜底：交给共享的对比度选色（它只返回对比度更高的一个）。
  const ink = readableOn(background, tone === 'dark' ? [colors.onPrimary, colors.text] : [colors.text, colors.onPrimary]);
  return { ink, ratio: contrastOn(ink, background) };
}

/**
 * 解析当前天空下的页头底色与文字色。`AppHeader` 每次渲染调用一次，
 * 结果只取决于 tone 与天空色标，不读设备、不连网。
 */
export function resolveSkyHeaderSurface(
  tone: SkyHeaderTone,
  skyColors: readonly string[] = [],
): SkyHeaderSurface {
  const plate = withAlpha(PLATE_SURFACE[tone], SKY_HEADER_PLATE_ALPHA[tone]);
  const plateBase = worstPlateBase(tone, skyColors);
  const title = pickInk(TITLE_LADDER[tone], plateBase, tone);
  const subtitle = pickInk(SUBTITLE_LADDER[tone], plateBase, tone);
  return {
    tone,
    plate,
    plateBase,
    title: title.ink,
    subtitle: subtitle.ink,
    glyph: title.ink,
    titleRatio: title.ratio,
    subtitleRatio: subtitle.ratio,
  };
}
