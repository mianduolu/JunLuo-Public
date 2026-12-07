import { useMemo } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedProps, useReducedMotion, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { colors } from '../../theme/colors';
import { idle } from '../../theme/motion';
import { useIdleClock } from './useIdleClock';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const STAR_PATH =
  'M0,-5 L1.2,-1.6 L5,-1.6 L2,0.8 L3.1,4.8 L0,2.4 L-3.1,4.8 L-2,0.8 L-5,-1.6 L-1.2,-1.6 Z';
const HEART_PATH =
  'M0,4.4 C-6.4,0.4 -6.2,-4.2 -3,-5.2 C-1.4,-5.7 -0.4,-4.1 0,-3.2 C0.4,-4.1 1.4,-5.7 3,-5.2 C6.2,-4.2 6.4,0.4 0,4.4 Z';

type Spark = {
  x: number;
  y: number;
  scale: number;
  delay: number;
  heart: boolean;
  tint: string;
};

type SparkleProps = {
  clock: SharedValue<number>;
  period: number;
  spark: Spark;
};

function Sparkle({ clock, period, spark }: SparkleProps) {
  const reduceMotion = useReducedMotion();
  const animatedProps = useAnimatedProps(() => {
    if (reduceMotion) return { opacity: 1 };
    const phase = spark.delay / period;
    const wave = 0.5 + 0.5 * Math.sin((clock.value + phase) * Math.PI * 2);
    return { opacity: 0.18 + 0.82 * wave };
  });

  return (
    <AnimatedPath
      animatedProps={animatedProps}
      d={spark.heart ? HEART_PATH : STAR_PATH}
      fill={spark.tint}
      transform={`translate(${spark.x} ${spark.y}) scale(${spark.scale})`}
    />
  );
}

type Props = {
  /** Clamped to 6..12; defaults to 8. */
  count?: number;
  size?: number;
  period?: number;
  delay?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Six to twelve SVG stars/hearts that twinkle on one shared clock. Each spark
 * gets a 300-900ms phase offset, but only the single `useIdleClock` timer runs,
 * which keeps the scene within the loop budget.
 */
export function SparkleField({
  count = 8,
  size = 220,
  period = idle.sparklePeriod,
  delay = 0,
  style,
}: Props) {
  const clock = useIdleClock({ period, delay });
  const bounded = Math.min(idle.sparkleCountMax, Math.max(idle.sparkleCountMin, count));
  const sparks = useMemo(() => {
    const spread = idle.sparkleDelayMax - idle.sparkleDelayMin;
    return Array.from({ length: bounded }, (_, index): Spark => {
      // Golden-angle scatter keeps positions stable across renders.
      const angle = index * 2.399963;
      const radius = 0.18 + 0.36 * (((index * 37) % 100) / 100);
      return {
        x: 50 + Math.cos(angle) * radius * 100,
        y: 50 + Math.sin(angle) * radius * 100,
        scale: 0.55 + 0.55 * (((index * 53) % 100) / 100),
        delay: idle.sparkleDelayMin + (spread * index) / Math.max(1, bounded - 1),
        heart: index % 3 === 1,
        tint: index % 2 === 0 ? colors.actionPrimary : colors.lemon,
      };
    });
  }, [bounded]);

  return (
    <Svg height={size} style={style} viewBox="0 0 100 100" width={size}>
      {sparks.map((spark, index) => (
        <Sparkle clock={clock} key={index} period={period} spark={spark} />
      ))}
    </Svg>
  );
}
