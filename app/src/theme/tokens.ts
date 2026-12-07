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
