import { colors } from './colors';

type Rgba = { r: number; g: number; b: number; a: number };

const warnedBackgrounds = new Set<string>();

function parseColor(value: string): Rgba {
  const input = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(input);
  if (hex) {
    let digits = hex[1];
    if (digits.length === 3) digits = digits.split('').map((part) => part + part).join('');
    const alpha = digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1;
    const number = parseInt(digits.slice(0, 6), 16);
    return {
      r: (number >> 16) & 255,
      g: (number >> 8) & 255,
      b: number & 255,
      a: alpha,
    };
  }
  const rgba = /^rgba?\(([^)]+)\)$/i.exec(input);
  if (rgba) {
    const parts = rgba[1].split(',').map((part) => Number(part.trim()));
    if (parts.length >= 3 && parts.every((part) => Number.isFinite(part))) {
      return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
    }
  }
  throw new Error(`contrast: unsupported color ${value}`);
}

function toHex({ r, g, b }: Rgba): string {
  const channel = (value: number) => Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase();
}

function compositeChannels(fg: Rgba, bg: Rgba): Rgba {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}

function channelLuminance(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminanceOf({ r, g, b }: Rgba): number {
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

/** WCAG 2.x relative luminance for an opaque #RRGGBB colour. */
export function relativeLuminance(hex: string): number {
  return luminanceOf(parseColor(hex));
}

/**
 * Composite a (possibly translucent) foreground colour over an opaque
 * background colour and return the resulting opaque #RRGGBB value.
 */
export function compositeOver(fg: string, bg: string): string {
  const background = parseColor(bg);
  if (background.a < 1) {
    throw new Error('contrast: compositeOver background must be opaque');
  }
  return toHex(compositeChannels(parseColor(fg), background));
}

/** WCAG 2.x contrast ratio between two colours. Translucent colours are composited over white. */
export function contrastRatio(a: string, b: string): number {
  const white: Rgba = { r: 255, g: 255, b: 255, a: 1 };
  const resolve = (value: string) => {
    const parsed = parseColor(value);
    return parsed.a < 1 ? compositeChannels(parsed, white) : parsed;
  };
  const first = luminanceOf(resolve(a));
  const second = luminanceOf(resolve(b));
  const light = Math.max(first, second);
  const dark = Math.min(first, second);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * Pick the candidate with the highest contrast against `bg`.
 *
 * DESIGN_LANGUAGE.md §2.4: text on a solid fill is either `colors.text` or
 * `colors.onPrimary`, whichever wins. If neither reaches 4.5:1 the winner is
 * still returned, with one development warning per background so the gap is
 * visible without crashing a screen.
 */
export function readableOn(
  bg: string,
  candidates: readonly string[] = [colors.text, colors.onPrimary],
): string {
  let best = candidates[0];
  let bestRatio = -1;
  for (const candidate of candidates) {
    const ratio = contrastRatio(candidate, bg);
    if (ratio > bestRatio) {
      best = candidate;
      bestRatio = ratio;
    }
  }
  if (bestRatio < 4.5 && typeof __DEV__ !== 'undefined' && __DEV__ && !warnedBackgrounds.has(bg)) {
    warnedBackgrounds.add(bg);
    console.warn(`contrast: no candidate reaches 4.5:1 on ${bg}; using ${best} (${bestRatio.toFixed(2)}:1)`);
  }
  return best;
}
