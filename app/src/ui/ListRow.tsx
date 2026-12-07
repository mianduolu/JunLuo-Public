import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText as Text } from '../components/AppText';
import { colors } from '../theme/colors';
import { radius, space, type as typeTokens } from '../theme/tokens';
import { familyAccentColors, tonePalette, type FamilyAccent, type Tone } from './tone';

export type ListRowStatusTone = 'success' | 'warning' | 'info' | 'muted';

export type ListRowStatus = {
  label: string;
  tone?: ListRowStatusTone;
};

const STATUS_COLORS: Record<ListRowStatusTone, { surface: string; text: string }> = {
  success: { surface: colors.successSoft, text: colors.statusSuccessText },
  warning: { surface: colors.warningSoft, text: colors.statusWarningText },
  info: { surface: colors.infoSoft, text: colors.statusInfoText },
  // textSecondary is only 4.31:1 on this surface; body ink keeps the pill legible.
  muted: { surface: colors.statusMutedSurface, text: colors.text },
};

type Props = {
  title: string;
  subtitle?: string;
  status?: ListRowStatus;
  /** Show the trailing chevron. Defaults to true when the row is pressable. */
  showChevron?: boolean;
  /** 3dp family rail on the left. */
  accent?: FamilyAccent;
  /** Replaces the status/chevron slot entirely. */
  right?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  tone?: Tone;
  style?: StyleProp<ViewStyle>;
};

/**
 * One list row: optional family rail, title + subtitle, and a trailing status
 * pill / chevron. Pressable rows are 56dp tall; non-pressable rows read as data.
 */
export function ListRow({
  title,
  subtitle,
  status,
  onPress,
  showChevron = Boolean(onPress),
  accent,
  right,
  disabled = false,
  tone = 'light',
  style,
}: Props) {
  const palette = tonePalette(tone);
  const statusTone = status?.tone ?? 'muted';
  const statusColors = disabled
    ? STATUS_COLORS.muted
    : STATUS_COLORS[statusTone];

  const content = (
    <>
      {accent ? (
        <View style={[styles.accent, { backgroundColor: familyAccentColors[accent] }]} />
      ) : null}
      <View style={styles.copy}>
        <Text
          numberOfLines={1}
          style={[styles.title, { color: disabled ? palette.disabledText : palette.text }]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            numberOfLines={2}
            style={[styles.subtitle, { color: disabled ? palette.disabledText : palette.textSecondary }]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ?? (status ? (
        <View
          accessibilityLabel={`状态：${status.label}`}
          style={[styles.statusPill, { backgroundColor: statusColors.surface }]}
        >
          <Text style={[styles.statusText, { color: statusColors.text }]}>{status.label}</Text>
        </View>
      ) : showChevron ? (
        <Text style={[styles.chevron, { color: palette.chevron }]}>›</Text>
      ) : null)}
    </>
  );

  const surfaceStyle = {
    backgroundColor: disabled ? palette.disabledSurface : palette.card,
    borderColor: palette.border,
  };

  if (!onPress) {
    return <View style={[styles.row, surfaceStyle, style]}>{content}</View>;
  }

  return (
    <Pressable
      accessibilityLabel={subtitle ? `${title}，${subtitle}` : title}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        surfaceStyle,
        pressed && !disabled ? styles.pressed : null,
        style,
      ]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: 1,
    flexDirection: 'row',
    gap: space.md,
    minHeight: 56,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  accent: {
    borderRadius: radius.pill,
    height: space.xxxl,
    width: 3,
  },
  copy: {
    flex: 1,
    gap: space.xs,
    minWidth: 0,
  },
  title: {
    ...typeTokens.body,
    fontWeight: '600',
  },
  subtitle: {
    ...typeTokens.caption,
  },
  statusPill: {
    alignItems: 'center',
    borderRadius: radius.pill,
    justifyContent: 'center',
    minHeight: 24,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  statusText: {
    ...typeTokens.caption,
    fontWeight: '600',
  },
  chevron: {
    fontSize: 24,
    fontWeight: '500',
    lineHeight: 28,
  },
  pressed: {
    opacity: 0.86,
  },
});
