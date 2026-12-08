export const colors = {
  // @deprecated Legacy coral alias; use colors.actionPrimary (DESIGN_LANGUAGE.md D6).
  primary: '#FFA18A',
  secondary: '#B2D9FF',
  mint: '#CBF4EC',
  lemon: '#FFF9AD',
  cream: '#FFF7EF',
  ink: '#384052',
  muted: '#697184',
  card: 'rgba(255,255,255,0.72)',
  cardStrong: 'rgba(255,255,255,0.9)',
  border: 'rgba(255,255,255,0.6)',
  skyFallback: '#D6F7FF',

  // Semantic roles. Keep the legacy keys above unchanged for existing screens.
  surface: 'rgba(255,255,255,0.72)',
  surfaceStrong: 'rgba(255,255,255,0.9)',
  surfaceMuted: 'rgba(255,255,255,0.55)',
  outline: 'rgba(56,64,82,0.10)',
  text: '#384052',
  textSecondary: '#697184',
  onPrimary: '#FFFFFF',
  success: '#5DBFA2',
  warning: '#E7A23A',
  danger: '#E07A6B',
  disabled: 'rgba(56,64,82,0.35)',
  primarySoft: '#FFE5DD',
  info: '#BDE2FF',
  infoSoft: '#E7F4FF',
  infoBorder: '#D6EAFB',
  drawerSurface: '#F5FAFF',
  successSoft: '#E8F6EB',
  warningSoft: '#FFF3D8',
  nightDeep: '#1A2038',
  night: '#242B4A',

  // Text roles (DESIGN_LANGUAGE.md 2.4).
  placeholder: '#6B7385',
  disabledText: '#5B6478',
  disabledSurface: '#E6E9EE',
  disabledBorder: '#D8DEE5',
  // Night surfaces for registered immersive pages (DESIGN_LANGUAGE.md 4.4).
  nightCard: 'rgba(255,255,255,0.10)',
  nightBorder: 'rgba(255,255,255,0.18)',
  nightTextMuted: 'rgba(255,255,255,0.7)',

  // Shared primitive palette (W1-a). Tracks and scrim are the only values the
  // design language specifies as literals; they live here so src/ui never
  // carries a raw colour.
  trackLight: 'rgba(56,64,82,0.06)',
  scrim: 'rgba(26,32,56,0.48)',
  // Status pill text roles (DESIGN_LANGUAGE.md 4.5). The success ink is one
  // step darker than the documented #4E8F6E because that value is only 3.43:1
  // on successSoft; this one measures 4.77:1.
  statusSuccessText: '#3F7659',
  statusWarningText: '#8A6212',
  statusInfoText: '#2F6E9E',
  statusMutedSurface: '#EEF1F5',

  // Family accents (DESIGN_LANGUAGE.md 2.5): companion / connection / life / system.
  familyCompanion: '#FF9A8B',
  familyConnection: '#8FB3D9',
  familyLife: '#7FB89A',
  familySystem: '#8C94A6',

  // Page surfaces: exactly three calms backgrounds are allowed across sub screens.
  // light = cool mint-white, warm = cream, night = immersive dark.
  pageLight: '#F7FBFA',
  pageWarm: '#FFF9F4',
  pageNight: '#1A2038',

  // Action surfaces: one shared primary plus calm secondary/danger roles.
  actionPrimary: '#FF9A8B',
  // Coral ink for text / outline / underline on light surfaces (DESIGN_LANGUAGE.md 2.3).
  // Same hue as actionPrimary, dark enough for 4.5:1 on #FFFFFF, pageLight, pageWarm and primarySoft.
  actionPrimaryInk: '#AE4437',
  actionPrimaryPressed: '#EE8D7D',
  actionInfo: '#B2D9FF',
  actionSuccess: '#7FB89A',
  actionDangerSoft: '#FFE5E0',
  actionSurface: '#FFFFFF',
  cardSolid: '#FFFFFF', // Opaque card face for full-sky pages; see skyCardSurface.ts.
} as const;
