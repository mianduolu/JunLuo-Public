import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText as Text } from './AppText';
import { useSkyReadability, type SkyHeaderTone } from './sky/SkyReadabilityContext';
import { resolveSkyHeaderSurface, type SkyHeaderSurface } from './sky/skyHeaderSurface';
import { useFontPreferences } from '../fonts/FontPreferences';
import { colors } from '../theme/colors';
import { readableOn } from '../theme/contrast';
import { curve, refresh } from '../theme/motion';
import { radius, space, type as typeTokens } from '../theme/tokens';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const easeSoft = Easing.bezier(curve.soft[0], curve.soft[1], curve.soft[2], curve.soft[3]);

/** Leading control surface per tone; the two ends of the 220ms colour blend. */
const LEADING_TONE: Record<SkyHeaderTone, { backgroundColor: string; borderColor: string }> = {
  light: { backgroundColor: colors.surfaceStrong, borderColor: colors.primarySoft },
  dark: { backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.2)' },
};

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
 *
 * Refresh continuity (`REFRESH_CONTINUITY_PLAN.md` L1-5): when the sky flips the
 * header tone, plate, title, subtitle, glyph and the leading pill interpolate
 * over `refresh.tone` (220ms) instead of switching in one frame. The owner
 * accepted that contrast may dip below 4.5:1 for a few frames during that blend.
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
  const { fontFamily } = useFontPreferences();
  const reduceMotion = useReducedMotion();
  // Explicit tone > context tone > legacy light default.
  const resolvedTone: SkyHeaderTone = tone ?? readability?.tone ?? 'light';
  const skyColors = readability?.skyTheme.colors;
  const surface = useMemo(
    () => resolveSkyHeaderSurface(resolvedTone, skyColors ?? []),
    [resolvedTone, skyColors],
  );

  const progress = useSharedValue(1);
  const committed = useRef<SkyHeaderSurface>(surface);
  const [blend, setBlend] = useState<{ from: SkyHeaderSurface; to: SkyHeaderSurface }>({
    from: surface,
    to: surface,
  });

  useEffect(() => {
    const last = committed.current;
    if (last.tone === surface.tone
      && last.plate === surface.plate
      && last.title === surface.title
      && last.subtitle === surface.subtitle
      && last.glyph === surface.glyph) return;
    committed.current = surface;
    if (reduceMotion) {
      setBlend({ from: surface, to: surface });
      progress.value = 1;
      return;
    }
    setBlend({ from: last, to: surface });
    progress.value = 0;
    progress.value = withTiming(1, { duration: refresh.tone, easing: easeSoft });
  }, [progress, reduceMotion, surface]);

  const plateStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], [blend.from.plate, blend.to.plate]),
  }));
  const titleStyle = useAnimatedStyle(() => ({
    color: interpolateColor(progress.value, [0, 1], [blend.from.title, blend.to.title]),
  }));
  const subtitleStyle = useAnimatedStyle(() => ({
    color: interpolateColor(progress.value, [0, 1], [blend.from.subtitle, blend.to.subtitle]),
  }));
  const glyphStyle = useAnimatedStyle(() => ({
    color: interpolateColor(progress.value, [0, 1], [blend.from.glyph, blend.to.glyph]),
  }));
  const leadingStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      progress.value,
      [0, 1],
      [LEADING_TONE[blend.from.tone].backgroundColor, LEADING_TONE[blend.to.tone].backgroundColor],
    ),
    borderColor: interpolateColor(
      progress.value,
      [0, 1],
      [LEADING_TONE[blend.from.tone].borderColor, LEADING_TONE[blend.to.tone].borderColor],
    ),
  }));

  const glyph = variant === 'back' ? '‹' : variant === 'menu' ? '☰' : variant === 'close' ? '×' : null;
  const fontOverride = fontFamily ? { fontFamily, fontWeight: 'normal' as const } : null;
  const leading = glyph ? (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={variant === 'back' ? '返回' : variant === 'menu' ? '打开功能栏' : '关闭'}
      hitSlop={8}
      onPress={onNavigateBack}
      style={[styles.leading, leadingStyle]}
    >
      <Animated.Text style={[styles.glyph, fontOverride, glyphStyle]}>{glyph}</Animated.Text>
    </AnimatedPressable>
  ) : <View style={styles.leading} />;

  return (
    <View style={[styles.header, { paddingTop: insets.top }]}>
      <Animated.View
        pointerEvents="none"
        style={[styles.plate, { top: insets.top }, plateStyle]}
      />
      {leading}
      <View style={styles.titles}>
        <Animated.Text
          numberOfLines={1}
          style={[styles.title, fontOverride, titleStyle]}
        >
          {title}
        </Animated.Text>
        {subtitle ? (
          <Animated.Text
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            numberOfLines={1}
            style={[styles.subtitle, fontOverride, subtitleStyle]}
          >
            {subtitle}
          </Animated.Text>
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
    borderWidth: 1,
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
