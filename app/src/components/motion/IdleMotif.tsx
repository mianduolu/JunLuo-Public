import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, type SharedValue } from 'react-native-reanimated';

import { idle } from '../../theme/motion';
import { idlePhase } from './useIdleClock';

type Props = {
  /** Shared scene clock from `useIdleClock`; this component never starts a loop. */
  clock: SharedValue<number>;
  children: ReactNode;
  index?: number;
  period?: number;
  /** Vertical travel in dp. Keep at 0 when only rotation is wanted. */
  translateY?: number;
  /** Rotation in degrees. Keep at 0 for container-level drift. */
  rotateDeg?: number;
  /**
   * Peak scale, e.g. 1.02 for a slow breath. Kept separate from `translateY`
   * so one shared clock can drive drift and breathing without a second timer.
   */
  scaleTo?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Derives one element's share of a shared idle clock. Dozens of these can share
 * one driver; each gets its own phase from `index * stagger.step`.
 */
export function IdleMotif({
  clock,
  children,
  index = 0,
  period = idle.floatPeriod,
  translateY = 0,
  rotateDeg = 0,
  scaleTo,
  style,
}: Props) {
  const phase = idlePhase(index, period);
  const reduceMotion = useReducedMotion();
  const animatedStyle = useAnimatedStyle(() => {
    const wave = reduceMotion ? 0 : Math.sin((clock.value + phase) * Math.PI * 2);
    // A breath reads as 1 -> scaleTo -> 1, so it uses the raised cosine instead
    // of the sine used by drift and tilt.
    const breath = reduceMotion ? 0 : 0.5 - 0.5 * Math.cos((clock.value + phase) * Math.PI * 2);
    const scale = scaleTo === undefined ? undefined : 1 + (scaleTo - 1) * breath;
    return {
      transform: [
        { translateY: wave * translateY },
        { rotate: `${wave * rotateDeg}deg` },
        ...(scale === undefined ? [] : [{ scale }]),
      ],
    };
  });

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}
