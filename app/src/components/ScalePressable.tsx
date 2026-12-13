import { PropsWithChildren, useLayoutEffect, useState } from 'react';
import { Animated, Pressable, PressableProps, StyleProp, StyleSheet, ViewStyle } from 'react-native';

import { useReduceMotion } from './MotionPreferences';

type Props = PropsWithChildren<
  Omit<PressableProps, 'style'> & {
    style?: StyleProp<ViewStyle>;
    pressedScale?: number;
  }
>;

export function ScalePressable({ children, style, pressedScale = 0.97, onPressIn, onPressOut, ...props }: Props) {
  const reduceMotion = useReduceMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useLayoutEffect(() => {
    if (reduceMotion) scale.setValue(1);
    return () => scale.stopAnimation();
  }, [reduceMotion, scale]);

  function animate(toValue: number) {
    if (reduceMotion) return;
    Animated.spring(scale, {
      toValue,
      stiffness: 420,
      damping: 26,
      mass: 0.6,
      useNativeDriver: true,
      isInteraction: false,
    }).start();
  }

  return (
    <Pressable
      {...props}
      style={reduceMotion ? ({ pressed }) => pressed && styles.quietPressed : undefined}
      onPressIn={(event) => {
        animate(pressedScale);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        animate(1);
        onPressOut?.(event);
      }}
    >
      <Animated.View style={[style, !reduceMotion && { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  quietPressed: { opacity: 0.84 },
});
