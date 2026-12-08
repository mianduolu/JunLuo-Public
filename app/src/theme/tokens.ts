// Shared spatial, shape, type and motion tokens for the public trial UI.
// Values are in React Native density-independent units (sp / dp).

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 40,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 32,
} as const;

export const type = {
  display: { fontSize: 62, lineHeight: 68, fontWeight: '700' },
  headline: { fontSize: 34, lineHeight: 40, fontWeight: '700' },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  subtitle: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  label: { fontSize: 14, lineHeight: 18, fontWeight: '600' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  numeric: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  eyebrow: { fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 0.6 },
} as const;

export const motion = {
  fast: 150,
  normal: 220,
  slow: 320,
} as const;

/**
 * Wide-screen adaptation (RATIO_AUDIT.md §7 P1).
 *
 * Above the 600dp tablet breakpoint a single column was stretching to 764dp on
 * an 800×1280 viewport, pushing status text to the far edge. Pages cap their
 * content column at `maxContentWidth` and centre it, so the reading width stays
 * stable from 393dp to 800dp.
 */
export const layout = {
  /** Single-column page content cap (dp). */
  maxContentWidth: 720,
  /** Chat message column and composer cap (dp). */
  chatMaxWidth: 560,
  /** Chat drawer panel cap (dp). */
  chatDrawerMaxWidth: 480,
} as const;

/**
 * Spread into a page content container / ScrollView style to get the shared
 * centred, width-capped column:
 *
 * ```ts
 * contentScroll: { ...contentColumn, paddingBottom: 32 }
 * ```
 */
export const contentColumn = {
  width: '100%',
  maxWidth: layout.maxContentWidth,
  alignSelf: 'center',
} as const;
