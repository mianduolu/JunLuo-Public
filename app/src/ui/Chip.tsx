import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText as Text } from '../components/AppText';
import { colors } from '../theme/colors';
import { readableOn } from '../theme/contrast';
import { radius, space, type as typeTokens } from '../theme/tokens';
import { tonePalette, type Tone } from './tone';

/** Selected fills are always coral, so the ink is resolved once per module. */
const SELECTED_INK = readableOn(colors.actionPrimary);

type Props = {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  tone?: Tone;
  style?: StyleProp<ViewStyle>;
  /** Defaults to the visible label. Override only when the visual text is shortened. */
  accessibilityLabel?: string;
};

/**
 * Pill chip. Selected = actionPrimary fill + readableOn ink; unselected = white
 * (or nightCard) + 1dp outline + text. The pressable target is 48dp while the
 * visual pill stays 36dp, so rows of chips remain compact but easy to tap.
 */
export function Chip({
  label,
  selected = false,
  onPress,
  disabled = false,
  tone = 'light',
  style,
  accessibilityLabel,
}: Props) {
  const palette = tonePalette(tone);
  const content = (
    <View
      style={[
        styles.pill,
        selected
          ? styles.pillSelected
          : { backgroundColor: palette.card, borderColor: palette.border },
        disabled
          ? { backgroundColor: palette.disabledSurface, borderColor: palette.border }
          : null,
      ]}
    >
      <Text
        numberOfLines={1}
        style={[
          styles.label,
          selected ? styles.labelSelected : { color: palette.text },
          disabled ? { color: palette.disabledText } : null,
        ]}
      >
        {label}
      </Text>
    </View>
  );

  if (!onPress) {
    return (
      <View style={style} accessibilityRole="text" accessibilityLabel={accessibilityLabel ?? label}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.hit, style, pressed && !disabled ? styles.pressed : null]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hit: {
    minHeight: 48,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  pill: {
    alignItems: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 36,
    paddingHorizontal: space.lg,
    paddingVertical: space.xs,
  },
  pillSelected: {
    backgroundColor: colors.actionPrimary,
    borderColor: colors.actionPrimary,
  },
  label: {
    ...typeTokens.label,
  },
  labelSelected: {
    color: SELECTED_INK,
  },
  pressed: {
    opacity: 0.86,
  },
});
