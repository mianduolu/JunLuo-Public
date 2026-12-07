import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion } from 'react-native-reanimated';

import { idle } from '../../theme/motion';
import { SparkleMarks } from './SparkleField';
import { useIdleClock } from './useIdleClock';

type Props = {
  children: ReactNode;
  /** Sparkles around the mascot. Four to six reads as quiet; defaults to five. */
  count?: number;
  /** Peak breath scale. 1.02 is a barely-there inhale. */
  scaleTo?: number;
  /** Full breath cycle. Also drives the sparkle phases, so one timer powers both. */
  period?: number;
  /** Peak sparkle opacity. Keep <= 0.5 so empty states stay calm. */
  sparkleOpacity?: number;
  sparkleSize?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Empty-state scene: a mascot that breathes and a small field of low-opacity
 * sparkles, both derived from ONE `useIdleClock`. Pages that use this stay at a
 * single ambient driver, which is what the empty-state budget allows.
 *
 * Text-only empty states must not use this; they stay still on purpose.
 */
export function IdleEmptyScene({
  children,
  count = 5,
  scaleTo = 1.02,
  period = idle.breathPeriod,
  sparkleOpacity = 0.45,
  sparkleSize = 160,
  style,
}: Props) {
  const clock = useIdleClock({ period });
  const reduceMotion = useReducedMotion();
  const breathStyle = useAnimatedStyle(() => {
    const wave = reduceMotion ? 0 : 0.5 - 0.5 * Math.cos(clock.value * Math.PI * 2);
    return { transform: [{ scale: 1 + (scaleTo - 1) * wave }] };
  });

  return (
    <View style={[styles.scene, style]}>
      <View pointerEvents="none" style={styles.sparkles}>
        <SparkleMarks
          clock={clock}
          count={count}
          peakOpacity={sparkleOpacity}
          period={period}
          size={sparkleSize}
        />
      </View>
      <Animated.View style={breathStyle}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  scene: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  sparkles: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
