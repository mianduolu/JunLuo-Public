import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion } from 'react-native-reanimated';

import { idle } from '../../theme/motion';
import { idlePhase, useIdleClock } from './useIdleClock';

type Props = {
  children: ReactNode;
  delay?: number;
  index?: number;
  /** Peak rotation in degrees. +-1.6 by default. */
  degrees?: number;
  period?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Gentle side-to-side tilt: +-1.6 degrees over 3000ms, phased per `index`.
 * Use on a single glyph (ear, wing, icon), never on a whole card of text.
 */
export function Wobble({
  children,
  delay,
  index = 0,
  degrees = idle.wobbleDegrees,
  period = idle.wobblePeriod,
  style,
}: Props) {
  const clock = useIdleClock({ period, delay, index });
  const phase = idlePhase(index, period);
  const reduceMotion = useReducedMotion();
  const animatedStyle = useAnimatedStyle(() => {
    const wave = reduceMotion ? 0 : Math.sin((clock.value + phase) * Math.PI * 2);
    return { transform: [{ rotate: `${wave * degrees}deg` }] };
  });

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}
