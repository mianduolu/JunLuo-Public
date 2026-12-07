import { useEffect, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { colors } from '../../theme/colors';
import { curve, idle, stagger } from '../../theme/motion';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const easeSoft = Easing.bezier(curve.soft[0], curve.soft[1], curve.soft[2], curve.soft[3]);

export type DrawPathSpec = {
  d: string;
  /** Path length in user units. Pass the measured length for even pen speed. */
  length?: number;
  color?: string;
  strokeWidth?: number;
};

type SharedProps = {
  delay?: number;
  index?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
};

type Props = SharedProps & {
  /** Real stroke drawing when paths are supplied. */
  paths?: DrawPathSpec[];
  width?: number;
  height?: number;
  /** Fallback content for filled artwork, which has no stroke to trace. */
  children?: ReactNode;
};

function DrawnPath({ path, progress }: { path: DrawPathSpec; progress: SharedValue<number> }) {
  const length = path.length ?? 1;
  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: length * (1 - progress.value),
  }));
  return (
    <AnimatedPath
      animatedProps={animatedProps}
      d={path.d}
      fill="none"
      stroke={path.color ?? colors.actionPrimary}
      strokeDasharray={[length, length]}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={path.strokeWidth ?? 2}
    />
  );
}

function PathDraw({ paths, delay, index, duration, width, height, style }: Props & { paths: DrawPathSpec[] }) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (reduceMotion) {
      progress.value = 1;
      return;
    }
    progress.value = 0;
    progress.value = withDelay(
      delay ?? (index ?? 0) * stagger.step,
      withTiming(1, { duration, easing: easeSoft }),
    );
  }, [delay, duration, index, progress, reduceMotion]);

  return (
    <Svg height={height} style={style} viewBox="0 0 100 100" width={width}>
      {paths.map((path, pathIndex) => (
        <DrawnPath key={pathIndex} path={path} progress={progress} />
      ))}
    </Svg>
  );
}

function FadeRise({ children, delay, index, duration, style }: Props) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (reduceMotion) {
      progress.value = 1;
      return;
    }
    progress.value = 0;
    progress.value = withDelay(
      delay ?? (index ?? 0) * stagger.step,
      withTiming(1, { duration, easing: easeSoft }),
    );
  }, [delay, duration, index, progress, reduceMotion]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: idle.drawRise * (1 - progress.value) }],
  }));

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}

/**
 * Path tracing via `strokeDasharray`/`strokeDashoffset` for line artwork.
 *
 * Vectorize produced filled paths only (no stroke), so every shipped mascot and
 * icon would render as an invisible empty path in draw mode. `DrawOn` therefore
 * accepts `paths` for real tracing and degrades to a 6dp fade-and-rise when it
 * receives filled children. Both modes run once, for 900-1400ms, and reduced
 * motion jumps to the final state without registering anything.
 */
export function DrawOn({ paths, children, ...shared }: Props) {
  const duration = shared.duration ?? idle.drawDuration;
  const width = shared.width ?? 100;
  const height = shared.height ?? 100;
  if (paths?.length) {
    return <PathDraw {...shared} duration={duration} height={height} paths={paths} width={width} />;
  }
  return <FadeRise {...shared} duration={duration}>{children}</FadeRise>;
}
