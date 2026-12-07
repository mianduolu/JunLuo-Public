import { type PropsWithChildren } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';

import { idle, springSpec } from '../../theme/motion';

type Props = PropsWithChildren<
  PressableProps & {
    style?: StyleProp<ViewStyle>;
    /** Resting scale for the short axis on press. Volume is conserved. */
    pressedScale?: number;
  }
>;

/**
 * Volume-preserving press squash: scaleY shrinks to `pressedScale`, scaleX grows
 * by the same amount (scaleX + scaleY === 2 * 1), so the element never looks like
 * it lost mass. Driven by `springSpec.snap`, i.e. 320ms / dampingRatio 0.9.
 *
 * This is a press response, not a loop: it never registers `withRepeat`, and
 * reduced motion snaps straight to the resting transform.
 */
export function Squash({
  children,
  style,
  pressedScale = idle.squashScale,
  onPressIn,
  onPressOut,
  ...props
}: Props) {
  const reduceMotion = useReducedMotion();
  const pressed = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => {
    const shortSide = 1 - (1 - pressedScale) * pressed.value;
    return {
      transform: [
        // Complementary axes keep the area (and therefore the visual weight).
        { scaleX: 2 - shortSide },
        { scaleY: shortSide },
      ],
    };
  });

  const settle = (value: number) => {
    pressed.value = reduceMotion ? value : withSpring(value, springSpec.snap);
  };

  return (
    <Pressable
      {...props}
      onPressIn={(event) => {
        settle(1);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        settle(0);
        onPressOut?.(event);
      }}
    >
      <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>
    </Pressable>
  );
}
