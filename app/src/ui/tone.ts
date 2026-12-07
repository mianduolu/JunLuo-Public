import { colors } from '../theme/colors';

/** Light pages use the cream/mint surfaces; dark pages are the registered night screens. */
export type Tone = 'light' | 'dark';

export type TonePalette = {
  surface: string;
  card: string;
  border: string;
  text: string;
  textSecondary: string;
  track: string;
  handle: string;
  chevron: string;
  toggleOff: string;
  disabledSurface: string;
  disabledText: string;
};

/**
 * Resolve a tone to palette roles. Every value is a token from theme/colors, so
 * primitives never carry a literal colour and both page families stay in sync.
 */
export function tonePalette(tone: Tone = 'light'): TonePalette {
  if (tone === 'dark') {
    return {
      surface: colors.night,
      card: colors.nightCard,
      border: colors.nightBorder,
      text: colors.surfaceStrong,
      textSecondary: colors.nightTextMuted,
      track: colors.nightCard,
      handle: colors.nightBorder,
      chevron: colors.nightTextMuted,
      toggleOff: colors.nightBorder,
      disabledSurface: colors.nightCard,
      disabledText: colors.nightTextMuted,
    };
  }
  return {
    surface: colors.actionSurface,
    card: colors.actionSurface,
    border: colors.outline,
    text: colors.text,
    textSecondary: colors.textSecondary,
    track: colors.trackLight,
    handle: colors.disabledBorder,
    chevron: colors.textSecondary,
    toggleOff: colors.disabledBorder,
    disabledSurface: colors.disabledSurface,
    disabledText: colors.disabledText,
  };
}

/** Family accents only ever paint a 3dp rail or a small label (DESIGN_LANGUAGE 2.5). */
export type FamilyAccent = 'companion' | 'connection' | 'life' | 'system';

export const familyAccentColors: Record<FamilyAccent, string> = {
  companion: colors.familyCompanion,
  connection: colors.familyConnection,
  life: colors.familyLife,
  system: colors.familySystem,
};
