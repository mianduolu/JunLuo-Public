import { StyleSheet, Switch, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText as Text } from '../components/AppText';
import { colors } from '../theme/colors';
import { space, type as typeTokens } from '../theme/tokens';
import { tonePalette, type Tone } from './tone';

type Props = {
  value: boolean;
  onValueChange: (value: boolean) => void;
  /** Visible label and accessible name when `showLabel` is true. */
  label: string;
  description?: string;
  showLabel?: boolean;
  disabled?: boolean;
  tone?: Tone;
  style?: StyleProp<ViewStyle>;
};

/**
 * One switch for the whole app. The native Switch keeps platform behaviour;
 * only its colours are unified: on = actionSuccess, off = #D8DEE5 (disabledBorder),
 * thumb = white. A labelled row is 48dp tall.
 */
export function Toggle({
  value,
  onValueChange,
  label,
  description,
  showLabel = true,
  disabled = false,
  tone = 'light',
  style,
}: Props) {
  const palette = tonePalette(tone);
  const switchNode = (
    <Switch
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      ios_backgroundColor={palette.toggleOff}
      onValueChange={onValueChange}
      thumbColor={colors.actionSurface}
      trackColor={{ false: palette.toggleOff, true: colors.actionSuccess }}
      value={value}
    />
  );

  if (!showLabel) {
    return <View style={style}>{switchNode}</View>;
  }

  return (
    <View style={[styles.row, style]}>
      <View style={styles.copy}>
        <Text style={[styles.label, { color: disabled ? palette.disabledText : palette.text }]}>{label}</Text>
        {description ? (
          <Text style={[styles.description, { color: disabled ? palette.disabledText : palette.textSecondary }]}>
            {description}
          </Text>
        ) : null}
      </View>
      {switchNode}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.md,
    minHeight: 48,
  },
  copy: {
    flex: 1,
    gap: space.xs,
    paddingVertical: space.sm,
  },
  label: {
    ...typeTokens.body,
    fontWeight: '600',
  },
  description: {
    ...typeTokens.caption,
  },
});
