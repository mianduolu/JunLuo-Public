import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion } from 'react-native-reanimated';

import { idle } from '../../theme/motion';
import { useIdleClock } from './useIdleClock';

type Props = {
  children: ReactNode;
  /** Defaults to `index * stagger.step`, so neighbours never rise together. */
  delay?: number;
  index?: number;
  amplitude?: number;
  period?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Slow vertical drift: +-4dp on a 4200ms round trip, `curve.soft`, using
 * `withRepeat(withTiming(...), -1, true)`. The mapping is linear, so the turn at
 * each end happens exactly where the eased timing has zero velocity.
 * Pass `index` to offset the phase.
 */
export function SoftFloat({
  children,
  delay,
  index = 0,
  amplitude = idle.floatAmplitude,
  period = idle.floatPeriod,
  style,
}: Props) {
  const clock = useIdleClock({ period, delay, index, reverse: true });
  const reduceMotion = useReducedMotion();
  const animatedStyle = useAnimatedStyle(() => {
    const wave = reduceMotion ? 0 : 1 - 2 * clock.value;
    return { transform: [{ translateY: wave * amplitude }] };
  });

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}
