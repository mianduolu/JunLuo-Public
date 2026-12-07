import type { TextStyle } from 'react-native';

import { colors } from './colors';
import { compositeOver, contrastRatio, readableOn } from './contrast';
import type { SkyTheme } from '../utils/sky';

export type OverlayTextTone = 'dark' | 'light';

/**
 * Vertical band used to pick the backing sky colours. `top` is the status-bar /
 * page-header band (gradient stop 0); `body` is everything below it. Picking
 * the tone per band prevents a white header tone from leaking onto the lighter
 * middle of the same gradient.
 */
export type OverlayTextRegion = 'top' | 'body';

export type HomeBackgroundReadability = {
  headerText: OverlayTextTone;
  exposedLabelText: OverlayTextTone;
};

type ReadabilityOverrides = {
  headerTextTone: 'auto' | OverlayTextTone;
  exposedLabelTextTone: 'auto' | OverlayTextTone;
};

const MIN_TEXT_CONTRAST = 4.5;
const warnedBackgroundSets = new Set<string>();

/**
 * Choose the tone with the highest worst-case contrast across every supplied
 * background. Both `colors.ink` and white are compared with `contrastRatio`;
 * no luminance threshold is involved (DESIGN_LANGUAGE.md §12.2).
 */
function getTextToneForBackgrounds(backgrounds: readonly string[]): OverlayTextTone {
  let darkWorst = Number.POSITIVE_INFINITY;
  let lightWorst = Number.POSITIVE_INFINITY;

  for (const background of backgrounds) {
    darkWorst = Math.min(darkWorst, contrastRatio(colors.ink, background));
    lightWorst = Math.min(lightWorst, contrastRatio(colors.onPrimary, background));
  }

  const tone: OverlayTextTone = lightWorst > darkWorst ? 'light' : 'dark';
  const best = Math.max(darkWorst, lightWorst);

  if (best < MIN_TEXT_CONTRAST && typeof __DEV__ !== 'undefined' && __DEV__) {
    const key = backgrounds.join('|');
    if (!warnedBackgroundSets.has(key)) {
      warnedBackgroundSets.add(key);
      console.warn(
        `contrast: sky text has no tone reaching ${MIN_TEXT_CONTRAST}:1 on ${key}; using ${tone} (${best.toFixed(2)}:1)`,
      );
    }
  }

  return tone;
}

/** Pick the readable tone for one opaque (or white-composited) background. */
export function getTextToneForColor(backgroundColor: string): OverlayTextTone {
  return readableOn(backgroundColor) === colors.onPrimary ? 'light' : 'dark';
}

/**
 * Pick the readable tone for a sky band. Every gradient stop in the band is
 * checked (optionally after a translucent scrim is composited over it), so the
 * selected tone holds for the whole band rather than a single sampled colour.
 */
export function getSkyTextTone(
  theme: SkyTheme,
  region: OverlayTextRegion = 'top',
  scrim?: string,
): OverlayTextTone {
  const regionColors = region === 'top' ? theme.colors.slice(0, 1) : theme.colors.slice(1);
  const backgrounds = scrim
    ? regionColors.map((color) => compositeOver(scrim, color))
    : regionColors;

  return getTextToneForBackgrounds(backgrounds);
}

export function getSkyBackgroundReadability(theme: SkyTheme): HomeBackgroundReadability {
  return {
    headerText: getSkyTextTone(theme, 'top'),
    exposedLabelText: getSkyTextTone(theme, 'body'),
  };
}

export function resolveBackgroundReadability(
  defaultReadability: HomeBackgroundReadability,
  overrides: ReadabilityOverrides,
): HomeBackgroundReadability {
  return {
    headerText: overrides.headerTextTone === 'auto' ? defaultReadability.headerText : overrides.headerTextTone,
    exposedLabelText:
      overrides.exposedLabelTextTone === 'auto'
        ? defaultReadability.exposedLabelText
        : overrides.exposedLabelTextTone,
  };
}

export function getOverlayTextStyle(tone: OverlayTextTone): TextStyle {
  const useDarkText = tone === 'dark';

  return {
    color: useDarkText ? colors.ink : colors.onPrimary,
    textShadowColor: useDarkText ? 'rgba(255,255,255,0.28)' : 'rgba(20,23,47,0.3)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  };
}
