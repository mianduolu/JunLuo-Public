import { type PropsWithChildren, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';

import { useReduceMotion } from './MotionPreferences';

type Props = PropsWithChildren<{
  revision: string;
  animateOnMount?: boolean;
  enabled?: boolean;
  fromOpacity: number;
  fromX?: number;
  duration: number;
  style?: StyleProp<ViewStyle>;
}>;

export function MotionReveal({
  revision, animateOnMount = false, enabled = true, fromOpacity, fromX = 0, duration, style, children,
}: Props) {
  const reduceMotion = useReduceMotion();
  const canAnimate = enabled && !reduceMotion;
  const [progress] = useState(() => new Animated.Value(animateOnMount && canAnimate ? 0 : 1));
  const previous = useRef(animateOnMount ? undefined : revision);
  const motionStyle = useMemo(() => ({
    opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [fromOpacity, 1] }),
    ...(fromX ? { transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [fromX, 0] }) }] } : {}),
  }), [progress, fromOpacity, fromX]);

  useLayoutEffect(() => {
    const changed = previous.current !== revision;
    previous.current = revision;
    if (!changed || !canAnimate) {
      progress.setValue(1);
      return;
    }

    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [canAnimate, duration, progress, revision]);

  return <Animated.View style={[style, canAnimate && motionStyle]}>{children}</Animated.View>;
}
