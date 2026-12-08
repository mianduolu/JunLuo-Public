import { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText as Text } from './AppText';
import { useSkyReadability, type SkyHeaderTone } from './sky/SkyReadabilityContext';
import { resolveSkyHeaderSurface } from './sky/skyHeaderSurface';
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
 *
 * Sky readability (SKY-C, `SKY_DECISIONS.md` §六 决定 7):
 * - Without an explicit `tone`, the header takes its tone from
 *   `SkyReadabilityContext` (provided once by `App.tsx`). Explicit `tone` still
 *   wins, so the 28 pages already passing it keep their behaviour.
 * - The header paints its own soft plate behind the title row, so title and
 *   subtitle sit on a predictable base instead of the raw night sky. Plate and
 *   ink colours come from `skyHeaderSurface` (derived, never hardcoded).
 */
export function AppHeader({
  title,
  subtitle,
  variant = 'back',
  actionLabel,
  onAction,
  onNavigateBack,
  actionTone = 'primary',
  tone,
  actionSlot,
}: Props) {
  const insets = useSafeAreaInsets();
  const readability = useSkyReadability();
  // Explicit tone > context tone > legacy light default.
  const resolvedTone: SkyHeaderTone = tone ?? readability?.tone ?? 'light';
  const skyColors = readability?.skyTheme.colors;
  const surface = useMemo(
    () => resolveSkyHeaderSurface(resolvedTone, skyColors ?? []),
    [resolvedTone, skyColors],
  );
  const dark = resolvedTone === 'dark';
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
      <Text style={[styles.glyph, { color: surface.glyph }]}>{glyph}</Text>
    </Pressable>
  ) : <View style={styles.leading} />;

  return (
    <View style={[styles.header, { paddingTop: insets.top }]}>
      <View
        pointerEvents="none"
        style={[styles.plate, { top: insets.top, backgroundColor: surface.plate }]}
      />
      {leading}
      <View style={styles.titles}>
        <Text style={[styles.title, { color: surface.title }]} numberOfLines={1}>{title}</Text>
        {subtitle ? (
          <Text
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            numberOfLines={1}
            style={[styles.subtitle, { color: surface.subtitle }]}
          >
            {subtitle}
          </Text>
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
  // 柔和底只覆盖页头内容行：状态栏那一条保持透明，顶部仍能看到天空。
  plate: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: radius.lg,
  },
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
    fontSize: 30,
    lineHeight: 34,
    fontWeight: '600',
    marginTop: -4,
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
  subtitle: {
    ...typeTokens.caption,
    color: colors.textSecondary,
    marginTop: 2,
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
