import { useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { colors } from '../theme/colors';
import { curve, splash } from '../theme/motion';
import { AppText as Text } from './AppText';

const easeSoft = Easing.bezier(curve.soft[0], curve.soft[1], curve.soft[2], curve.soft[3]);

type SegmentProps = {
  progress: SharedValue<number>;
  index: number;
  lane: number;
  size: number;
  phase: number;
  color: string;
};

/** One body joint. Amplitude grows toward the tail so the wave travels head to tail. */
function FishSegment({ progress, index, lane, size, phase, color }: SegmentProps) {
  const ratio = index / (splash.fishSegments - 1);
  const spacing = size * 0.55;
  const style = useAnimatedStyle(() => {
    const t = progress.value;
    const wave = Math.sin(t * Math.PI * 2 * splash.waveFrequency - index * splash.wavePhase + phase)
      * 26 * ratio;
    const x = -140 + t * 1360 - index * spacing;
    const joint = size * (1 - ratio * 0.66);
    return {
      width: joint,
      height: joint * 0.72,
      borderRadius: joint,
      backgroundColor: color,
      transform: [{ translateX: x }, { translateY: lane + wave }],
    };
  });
  return <Animated.View style={[styles.segment, style]} />;
}

type FishProps = {
  lane: number;
  size: number;
  direction: 1 | -1;
  phase: number;
  delay: number;
  color: string;
};

function Fish({ lane, size, direction, phase, delay, color }: FishProps) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      progress.value = 0.5;
      return;
    }
    progress.value = withDelay(
      delay,
      withRepeat(withTiming(1, { duration: splash.fishPeriod, easing: easeSoft }), -1, true),
    );
  }, [delay, phase, progress, reduceMotion]);

  const tailStyle = useAnimatedStyle(() => {
    const t = progress.value;
    const bend = Math.sin(t * Math.PI * 2 * splash.waveFrequency + phase) * 24;
    const wave = Math.sin(t * Math.PI * 2 * splash.waveFrequency - (splash.fishSegments - 1) * splash.wavePhase + phase) * 26;
    return {
      transform: [
        { translateX: -140 + t * 1360 - splash.fishSegments * size * 0.55 },
        { translateY: lane + wave },
        { rotate: `${bend}deg` },
      ],
    };
  });

  return (
    <Animated.View style={[styles.fish, { transform: [{ scaleX: direction }] }]}>
      {Array.from({ length: splash.fishSegments }, (_, index) => (
        <FishSegment
          key={index}
          color={color}
          index={index}
          lane={lane}
          phase={phase}
          progress={progress}
          size={size}
        />
      ))}
      <Animated.View style={[styles.tail, { borderRightColor: color }, tailStyle]} />
    </Animated.View>
  );
}

type DriftProps = { progress: SharedValue<number>; offset: number; x: number; height: number; size: number };

function Bubble({ progress, offset, x, height, size }: DriftProps) {
  const style = useAnimatedStyle(() => {
    const t = (progress.value * 1.4 + offset) % 1;
    return {
      width: size,
      height: size,
      borderRadius: size,
      opacity: 0.16 + 0.3 * (1 - t),
      transform: [
        { translateX: x + Math.sin(t * Math.PI * 2 + offset * 5) * 12 },
        { translateY: height * (0.92 - t * 0.9) },
      ],
    };
  });
  return <Animated.View style={[styles.bubble, style]} />;
}

function Mote({ progress, offset, x, height, size }: DriftProps) {
  const style = useAnimatedStyle(() => ({
    width: size,
    height: size,
    borderRadius: size,
    opacity: 0.2 + 0.18 * Math.sin(progress.value * Math.PI * 2 * 2 + offset * 7),
    transform: [
      { translateX: x + Math.cos(progress.value * Math.PI * 2 + offset * 3) * 18 },
      { translateY: height * (0.12 + offset * 0.75) + Math.sin(progress.value * Math.PI * 2 + offset * 4) * 9 },
    ],
  }));
  return <Animated.View style={[styles.bubble, style]} />;
}

export type StartupSplashProps = {
  visible: boolean;
  onFinished: () => void;
};

/** Procedural-fish inspired warm-up layer shown while the app restores its state. */
export function StartupSplash({ visible, onFinished }: StartupSplashProps) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const ambient = useSharedValue(0);
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      ambient.value = 0.5;
      return;
    }
    ambient.value = withRepeat(
      withTiming(1, { duration: splash.fishPeriod * 1.4, easing: easeSoft }),
      -1,
      true,
    );
  }, [ambient, reduceMotion]);

  useEffect(() => {
    if (visible) return;
    opacity.value = withTiming(
      0,
      { duration: reduceMotion ? 1 : splash.fadeOutMs, easing: easeSoft },
      (finished) => { if (finished) runOnJS(onFinished)(); },
    );
  }, [onFinished, opacity, reduceMotion, visible]);

  const rootStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      pointerEvents={visible ? 'auto' : 'none'}
      style={[styles.root, rootStyle, { backgroundColor: colors.nightDeep }]}
    >
      <Fish color={colors.actionPrimary} delay={0} direction={1} lane={height * 0.3} phase={0} size={38} />
      <Fish color={colors.secondary} delay={380} direction={-1} lane={height * 0.46} phase={1.4} size={30} />
      <Fish color={colors.primarySoft} delay={760} direction={1} lane={height * 0.62} phase={2.8} size={44} />
      <Fish color={colors.mint} delay={1140} direction={-1} lane={height * 0.74} phase={4.1} size={24} />
      {Array.from({ length: 9 }, (_, index) => (
        <Bubble
          key={`b${index}`}
          height={height}
          offset={index * 0.11}
          progress={ambient}
          size={5 + (index % 3) * 3}
          x={(index * 137) % width}
        />
      ))}
      {Array.from({ length: 14 }, (_, index) => (
        <Mote
          key={`m${index}`}
          height={height}
          offset={(index + 1) / 15}
          progress={ambient}
          size={2 + (index % 2)}
          x={(index * 97) % width}
        />
      ))}
      <Text style={styles.caption}>白云正在醒来…</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
  },
  fish: {
    ...StyleSheet.absoluteFillObject,
  },
  segment: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  tail: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    borderTopWidth: 9,
    borderBottomWidth: 9,
    borderRightWidth: 17,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
  },
  bubble: {
    position: 'absolute',
    left: 0,
    top: 0,
    backgroundColor: '#BDE2FF',
  },
  caption: {
    position: 'absolute',
    bottom: 72,
    color: 'rgba(255,255,255,0.72)',
    fontSize: 14,
    letterSpacing: 1,
  },
});
