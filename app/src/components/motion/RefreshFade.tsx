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
};

/**
 * Cross-fade between two renders of the same slot (MOTION_DESIGN.md §2.8,
 * `REFRESH_CONTINUITY_PLAN.md` L1).
 *
 * The old tree is never unmounted first: it stays fully opaque underneath and
 * the new tree fades in on top, so the slot is never empty and there is no
 * brightness dip from two half-transparent layers over the page background.
 * When the new tree has landed the old one is dropped after `refresh.exit`.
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
}: CrossFadeProps) {
  const reduceMotion = useReducedMotion();
  const previous = useRef<ReactNode>(null);
  const mounted = useRef(false);
  const nextId = useRef(1);
  const [shownKey, setShownKey] = useState(contentKey);
  const [outgoing, setOutgoing] = useState<Layer[]>([]);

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
        />
      ))}
      <Animated.View
        key={`refresh-${shownKey}`}
        entering={animateIn ? enteringSoft(duration) : undefined}
        style={fill ? styles.fill : undefined}
      >
        {children}
      </Animated.View>
    </View>
  );
}

/** Old layer: kept opaque (it sits beneath the incoming one) until it is dropped. */
function RetainedLayer({
  fill,
  node,
  onDone,
  hold,
}: {
  fill: boolean;
  node: ReactNode;
  onDone: () => void;
  hold: number;
}) {
  const reduceMotion = useReducedMotion();
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (reduceMotion) {
      done.current();
      return;
    }
    const timer = setTimeout(() => done.current(), hold);
    return () => clearTimeout(timer);
  }, [hold, reduceMotion]);

  return (
    <View pointerEvents="none" style={fill ? styles.fill : styles.overlay}>
      {node}
    </View>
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
