import { useEffect, type ReactNode } from 'react';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { curve, entrance, springSpec } from '../theme/motion';

type EntranceProps = {
  animate: boolean;
  children: ReactNode;
};

/**
 * A new assistant avatar arrives first: anticipation squash, spring stretch,
 * then a trailing rotation. Scale X/Y are complementary so volume is kept.
 */
export function ChatAvatarEntrance({ animate, waiting = false, children }: EntranceProps & { waiting?: boolean }) {
  const reduceMotion = useReducedMotion();
  const active = animate && !reduceMotion;
  const squash = useSharedValue(active ? 0.84 : 1);
  const lift = useSharedValue(active ? 10 : 0);
  const tilt = useSharedValue(active ? -14 : 0);
  const float = useSharedValue(0);

  useEffect(() => {
    if (!active) {
      squash.value = 1;
      lift.value = 0;
      tilt.value = 0;
      return;
    }
    const anticipation = { duration: entrance.anticipation, easing: Easing.out(Easing.quad) };
    squash.value = withSequence(withTiming(0.9, anticipation), withSpring(1, springSpec.avatar));
    lift.value = withSpring(0, springSpec.avatar);
    tilt.value = withSequence(withTiming(-14, anticipation), withSpring(0, springSpec.avatar));
  }, [active, squash, lift, tilt]);

  useEffect(() => {
    if (!waiting || reduceMotion) {
      float.value = withSpring(0, springSpec.snap);
      return;
    }
    float.value = withRepeat(
      withTiming(-2.5, { duration: 900, easing: Easing.bezier(...curve.soft) }),
      -1,
      true,
    );
    return () => { float.value = withSpring(0, springSpec.snap); };
  }, [waiting, reduceMotion, float]);

  const style = useAnimatedStyle(() => {
    const value = squash.value;
    return {
      transform: [
        { translateY: lift.value + float.value },
        { rotate: `${tilt.value}deg` },
        { scaleX: 2 - value },
        { scaleY: value },
      ],
    };
  });

  return <Animated.View style={style}>{children}</Animated.View>;
}

/** A new bubble pulls back briefly, then springs past its resting place and settles. */
export function ChatBubbleEntrance({ animate, role, children }: EntranceProps & { role: 'I' | 'you' }) {
  const reduceMotion = useReducedMotion();
  const active = animate && !reduceMotion;
  const presence = useSharedValue(active ? 0 : 1);
  const fade = useSharedValue(active ? 0 : 1);
  const direction = role === 'you' ? 1 : -1;

  useEffect(() => {
    if (!active) {
      presence.value = 1;
      fade.value = 1;
      return;
    }
    presence.value = withSequence(
      withTiming(-0.05, { duration: entrance.anticipation, easing: Easing.out(Easing.quad) }),
      withSpring(1, springSpec.bubble),
    );
    fade.value = withDelay(
      entrance.followerDelay,
      withTiming(1, { duration: entrance.fade, easing: Easing.bezier(...curve.soft) }),
    );
  }, [active, presence, fade]);

  const style = useAnimatedStyle(() => {
    const value = presence.value;
    return {
      opacity: fade.value,
      transform: [
        { translateX: (1 - value) * 12 * direction },
        { translateY: (1 - value) * 10 },
        { scale: 0.965 + 0.035 * value },
      ],
    };
  });

  return <Animated.View style={style}>{children}</Animated.View>;
}
