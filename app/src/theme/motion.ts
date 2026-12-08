// Nonlinear motion language shared by screen transitions, panels and chat entries.
// Curves are plain control points so both RN Animated and Reanimated can use them.

export const curve = {
  // Fast out, gentle settle: the default "arriving" curve.
  enter: [0.16, 1, 0.3, 1] as const,
  // Slow start, decisive finish: leaving / receding surfaces.
  exit: [0.55, 0, 1, 0.45] as const,
  // Even softer arrival for content that follows a leading element.
  soft: [0.22, 1, 0.36, 1] as const,
  // Deliberate overshoot for emphasis, kept subtle for a calm UI.
  emphasize: [0.34, 1.35, 0.64, 1] as const,
  // Symmetric ease-in-out for long shape travel: `enter`/`soft` front-load
  // almost all of their distance, which reads as a cut on a 1s morph.
  glide: [0.42, 0, 0.22, 1] as const,
} as const;

// Duration-based springs (Reanimated 3: duration/dampingRatio and mass are exclusive).
// Values are deliberately longer than a blink so the motion is actually readable.
export const springSpec = {
  bubble: { duration: 620, dampingRatio: 0.62 },
  avatar: { duration: 720, dampingRatio: 0.52 },
  panel: { duration: 560, dampingRatio: 0.8 },
  snap: { duration: 320, dampingRatio: 0.9 },
} as const;

// Screen transitions: long enough to perceive direction and depth.
export const transition = {
  forward: 620,
  back: 520,
  root: 480,
  slideForward: 92,
  slideBack: 74,
  lift: 18,
  scaleFrom: 0.94,
  opacityFrom: 0.1,
} as const;

// Shape-morph transitions (MOTION_DESIGN.md §2.8). One progress value drives the
// whole hand-off: the home content recedes, the pill becomes the composer bar and
// the composer actions split out. Deliberately longer than a plain route change
// so each stage is readable. Both legs span 1000ms; the reverse leg is the
// forward mirrored (reversed curves), never a separately-timed timeline.
export const morph = {
  /** Forward: the pill acknowledges the tap before any long travel. */
  lead: 120,
  /**
   * Forward: one continuous flow — icon arc, page growth and landing share a
   * single `curve.glide` segment. The old travel/settle split at p=0.6 put a
   * 0 -> 4.5/s velocity break in the middle of the page growth; that snap read
   * as a stutter. `curve.glide` starts and ends at zero slope, so the flow is
   * velocity-continuous with the lead's zero-slope finish and with rest.
   */
  flow: 880,
  /** Actions begin splitting this far into the forward timeline. */
  split: 420,
  /** One action retracts in this time on the reverse leg. */
  retract: 160,
  /** Cold-mount safety net: start anyway if the destination never reports. */
  ready: 900,
  /** How far the home sections rise while dissolving into the sky. */
  rise: 110,
} as const;

// Container-expansion morph (MOTION_DESIGN.md §2.10). The hub page grows out of
// the measured main icon while the other three zones recede into a cloud veil.
// Durations stay shared with `morph` (lead/flow), so both legs remain 1000ms —
// the reverse is the forward mirrored; only geometry lives here.
export const hubMorph = {
  /** Safest distance from a screen edge for the enlarged icon. */
  margin: 20,
  /** Selected main icon rises this far (dp) along the arc. */
  lift: 30,
  /** Extra sideways bow on the arc (dp); makes the path read as a curve. */
  bow: 8,
  /** Selected main icon scale at the top of the arc. */
  scale: 1.32,
  /** Other zones recede to this scale. */
  recedeScale: 0.84,
  /** Other zones rise this far while receding (dp). */
  recedeRise: 20,
  /** Other zones never fade to zero: 0 reads as "deleted", 0.12 as "far away". */
  recedeOpacity: 0.12,
  /** Extra outward push (dp) away from the selected zone for parallax. */
  recedePush: 9,
  /** Cloud veil peak opacity behind the receding zones. */
  veil: 0.52,
  /** The veil expands slightly while fading in. */
  veilScale: 1.03,
  /** Sideways bow of the growing page (dp). */
  pageBow: 8,
  /** Page lifts this far at the midpoint of its growth (dp). */
  pageLift: 14,
  /** progress where the page starts growing out of the icon. */
  growStart: 0.3,
  /** progress span of the page growth. */
  growSpan: 0.62,
  /** Page corner radius at its smallest; reaches 0 at full screen. */
  pageRadius: 22,
  /** Selected cluster starts fading only after the page has covered it. */
  handoffStart: 0.44,
  /** Selected cluster is fully gone here. */
  handoffEnd: 0.58,
  /** Sub icons start fanning out here. */
  fanStart: 0.06,
  /** Per-sub-icon delay before it starts fanning (progress units). */
  fanStep: 0.025,
  /** Sub icons finish fanning within this span (all gone by ~0.31). */
  fanSpan: 0.18,
  /** Fan travel (dp) and final scale for sub icons. */
  fanTravel: 12,
  fanScale: 0.9,
  /** Other zones start receding here and finish within this span. */
  recedeStart: 0.06,
  recedeSpan: 0.4,
} as const;

// Content refresh / data replacement (REFRESH_CONTINUITY_PLAN.md L1).
// These are one-shot hand-offs, not ambient loops: they never register
// `withRepeat`, so the 2500ms ambient floor does not apply. Durations are long
// enough to read the change (280-420ms for content) without delaying data.
export const refresh = {
  /** New content fades in over the retained old content. */
  crossfade: 320,
  /** Old layer is dropped this long after the new one has landed. */
  exit: 140,
  /** Content lift while entering a slot that had no previous content (dp). */
  lift: 6,
  /** Text-only vertical offset between old and new layers (dp); see CrossFade `separate`. */
  textRise: 8,
  /** Full-screen sky gradient cross: slow enough to hide the 60s colour step. */
  sky: 640,
  /** Header ink/plate colour interpolation (owner-approved, brief contrast dip). */
  tone: 220,
  /** Per-item offset when several list entries appear together. */
  stagger: 40,
  /** One-shot highlight for an updated row (not a loop). */
  settle: 1200,
  /** Layout animation for list reordering (LinearTransition). */
  layout: 300,
} as const;

export const entrance = {
  // Anticipation before the main spring, then the follower trails the leader.
  anticipation: 130,
  followerDelay: 140,
  fade: 380,
  freshWindowMs: 3500,
  bubbleDistance: 28,
  bubbleLift: 18,
  avatarDrop: 22,
  avatarTilt: 20,
} as const;

export const stagger = {
  step: 70,
  max: 280,
} as const;

// Ambient illustration motion (MOTION_DESIGN.md §3). Periods are full cycles,
// never per-direction halves, so every repeat stays >= 2500ms and reads as
// breathing rather than a flutter. Loops are driven by one clock per scene.
export const idle = {
  floatPeriod: 4200,
  floatAmplitude: 4,
  breathPeriod: 3600,
  breathScale: 1.025,
  /** Assistant avatars breathe a touch less than illustration clouds. */
  avatarBreathScale: 1.02,
  /** Waiting avatar drifts +-2.5dp; slow enough to read as breathing, not shaking. */
  avatarWaitFloat: 2.5,
  wobblePeriod: 3000,
  wobbleDegrees: 1.6,
  iconAreaLift: 3,
  toolLift: 2,
  chatLift: 2,
  squashScale: 0.93,
  // Quiet empty states use four to six stars; cards use five. Both stay below
  // the original six-to-twelve ceiling so decorative fields cannot flood a card.
  sparkleCountMin: 4,
  sparkleCountMax: 12,
  sparklePeriod: 2600,
  sparkleDelayMin: 300,
  sparkleDelayMax: 900,
  drawDuration: 1100,
  drawRise: 6,
} as const;

export const splash = {
  // Long enough to read the fish school as a scene, not a flash.
  holdMs: 2400,
  fadeOutMs: 520,
  fishPeriod: 3600,
  fishSegments: 12,
  waveFrequency: 1.2,
  wavePhase: 0.62,
} as const;
