import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText as Text } from './AppText';
import { colors } from '../theme/colors';
import { readableOn } from '../theme/contrast';
import { radius, space, type as typeTokens } from '../theme/tokens';

type Props = {
  title: string;
  subtitle?: string;
  variant?: 'back' | 'menu' | 'close' | 'none';
  actionLabel?: string;
  onAction?: () => void;
  onNavigateBack?: () => void;
  actionTone?: 'primary' | 'info' | 'quiet';
  tone?: 'light' | 'dark';
  actionSlot?: ReactNode;
};

/**
 * Shared secondary-screen header. Unifies the 48dp leading control, title
 * baseline, optional subtitle and trailing action across sub screens.
 * Dark/immersive surfaces pass tone="dark".
 */
export function AppHeader({
  title,
  subtitle,
  variant = 'back',
  actionLabel,
  onAction,
  onNavigateBack,
  actionTone = 'primary',
  tone = 'light',
  actionSlot,
}: Props) {
  const insets = useSafeAreaInsets();
  const dark = tone === 'dark';
  const glyph = variant === 'back' ? '‹' : variant === 'menu' ? '☰' : variant === 'close' ? '×' : null;
  const leading = glyph ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={variant === 'back' ? '返回' : variant === 'menu' ? '打开功能栏' : '关闭'}
      hitSlop={8}
      onPress={onNavigateBack}
      style={[
        styles.leading,
        dark ? styles.leadingDark : styles.leadingLight,
      ]}
    >
      <Text style={[styles.glyph, dark ? styles.glyphDark : null]}>{glyph}</Text>
    </Pressable>
  ) : <View style={styles.leading} />;

  return (
    <View style={[styles.header, dark ? styles.headerDark : null, { paddingTop: insets.top }]}>
      {leading}
      <View style={styles.titles}>
        <Text style={[styles.title, dark ? styles.titleDark : null]} numberOfLines={1}>{title}</Text>
        {subtitle ? (
          <Text style={[styles.subtitle, dark ? styles.subtitleDark : null]} numberOfLines={1}>{subtitle}</Text>
        ) : null}
      </View>
      {actionSlot ? actionSlot : actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          hitSlop={8}
          style={[
            styles.action,
            actionTone === 'info' ? styles.actionInfo : actionTone === 'quiet' ? styles.actionQuiet : styles.actionPrimary,
          ]}
        >
          <Text style={[styles.actionText, actionTone === 'quiet' ? styles.actionTextQuiet : actionTone === 'info' ? styles.actionTextInfo : null]}>{actionLabel}</Text>
        </Pressable>
      ) : <View style={styles.actionSpacer} />}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginBottom: space.lg,
  },
  headerDark: {},
  leading: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  leadingLight: {
    backgroundColor: colors.surfaceStrong,
    borderWidth: 1,
    borderColor: colors.primarySoft,
  },
  leadingDark: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  glyph: {
    color: colors.ink,
    fontSize: 30,
    lineHeight: 34,
    fontWeight: '600',
    marginTop: -4,
  },
  glyphDark: {
    color: colors.surfaceStrong,
  },
  titles: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  title: {
    ...typeTokens.title,
    color: colors.text,
  },
  titleDark: {
    color: colors.surfaceStrong,
  },
  subtitle: {
    ...typeTokens.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  subtitleDark: {
    color: 'rgba(255,255,255,0.7)',
  },
  action: {
    minWidth: 72,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.md,
    flexShrink: 0,
  },
  actionPrimary: { backgroundColor: colors.actionPrimary },
  actionInfo: { backgroundColor: colors.actionInfo },
  actionQuiet: { backgroundColor: colors.surfaceMuted },
  actionText: {
    ...typeTokens.label,
    color: readableOn(colors.actionPrimary),
  },
  actionTextInfo: {
    color: colors.text,
  },
  actionTextQuiet: {
    color: colors.text,
  },
  actionSpacer: {
    width: 48,
  },
});
