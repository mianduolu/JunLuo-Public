import { useEffect } from 'react';
import {
  cancelAnimation,
  Easing,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { curve, idle, stagger } from '../../theme/motion';

const easeSoft = Easing.bezier(curve.soft[0], curve.soft[1], curve.soft[2], curve.soft[3]);

export type IdleClockOptions = {
  /** Full cycle in ms. Must stay >= 2500ms for ambient motion. */
  period?: number;
  /** Start delay in ms. Defaults to `index * stagger.step` so phases never sync. */
  delay?: number;
  index?: number;
  /** Run forward then back. Use with a linear mapping so the turn is seamless. */
  reverse?: boolean;
};

/**
 * One looping 0 -> 1 clock for a whole scene.
 *
 * Derived `useAnimatedStyle`/`useAnimatedProps` read this value and add their own
 * phase, so nine floating icons still cost one animation driver. Reduced motion
 * leaves the clock at 0 and never registers the repeat.
 *
 * The repeat can run forward only (default, consumers map a full sine) or
 * forward-and-back (`reverse`, consumers map linearly). A forward sine loops
 * without a velocity seam; a reverse linear ramp turns only at the eased ends.
 */
export function useIdleClock({
  period = idle.floatPeriod,
  delay,
  index = 0,
  reverse = false,
}: IdleClockOptions = {}): SharedValue<number> {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(progress);
    if (reduceMotion) {
      progress.value = 0;
      return;
    }
    const startDelay = delay ?? index * stagger.step;
    progress.value = 0;
    progress.value = withDelay(
      startDelay,
      withRepeat(
        withTiming(1, { duration: period, easing: easeSoft }),
        -1,
        reverse,
      ),
    );
    return () => cancelAnimation(progress);
  }, [delay, index, period, progress, reduceMotion, reverse]);

  return progress;
}

/** Offset in 0..1 used by consumers to de-sync elements sharing one clock. */
export function idlePhase(index: number, period: number = idle.floatPeriod) {
  return (index * stagger.step) / period;
}
