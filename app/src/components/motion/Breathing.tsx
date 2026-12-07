import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion } from 'react-native-reanimated';

import { idle } from '../../theme/motion';
import { idlePhase, useIdleClock } from './useIdleClock';

type Props = {
  children: ReactNode;
  delay?: number;
  index?: number;
  /** Peak scale at the top of the breath. 1 -> 1.025 by default. */
  scaleTo?: number;
  period?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Slow inhale/exhale: 1 -> 1.025 -> 1 over 3600ms, `curve.soft`. The cosine
 * mapping keeps both ends at rest, so the loop seam is invisible.
 */
export function Breathing({
  children,
  delay,
  index = 0,
  scaleTo = idle.breathScale,
  period = idle.breathPeriod,
  style,
}: Props) {
  const clock = useIdleClock({ period, delay, index });
  const phase = idlePhase(index, period);
  const reduceMotion = useReducedMotion();
  const animatedStyle = useAnimatedStyle(() => {
    const wave = reduceMotion ? 0 : 0.5 - 0.5 * Math.cos((clock.value + phase) * Math.PI * 2);
    return { transform: [{ scale: 1 + (scaleTo - 1) * wave }] };
  });

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}
