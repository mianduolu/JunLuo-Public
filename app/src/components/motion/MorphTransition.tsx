import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolateColor,
  makeMutable,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { colors } from '../../theme/colors';
import { curve, morph, springSpec, stagger } from '../../theme/motion';

/** Window-space rectangle (from `measureInWindow`). */
export type MorphRect = { x: number; y: number; width: number; height: number };
export type MorphPhase = 'idle' | 'forward' | 'back';

export type MorphController = {
  /** 0 = home resting state, 1 = destination resting state. */
  progress: SharedValue<number>;
  /** 1 while a morph is running, 0 at rest. Styles read this to stay identity. */
  active: SharedValue<number>;
  /** Where the morphing surface starts (measured by the source screen). */
  source: SharedValue<MorphRect | null>;
  /** Where it lands (measured by the destination screen). */
  target: SharedValue<MorphRect | null>;
  /** Three 0..1 values for the action droplets that split out of the bar. */
  drops: SharedValue<number>[];
  /** Window origin of the overlay host, so measured rects can be made local. */
  hostX: SharedValue<number>;
  hostY: SharedValue<number>;
  phase: MorphPhase;
  reducedMotion: boolean;
  forward: () => void;
  backward: () => void;
  /** Destination screen calls this once its measured rect is published. */
  notifyReady: () => void;
};

const splitEasing = Easing.bezier(curve.enter[0], curve.enter[1], curve.enter[2], curve.enter[3]);
const settleEasing = Easing.bezier(curve.soft[0], curve.soft[1], curve.soft[2], curve.soft[3]);
const glideEasing = Easing.bezier(curve.glide[0], curve.glide[1], curve.glide[2], curve.glide[3]);
const reverseEasing = Easing.bezier(curve.exit[0], curve.exit[1], curve.exit[2], curve.exit[3]);

/**
 * One progress value for a whole shape-morph hand-off.
 *
 * The forward leg is `withSequence(travel @ curve.enter, settle @ curve.soft)`;
 * the reverse leg is `withSequence(close, return)` both on `curve.exit`. Every
 * consumer derives its own stages from `progress`, so the home exit, the bar
 * travel and the action split stay frame-locked instead of racing separate timers.
 *
 * Halting reduced motion jumps `progress` straight to the destination and never
 * registers the sequence, so the terminal layout is identical without motion.
 */
export function useMorphController(): MorphController {
  const progress = useSharedValue(0);
  const active = useSharedValue(0);
  const source = useSharedValue<MorphRect | null>(null);
  const target = useSharedValue<MorphRect | null>(null);
  const hostX = useSharedValue(0);
  const hostY = useSharedValue(0);
  const dropA = useSharedValue(0);
  const dropB = useSharedValue(0);
  const dropC = useSharedValue(0);
  const drops = useMemo(() => [dropA, dropB, dropC], [dropA, dropB, dropC]);
  const reducedMotion = useReducedMotion();
  const [phase, setPhase] = useState<MorphPhase>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waitingForTarget = useRef(false);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);
  const stopReadyTimer = useCallback(() => {
    if (readyTimer.current !== null) {
      clearTimeout(readyTimer.current);
      readyTimer.current = null;
    }
  }, []);
  useEffect(() => () => {
    stopTimer();
    stopReadyTimer();
  }, [stopReadyTimer, stopTimer]);

  const finish = useCallback(() => {
    stopTimer();
    active.value = 0;
    setPhase('idle');
  }, [active, stopTimer]);

  /**
   * Runs the staged timeline. It waits for the destination to publish its rect
   * on a cold mount, otherwise the first frames would play behind the loading
   * shell and the hand-off would be invisible.
   */
  const startTimeline = useCallback(() => {
    stopReadyTimer();
    waitingForTarget.current = false;
    progress.value = withSequence(
      withTiming(0.12, { duration: morph.lead, easing: splitEasing }),
      withTiming(0.6, { duration: morph.travel, easing: glideEasing }),
      withTiming(1, { duration: morph.settle, easing: settleEasing }),
    );
    drops.forEach((drop, index) => {
      drop.value = 0;
      drop.value = withDelay(
        morph.split + index * stagger.step,
        withSpring(1, springSpec.bubble),
      );
    });
    timer.current = setTimeout(finish, morph.lead + morph.travel + morph.settle);
  }, [drops, finish, progress, stopReadyTimer]);

  const notifyReady = useCallback(() => {
    if (!waitingForTarget.current) return;
    startTimeline();
  }, [startTimeline]);

  const forward = useCallback(() => {
    stopTimer();
    stopReadyTimer();
    cancelAnimation(progress);
    setPhase('forward');
    progress.value = 0;
    if (reducedMotion) {
      waitingForTarget.current = false;
      progress.value = 1;
      drops.forEach((drop) => { drop.value = 1; });
      active.value = 0;
      setPhase('idle');
      return;
    }
    active.value = 1;
    drops.forEach((drop) => { drop.value = 0; });
    if (target.value) {
      startTimeline();
    } else {
      // Cold chat mount: hold the home screen and start as soon as the chat
      // composer reports its rect. The timeout is a safety net only.
      waitingForTarget.current = true;
      readyTimer.current = setTimeout(startTimeline, morph.ready);
    }
  }, [active, drops, progress, reducedMotion, startTimeline, stopReadyTimer, stopTimer]);

  const backward = useCallback(() => {
    stopTimer();
    stopReadyTimer();
    waitingForTarget.current = false;
    cancelAnimation(progress);
    setPhase('back');
    if (reducedMotion) {
      progress.value = 0;
      drops.forEach((drop) => { drop.value = 0; });
      active.value = 0;
      setPhase('idle');
      return;
    }
    active.value = 1;
    drops.forEach((drop, index) => {
      drop.value = withDelay(
        (drops.length - 1 - index) * stagger.step,
        withTiming(0, { duration: morph.retract, easing: reverseEasing }),
      );
    });
    progress.value = withSequence(
      withTiming(0.45, { duration: morph.close, easing: reverseEasing }),
      withTiming(0, { duration: morph.return, easing: reverseEasing }),
    );
    timer.current = setTimeout(finish, morph.close + morph.return);
  }, [active, drops, finish, progress, reducedMotion, stopReadyTimer, stopTimer]);

  return useMemo(() => ({
    progress,
    active,
    source,
    target,
    drops,
    hostX,
    hostY,
    phase,
    reducedMotion,
    forward,
    backward,
    notifyReady,
  }), [active, backward, drops, forward, hostX, hostY, notifyReady, phase, progress, reducedMotion, source, target]);
}

const noopController: MorphController = {
  progress: makeMutable(0),
  active: makeMutable(0),
  source: makeMutable<MorphRect | null>(null),
  target: makeMutable<MorphRect | null>(null),
  drops: [makeMutable(0), makeMutable(0), makeMutable(0)],
  hostX: makeMutable(0),
  hostY: makeMutable(0),
  phase: 'idle',
  reducedMotion: true,
  forward: () => undefined,
  backward: () => undefined,
  notifyReady: () => undefined,
};

const MorphContext = createContext<MorphController>(noopController);

export function MorphProvider({ controller, children }: { controller: MorphController; children: ReactNode }) {
  return <MorphContext.Provider value={controller}>{children}</MorphContext.Provider>;
}

/** Read the active morph controller. Safe outside a provider: no-op fallback. */
export function useMorph(): MorphController {
  return useContext(MorphContext);
}

/**
 * Measures a view in window space and publishes it to the controller.
 * Spread the returned props on the source pill / destination dock:
 *
 *   const source = useMorphRect('source');
 *   <View ref={source.ref} onLayout={source.onLayout} />
 */
export function useMorphRect(kind: 'source' | 'target') {
  const controller = useMorph();
  const ref = useRef<View>(null);
  const onLayout = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    node.measureInWindow((x, y, width, height) => {
      if (width <= 0 || height <= 0) return;
      const rect = { x, y, width, height };
      if (kind === 'source') controller.source.value = rect;
      else controller.target.value = rect;
    });
  }, [controller, kind]);
  return { ref, onLayout };
}

export type MorphExitOptions = {  /** Progress at which this layer starts leaving. Use for stagger between layers. */
  start?: number;
  /** Progress at which it is fully gone. */
  end?: number;
  /** Vertical travel in dp; negative rises toward the sky. */
  rise?: number;
};

/**
 * Reusable exit style for content that dissolves while the morph runs.
 * Identity while idle, so a screen that never morphs is unaffected.
 */
export function useMorphExit({ start = 0, end = 0.5, rise = 0 }: MorphExitOptions = {}) {
  const { progress, active } = useMorph();
  return useAnimatedStyle(() => {
    if (!active.value) return { opacity: 1, transform: [{ translateY: 0 }] };
    const span = Math.max(0.001, end - start);
    const raw = (progress.value - start) / span;
    const t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    return {
      opacity: 1 - t,
      transform: [{ translateY: rise * t }],
    };
  });
}

/**
 * Shell for the destination screen while a morph runs: it fades in over the
 * receding source instead of covering it, then becomes a plain host at rest.
 * Other screen pairs can reuse it by wrapping their incoming screen in it.
 */
export function MorphChatHost({
  style,
  children,
  pointerEvents,
}: {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  pointerEvents?: ViewProps['pointerEvents'];
}) {
  const { active, progress } = useMorph();
  const fadeStyle = useAnimatedStyle(() => {
    if (!active.value) return { opacity: 1 };
    const raw = (progress.value - 0.3) / 0.36;
    const t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    return { opacity: t };
  });
  return <Animated.View pointerEvents={pointerEvents} style={[style, fadeStyle]}>{children}</Animated.View>;
}

const COMPOSER = {  /** The composer row inside its dock: [48][9][48][9][input][9][54]. */
  inset: 12,
  gap: 9,
  action: 48,
  send: 54,
  actionHeight: 48,
  actionBottom: 3,
  input: 56,
  inputRadius: 19,
  sendRadius: 27,
} as const;

type ComposerMorphBarProps = {
  controller?: MorphController;
  label?: string;
  placeholder?: string;
  /** Glyphs for the droplets, in split order: more / voice / send. */
  glyphs?: [string, string, string];
};

/**
 * Presentational overlay for the home-pill -> chat-composer hand-off.
 *
 * At progress 0 it sits exactly on the measured home button and reads as the
 * same pill; at progress 1 it sits exactly on the measured composer row, where
 * the three action droplets have separated out of its edges. It is mounted by
 * the app shell only while a morph is running, above both screens.
 */
export function ComposerMorphBar({
  controller,
  label = '来说说话吧',
  placeholder = '输入消息...',
  glyphs = ['+', '录', '➤'],
}: ComposerMorphBarProps) {
  const fallback = useMorph();
  const morphState = controller ?? fallback;
  const { progress, source, target, drops, hostX, hostY } = morphState;

  const barStyle = useAnimatedStyle(() => {
    const start = source.value;
    const end = target.value;
    if (!start || !end) return { opacity: 0 };
    const raw = progress.value;
    const q = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    // Measured window rects are translated into the overlay host's own space so
    // the bar lands exactly on the real pill/input regardless of insets.
    const x = start.x + (end.x - start.x) * q - hostX.value;
    const y = start.y + (end.y - start.y) * q - hostY.value;
    const width = start.width + (end.width - start.width) * q;
    const height = start.height + (end.height - start.height) * q;
    const fromRadius = start.height / 2;
    return {
      width,
      height,
      // The home pill is already gone by 6% (see HomeScreen chatExit), so the bar
      // fades in just after it: one pill becomes one bar, never two labels.
      opacity: q < 0.06 ? 0 : q < 0.12 ? (q - 0.06) / 0.06 : 1,
      transform: [{ translateX: x }, { translateY: y }],
      borderRadius: fromRadius + (COMPOSER.inputRadius - fromRadius) * q,
      backgroundColor: interpolateColor(q, [0, 1], [colors.cardSolid, colors.pageWarm]),
      borderColor: colors.outline,
    };
  });

  const labelStyle = useAnimatedStyle(() => {
    const q = progress.value;
    return { opacity: q < 0.18 ? 1 : q > 0.42 ? 0 : 1 - (q - 0.18) / 0.24 };
  });
  const hintStyle = useAnimatedStyle(() => {
    const q = progress.value;
    return { opacity: q < 0.55 ? 0 : q > 0.8 ? 1 : (q - 0.55) / 0.25 };
  });

  const actionA = useAnimatedStyle(() => dropletStyle(target.value, drops[0].value, 0, hostX.value, hostY.value));
  const actionB = useAnimatedStyle(() => dropletStyle(target.value, drops[1].value, 1, hostX.value, hostY.value));
  const actionC = useAnimatedStyle(() => dropletStyle(target.value, drops[2].value, 2, hostX.value, hostY.value));
  const actionStyles = [actionA, actionB, actionC];

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.overlay]}>
      <Animated.View style={[styles.bar, barStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.center, labelStyle]}>
          <BarText>{label}</BarText>
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, styles.center, hintStyle]}>
          <BarText muted>{placeholder}</BarText>
        </Animated.View>
      </Animated.View>
      {glyphs.map((glyph, index) => (
        <Animated.View key={glyph} style={[styles.droplet, dropletBox(index), index === 2 && styles.sendDroplet, actionStyles[index]]}>
          <BarText bold={index < 2} onCoral={index === 2}>{glyph}</BarText>
        </Animated.View>
      ))}
    </View>
  );
}

function dropletBox(index: number) {
  if (index === 2) return { width: COMPOSER.send, height: COMPOSER.send, borderRadius: COMPOSER.sendRadius };
  return { width: COMPOSER.action, height: COMPOSER.action, borderRadius: COMPOSER.action / 2 };
}

function BarText({ children, muted, bold, onCoral }: { children: ReactNode; muted?: boolean; bold?: boolean; onCoral?: boolean }) {
  return (
    <Animated.Text
      numberOfLines={1}
      style={[
        styles.text,
        muted && styles.textMuted,
        bold && styles.textBold,
        onCoral && styles.textOnCoral,
      ]}
    >
      {children}
    </Animated.Text>
  );
}

/**
 * Final window-space geometry of the three composer actions, derived from the
 * measured input-bar rect. The droplets travel out of the bar edges as `d` goes
 * 0 -> 1 and land exactly on the real buttons for a seamless hand-off.
 */
function dropletStyle(
  target: MorphRect | null,
  d: number,
  index: number,
  hostX: number,
  hostY: number,
) {
  'worklet';
  if (!target) return { opacity: 0 };
  const clamped = d < 0 ? 0 : d > 1 ? 1 : d;
  const rowBottom = target.y + target.height - hostY;
  const rowLeft = target.x - hostX;
  if (index === 2) {
    const finalLeft = rowLeft + target.width + COMPOSER.gap;
    const fromLeft = rowLeft + target.width - COMPOSER.send;
    const top = rowBottom - COMPOSER.send;
    return {
      opacity: clamped,
      transform: [
        { translateX: finalLeft + (fromLeft - finalLeft) * (1 - clamped) },
        { translateY: top },
        { scale: 0.3 + 0.7 * clamped },
      ],
    };
  }
  const finalLeft = index === 0
    ? rowLeft - COMPOSER.action - COMPOSER.gap - COMPOSER.action - COMPOSER.gap
    : rowLeft - COMPOSER.action - COMPOSER.gap;
  const fromLeft = index === 0 ? rowLeft + 8 : rowLeft + COMPOSER.action;
  const top = rowBottom - COMPOSER.actionBottom - COMPOSER.action;
  return {
    opacity: clamped,
    transform: [
      { translateX: finalLeft + (fromLeft - finalLeft) * (1 - clamped) },
      { translateY: top },
      { scale: 0.3 + 0.7 * clamped },
    ],
  };
}

// Exposed so the destination screen can reproduce the same boxes when it
// measures its dock (see ChatScreenView).
export const composerMorphMetrics = COMPOSER;

const styles = StyleSheet.create({
  overlay: {
    // Above the chat composer dock (zIndex/elevation 50) and the drawer layer.
    elevation: 100,
    zIndex: 100,
  },
  bar: {
    borderWidth: 1,
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    top: 0,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  droplet: {
    alignItems: 'center',
    backgroundColor: colors.pageWarm,
    borderColor: colors.outline,
    borderWidth: 1,
    justifyContent: 'center',
    left: 0,
    position: 'absolute',
    top: 0,
  },
  sendDroplet: {
    backgroundColor: colors.actionPrimary,
    borderColor: colors.actionPrimary,
  },
  text: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '600',
  },
  textMuted: {
    color: colors.placeholder,
    fontSize: 15,
    fontWeight: '500',
  },
  textBold: {
    fontSize: 20,
    fontWeight: '300',
  },
  textOnCoral: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
  },
});
