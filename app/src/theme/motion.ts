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
