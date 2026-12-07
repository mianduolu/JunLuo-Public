import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { AppText as Text } from '../components/AppText';
import { colors } from '../theme/colors';
import { readableOn } from '../theme/contrast';
import { springSpec } from '../theme/motion';
import { radius, space, type as typeTokens } from '../theme/tokens';
import { tonePalette, type Tone } from './tone';

const SELECTED_INK = readableOn(colors.actionPrimary);

export type SegmentOption<T extends string> = {
  value: T;
  label: string;
  disabled?: boolean;
};

type Props<T extends string> = {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Accessible name for the group. */
  label: string;
  tone?: Tone;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * Segmented control with a single sliding coral block. The indicator uses
 * `springSpec.snap`; reduced motion jumps straight to the new slot.
 */
export function Segment<T extends string>({
  options,
  value,
  onChange,
  label,
  tone = 'light',
  disabled = false,
  style,
}: Props<T>) {
  const palette = tonePalette(tone);
  const reduceMotion = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const foundIndex = options.findIndex((option) => option.value === value);
  const activeIndex = foundIndex >= 0 ? foundIndex : 0;
  const progress = useSharedValue(activeIndex);
  const firstRender = useRef(true);

  const itemWidth = trackWidth > 0 && options.length > 0
    ? (trackWidth - space.xs * 2) / options.length
    : 0;

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      progress.value = activeIndex;
      return;
    }
    progress.value = reduceMotion ? activeIndex : withSpring(activeIndex, springSpec.snap);
  }, [activeIndex, progress, reduceMotion]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * itemWidth }],
  }));

  const handleLayout = (event: LayoutChangeEvent) => {
    setTrackWidth(event.nativeEvent.layout.width);
  };

  return (
    <View
      accessibilityLabel={label}
      onLayout={handleLayout}
      style={[styles.track, { backgroundColor: palette.track }, style]}
    >
      {trackWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.indicator, { width: itemWidth }, indicatorStyle]}
        />
      ) : null}
      {options.map((option) => {
        const selected = option.value === value;
        const optionDisabled = disabled || option.disabled === true;
        return (
          <Pressable
            accessibilityLabel={option.label}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected, disabled: optionDisabled }}
            disabled={optionDisabled}
            key={option.value}
            onPress={() => {
              if (!optionDisabled && option.value !== value) onChange(option.value);
            }}
            style={[styles.item, { width: itemWidth || undefined }]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.itemLabel,
                selected ? styles.itemLabelSelected : { color: optionDisabled ? palette.disabledText : palette.text },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    alignItems: 'center',
    borderRadius: radius.pill,
    flexDirection: 'row',
    padding: space.xs,
  },
  indicator: {
    backgroundColor: colors.actionPrimary,
    borderRadius: radius.pill,
    bottom: space.xs,
    left: space.xs,
    position: 'absolute',
    top: space.xs,
  },
  item: {
    alignItems: 'center',
    flexGrow: 1,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: space.sm,
  },
  itemLabel: {
    ...typeTokens.label,
    textAlign: 'center',
  },
  itemLabelSelected: {
    color: SELECTED_INK,
  },
});
