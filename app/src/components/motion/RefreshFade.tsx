import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { curve, refresh } from '../../theme/motion';

const easeSoft = Easing.bezier(curve.soft[0], curve.soft[1], curve.soft[2], curve.soft[3]);

function enteringSoft(duration: number) {
  return FadeIn.duration(duration).easing(easeSoft);
}

/**
 * Incoming layer for `separate`: fades in while dropping from `rise` below its
 * resting position. The transform ends at 0 so the final layout is identical to
 * the layer it replaced (no permanent offset).
 */
function enteringSeparate(duration: number, rise: number) {
  return () => {
    'worklet';
    // Build the easing on the UI thread: a captured `Easing` factory is not
    // shareable, while `curve.soft` is a plain numeric tuple.
    const easing = Easing.bezier(curve.soft[0], curve.soft[1], curve.soft[2], curve.soft[3]);
    return {
      initialValues: {
        opacity: 0,
        transform: [{ translateY: rise }],
      },
      animations: {
        opacity: withTiming(1, { duration, easing }),
        transform: [{ translateY: withTiming(0, { duration, easing }) }],
      },
    };
  };
}

/** Resolve the opt-in vertical travel; 0 keeps the legacy stacked cross-fade. */
function resolveRise(separate: boolean | { rise: number } | undefined): number {
  if (!separate) return 0;
  return separate === true ? refresh.textRise : separate.rise;
}

type Layer = { id: number; node: ReactNode };

type CrossFadeProps = {
  children: ReactNode;
  /**
   * Identity of the visible content. Change it whenever `children` changes:
   * the previous tree stays mounted underneath while the new one fades in.
   * Do not pass a value that changes on every render (it would never settle).
   */
  contentKey: string | number;
  style?: StyleProp<ViewStyle>;
  /** Fill the parent box; every layer is absolutely positioned. */
  fill?: boolean;
  /** Incoming fade duration. Defaults to `refresh.crossfade`. */
  duration?: number;
  /** How long the old layer is kept after the new one has landed. */
  tail?: number;
  /**
   * Text-only opt-in: the old content fades out while rising by `rise` dp and
   * the new content fades in from `rise` dp below, so two strings in the same
   * slot never print on top of each other. `true` uses `refresh.textRise`.
   *
   * Default off: card and sky cross-fades rely on the old layer staying opaque
   * underneath, which keeps the slot from dimming or leaving a gap.
   */
  separate?: boolean | { rise: number };
};

/**
 * Cross-fade between two renders of the same slot (MOTION_DESIGN.md §2.9,
 * `REFRESH_CONTINUITY_PLAN.md` L1).
 *
 * The old tree is never unmounted first: it stays fully opaque underneath and
 * the new tree fades in on top, so the slot is never empty and there is no
 * brightness dip from two half-transparent layers over the page background.
 * When the new tree has landed the old one is dropped after `refresh.exit`.
 *
 * Text cannot overlap like that: glyphs of the old and new string would print
 * on the same pixels for the whole fade. `separate` switches that slot to a
 * vertical hand-off (old rises out while fading, new drops in from below) and
 * still lands on the exact same layout.
 *
 * Reduced motion drops the old tree immediately and mounts the new one without
 * an entrance, so no intermediate frame is produced.
 */
export function CrossFade({
  children,
  contentKey,
  style,
  fill = false,
  duration = refresh.crossfade,
  tail = refresh.exit,
  separate = false,
}: CrossFadeProps) {
  const reduceMotion = useReducedMotion();
  const previous = useRef<ReactNode>(null);
  const mounted = useRef(false);
  const nextId = useRef(1);
  const [shownKey, setShownKey] = useState(contentKey);
  const [outgoing, setOutgoing] = useState<Layer[]>([]);
  const rise = resolveRise(separate);

  // Adjust state during render so the old tree is captured before this commit
  // paints; an effect would run one frame late and flash the new content.
  if (shownKey !== contentKey) {
    const snapshot = previous.current;
    setShownKey(contentKey);
    if (reduceMotion || snapshot === null) {
      setOutgoing([]);
    } else {
      const id = nextId.current++;
      setOutgoing(current => [...current, { id, node: snapshot }].slice(-3));
    }
  }
  previous.current = children;

  useEffect(() => {
    mounted.current = true;
  }, []);

  const drop = (id: number) => setOutgoing(current => current.filter(layer => layer.id !== id));
  const animateIn = mounted.current && !reduceMotion;

  return (
    <View style={style}>
      {outgoing.map(layer => (
        <RetainedLayer
          key={layer.id}
          fill={fill}
          node={layer.node}
          onDone={() => drop(layer.id)}
          hold={duration + tail}
          duration={duration}
          rise={rise}
        />
      ))}
      <Animated.View
        key={`refresh-${shownKey}`}
        entering={
          animateIn
            ? rise > 0
              ? enteringSeparate(duration, rise)
              : enteringSoft(duration)
            : undefined
        }
        style={fill ? styles.fill : undefined}
      >
        {children}
      </Animated.View>
    </View>
  );
}

/**
 * Old layer: kept opaque (it sits beneath the incoming one) until it is dropped.
 * With `rise > 0` it also fades out while travelling up, so it clears the
 * incoming layer's resting position instead of printing over it.
 */
function RetainedLayer({
  fill,
  node,
  onDone,
  hold,
  duration,
  rise,
}: {
  fill: boolean;
  node: ReactNode;
  onDone: () => void;
  hold: number;
  duration: number;
  rise: number;
}) {
  const reduceMotion = useReducedMotion();
  const done = useRef(onDone);
  done.current = onDone;
  const fade = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      done.current();
      return;
    }
    if (rise > 0) {
      fade.value = withTiming(0, { duration, easing: easeSoft });
    }
    const timer = setTimeout(() => done.current(), hold);
    return () => clearTimeout(timer);
  }, [duration, hold, reduceMotion, rise, fade]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: [{ translateY: rise > 0 ? -rise * (1 - fade.value) : 0 }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[fill ? styles.fill : styles.overlay, rise > 0 ? animatedStyle : null]}
    >
      {node}
    </Animated.View>
  );
}

type RefreshRevealProps = {
  /** True once the first read has produced content. Sticky: later refreshes keep it. */
  ready: boolean;
  /** First-load placeholder. Only shown before the first reveal. */
  placeholder: ReactNode;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Placeholder dissolve duration. Defaults to `refresh.crossfade`. */
  dissolve?: number;
};

/**
 * First-load gate with a dissolve, for `loading -> ready` screens
 * (`REFRESH_CONTINUITY_PLAN.md` L1-2).
 *
 * The content is mounted at full opacity underneath; the placeholder then
 * dissolves on top of it, so no frame shows an empty page and a later refresh
 * never returns to the placeholder (sticky by design).
 */
export function RefreshReveal({
  ready,
  placeholder,
  children,
  style,
  dissolve = refresh.crossfade,
}: RefreshRevealProps) {
  const reduceMotion = useReducedMotion();
  const [phase, setPhase] = useState<'loading' | 'dissolving' | 'ready'>(
    ready ? 'ready' : 'loading',
  );

  if (ready && phase === 'loading') {
    setPhase(reduceMotion ? 'ready' : 'dissolving');
  }

  useEffect(() => {
    if (phase !== 'dissolving') return;
    const timer = setTimeout(() => setPhase('ready'), dissolve);
    return () => clearTimeout(timer);
  }, [dissolve, phase]);

  if (phase === 'loading') {
    return <View style={style}>{placeholder}</View>;
  }

  return (
    <View style={style}>
      {children}
      {phase === 'dissolving' ? (
        <DissolveLayer dissolve={dissolve} node={placeholder} onDone={() => setPhase('ready')} />
      ) : null}
    </View>
  );
}

function DissolveLayer({
  dissolve,
  node,
  onDone,
}: {
  dissolve: number;
  node: ReactNode;
  onDone: () => void;
}) {
  const progress = useSharedValue(1);
  const done = useRef(onDone);
  done.current = onDone;
  const callback = () => done.current();

  useEffect(() => {
    progress.value = withTiming(0, { duration: dissolve, easing: easeSoft }, (finished) => {
      if (finished) runOnJS(callback)();
    });
    // One-shot on mount; `dissolve` is fixed for the lifetime of this layer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: progress.value }));

  return (
    <Animated.View pointerEvents="none" style={[styles.overlay, animatedStyle]}>
      {node}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: {
    ...StyleSheet.absoluteFillObject,
  },
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
  },
});
