import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText as Text } from '../components/AppText';
import { colors } from '../theme/colors';
import { curve, springSpec, stagger } from '../theme/motion';
import { motion, radius, space, type as typeTokens } from '../theme/tokens';
import { tonePalette, type Tone } from './tone';

const easeSoft = Easing.bezier(curve.soft[0], curve.soft[1], curve.soft[2], curve.soft[3]);
const easeExit = Easing.bezier(curve.exit[0], curve.exit[1], curve.exit[2], curve.exit[3]);

// MOTION_DESIGN.md §3 specifies a 0.96 anticipation and a 0.98 exit shrink.
// Durations and springs come from theme/motion; these two scales have no token.
const ENTER_SCALE = 0.96;
const EXIT_SCALE = 0.98;

type Props = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  tone?: Tone;
  /** Wrap children in a scroll view. Turn off for wheels/calendars that scroll themselves. */
  scrollable?: boolean;
  /** Fraction of the screen the sheet may occupy. Defaults to 0.88. */
  maxHeightRatio?: number;
  showClose?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * Bottom sheet / action panel.
 *
 * Open: 70ms anticipation shrink to 0.96, then `springSpec.bubble` back to 1
 * while translateY runs 24dp -> 0; scrim fades over `motion.fast`.
 * Close: `curve.exit` over `motion.fast`, no overshoot.
 * Reduced motion lands on the end state immediately and skips both animations.
 */
export function Sheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  tone = 'light',
  scrollable = true,
  maxHeightRatio = 0.88,
  showClose = true,
  style,
}: Props) {
  const insets = useSafeAreaInsets();
  const palette = tonePalette(tone);
  const reduceMotion = useReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const scale = useSharedValue(1);
  const translateY = useSharedValue(0);
  const scrimOpacity = useSharedValue(0);

  useEffect(() => {
    if (visible) setMounted(true);
  }, [visible]);

  useEffect(() => {
    if (!mounted || !visible) return;
    if (reduceMotion) {
      scale.value = 1;
      translateY.value = 0;
      scrimOpacity.value = 1;
      return;
    }
    scale.value = 1;
    translateY.value = space.xxl;
    scrimOpacity.value = 0;
    scale.value = withSequence(
      withTiming(ENTER_SCALE, { duration: stagger.step, easing: easeSoft }),
      withSpring(1, springSpec.bubble),
    );
    translateY.value = withDelay(stagger.step, withSpring(0, springSpec.bubble));
    scrimOpacity.value = withTiming(1, { duration: motion.fast, easing: easeSoft });
  }, [mounted, reduceMotion, scale, scrimOpacity, translateY, visible]);

  useEffect(() => {
    if (visible || !mounted) return;
    if (reduceMotion) {
      setMounted(false);
      return;
    }
    scale.value = withTiming(EXIT_SCALE, { duration: motion.fast, easing: easeExit });
    translateY.value = withTiming(space.xxl, { duration: motion.fast, easing: easeExit });
    scrimOpacity.value = withTiming(0, { duration: motion.fast, easing: easeExit }, (finished) => {
      if (finished) runOnJS(setMounted)(false);
    });
  }, [mounted, reduceMotion, scale, scrimOpacity, translateY, visible]);

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrimOpacity.value }));

  const ratio = Math.min(1, Math.max(0.3, maxHeightRatio));

  return (
    <Modal
      animationType="none"
      onRequestClose={onClose}
      presentationStyle="overFullScreen"
      statusBarTranslucent
      transparent
      visible={mounted}
    >
      <View style={styles.root}>
        <Animated.View style={[styles.scrim, { backgroundColor: colors.scrim }, scrimStyle]}>
          <Pressable
            accessibilityLabel="关闭面板"
            accessibilityRole="button"
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
              maxHeight: `${Math.round(ratio * 100)}%`,
              paddingBottom: Math.max(insets.bottom + space.lg, space.xxl),
            },
            sheetStyle,
            style,
          ]}
        >
          <View style={styles.handleRow}>
            <View style={[styles.handle, { backgroundColor: palette.handle }]} />
          </View>
          {title || subtitle || showClose ? (
            <View style={styles.header}>
              <View style={styles.headerCopy}>
                {title ? <Text style={[styles.title, { color: palette.text }]}>{title}</Text> : null}
                {subtitle ? (
                  <Text style={[styles.subtitle, { color: palette.textSecondary }]}>{subtitle}</Text>
                ) : null}
              </View>
              {showClose ? (
                <Pressable
                  accessibilityLabel="关闭"
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={onClose}
                  style={[styles.closeButton, { backgroundColor: palette.card, borderColor: palette.border }]}
                >
                  <Text style={[styles.closeGlyph, { color: palette.text }]}>×</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {scrollable ? (
            <ScrollView
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>
          ) : (
            <View style={styles.content}>{children}</View>
          )}
          {footer ? <View style={[styles.footer, { borderTopColor: palette.border }]}>{footer}</View> : null}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: {
    ...StyleSheet.absoluteFillObject,
  },
  sheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    paddingHorizontal: space.xl,
    paddingTop: space.sm,
  },
  handleRow: {
    alignItems: 'center',
    paddingBottom: space.sm,
  },
  handle: {
    borderRadius: radius.pill,
    height: space.xs,
    width: space.huge,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.md,
    paddingBottom: space.md,
  },
  headerCopy: {
    flex: 1,
    gap: space.xs,
    minWidth: 0,
  },
  title: {
    ...typeTokens.subtitle,
  },
  subtitle: {
    ...typeTokens.caption,
  },
  closeButton: {
    alignItems: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  closeGlyph: {
    fontSize: 26,
    fontWeight: '500',
    lineHeight: 30,
    marginTop: -2,
  },
  content: {
    gap: space.md,
    paddingBottom: space.sm,
  },
  footer: {
    borderTopWidth: 1,
    paddingTop: space.md,
  },
});
