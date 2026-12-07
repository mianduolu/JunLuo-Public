import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText as Text } from '../components/AppText';
import { Breathing } from '../components/motion/Breathing';
import { SparkleField } from '../components/motion/SparkleField';
import { colors } from '../theme/colors';
import { readableOn } from '../theme/contrast';
import { stagger } from '../theme/motion';
import { radius, space, type as typeTokens } from '../theme/tokens';
import { tonePalette, type Tone } from './tone';

const ACTION_INK = readableOn(colors.actionPrimary);

type Props = {
  title: string;
  body?: string;
  /** Mascot / illustration node. Omit for a text-only empty state. */
  illustration?: ReactNode;
  /** Breathing + sparkles for the illustration. Defaults to true when one is provided. */
  animate?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  tone?: Tone;
  style?: StyleProp<ViewStyle>;
};

/**
 * Shared empty state: optional mascot, subtitle heading, one body line and an
 * optional coral action. Ambient motion reuses `Breathing` and `SparkleField`;
 * text-only states stay still on purpose.
 */
export function EmptyState({
  title,
  body,
  illustration,
  animate = true,
  actionLabel,
  onAction,
  tone = 'light',
  style,
}: Props) {
  const palette = tonePalette(tone);
  const showMotion = animate && Boolean(illustration);

  return (
    <View style={[styles.container, style]}>
      {illustration ? (
        <View style={styles.illustrationWrap}>
          {showMotion ? (
            <View pointerEvents="none" style={styles.sparkles}>
              <SparkleField count={5} delay={stagger.step} peakOpacity={0.4} size={180} />
            </View>
          ) : null}
          {showMotion ? <Breathing>{illustration}</Breathing> : illustration}
        </View>
      ) : null}
      <Text style={[styles.title, { color: palette.text }]}>{title}</Text>
      {body ? <Text style={[styles.body, { color: palette.textSecondary }]}>{body}</Text> : null}
      {actionLabel && onAction ? (
        <Pressable
          accessibilityLabel={actionLabel}
          accessibilityRole="button"
          onPress={onAction}
          style={styles.action}
        >
          <Text style={styles.actionText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: space.md,
    justifyContent: 'center',
    paddingHorizontal: space.xxl,
    paddingVertical: space.xxxl,
  },
  illustrationWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
    minHeight: 120,
    minWidth: 160,
  },
  sparkles: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...typeTokens.subtitle,
    textAlign: 'center',
  },
  body: {
    ...typeTokens.body,
    maxWidth: 320,
    textAlign: 'center',
  },
  action: {
    alignItems: 'center',
    backgroundColor: colors.actionPrimary,
    borderRadius: radius.pill,
    justifyContent: 'center',
    marginTop: space.sm,
    minHeight: 48,
    paddingHorizontal: space.xxl,
  },
  actionText: {
    ...typeTokens.label,
    color: ACTION_INK,
  },
});
