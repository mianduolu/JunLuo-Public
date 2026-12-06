// Nonlinear motion language shared by screen transitions, panels and chat entries.
// Curves are plain control points so both RN Animated and Reanimated can use them.

export const curve = {
  // Fast out, gentle settle: the default "arriving" curve.
  enter: [0.22, 1, 0.36, 1] as const,
  // Slow start, decisive finish: leaving / receding surfaces.
  exit: [0.42, 0, 1, 1] as const,
  // Even softer arrival for content that follows a leading element.
  soft: [0.33, 1, 0.68, 1] as const,
  // Deliberate overshoot for emphasis, kept subtle for a calm UI.
  emphasize: [0.34, 1.2, 0.64, 1] as const,
} as const;

// Duration-based springs (Reanimated 3: duration/dampingRatio and mass are exclusive).
export const springSpec = {
  bubble: { duration: 360, dampingRatio: 0.72 },
  avatar: { duration: 420, dampingRatio: 0.6 },
  panel: { duration: 320, dampingRatio: 0.92 },
  snap: { duration: 220, dampingRatio: 1 },
} as const;

export const transition = {
  forward: 360,
  back: 300,
  root: 280,
} as const;

export const entrance = {
  // Anticipation before the main spring, then the follower trails the leader.
  anticipation: 70,
  followerDelay: 70,
  fade: 180,
  freshWindowMs: 2000,
} as const;

export const stagger = {
  step: 45,
  max: 180,
} as const;

export const splash = {
  // Short enough to feel like a warm-up, long enough to read the scene.
  holdMs: 1400,
  fadeOutMs: 320,
  fishPeriod: 2600,
  fishSegments: 10,
  waveFrequency: 1.5,
  wavePhase: 0.55,
} as const;
