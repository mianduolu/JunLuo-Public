import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { vectorHomeIcons, type VectorImage } from '../assets/vectorImages';
import { AppHeader } from '../components/AppHeader';
import { AppText as Text } from '../components/AppText';
import { SkyPageBody, SkyScrim } from '../components/sky/SkyScrim';
import { NOW_HUB_ENTRIES, type NowHubEntry, type NowHubKey } from '../navigation/entries';
import { colors } from '../theme/colors';
import { radius, space, type as typeTokens } from '../theme/tokens';
import type { Navigate } from '../types/navigation';

type Props = {
  navigate: Navigate;
};

const HUB_ICONS: Record<string, VectorImage> = {
  'icon-focus': vectorHomeIcons.focus,
  'icon-timeline': vectorHomeIcons.timeline,
};

/** 40dp anchor: the same hand-drawn icon the home cluster grows out of. */
const AnchorIcon = vectorHomeIcons.focus;

function HubRow({ entry, onPress }: { entry: NowHubEntry; onPress: () => void }) {
  const Icon = HUB_ICONS[entry.icon] ?? vectorHomeIcons.focus;
  return (
    <Pressable
      accessibilityLabel={`${entry.label}：${entry.description}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
    >
      <View style={styles.iconTile}>
        <Icon height={24} width={24} />
      </View>
      <View style={styles.rowCopy}>
        <Text numberOfLines={1} style={styles.rowTitle}>{entry.label}</Text>
        <Text numberOfLines={2} style={styles.rowDescription}>{entry.description}</Text>
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

export function NowHubScreen({ navigate }: Props) {
  // Literal routes per row keep the navigation graph statically resolvable.
  const actions: Record<NowHubKey, () => void> = {
    focus: () => navigate('focus'),
    'today-timeline': () => navigate('today-timeline'),
  };

  return (
    <View style={styles.page}>
      <SkyScrim />
      <AppHeader
        title="此刻"
        subtitle="白云小姐在守着此刻的节奏中"
        variant="back"
        onNavigateBack={() => navigate('home')}
        actionSlot={(
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.anchorIcon}>
            <AnchorIcon height={40} width={40} />
          </View>
        )}
      />
      {/* SKY-D1: first content block stays below the 72–160dp scrim fade band. */}
      <SkyPageBody topPadding={54}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Text style={styles.sectionTitle}>正在发生的</Text>
          <View style={styles.sectionRows}>
            {NOW_HUB_ENTRIES.map((entry) => (
              <HubRow key={entry.key} entry={entry} onPress={actions[entry.key]} />
            ))}
          </View>
          <View style={styles.noteCard}>
            <Text style={styles.noteTitle}>时间轴在这里</Text>
            <Text style={styles.noteText}>
              “现在该做”和今天已经发生的事都在同一条时间轴里，点开就能继续。
            </Text>
          </View>
        </ScrollView>
      </SkyPageBody>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    paddingTop: 18,
    paddingHorizontal: 18,
    // Surface comes from the shared AppSkyLayer + SkyScrim (SKY_DECISIONS.md 决定 2).
    backgroundColor: 'transparent',
  },
  content: {
    paddingBottom: space.xxxl,
    gap: space.lg,
  },
  sectionTitle: {
    ...typeTokens.eyebrow,
    color: colors.textSecondary,
    marginLeft: space.xs,
  },
  sectionRows: {
    gap: space.md,
  },
  row: {
    alignItems: 'center',
    backgroundColor: colors.surfaceStrong,
    borderColor: colors.outline,
    borderRadius: radius.lg,
    borderWidth: 1,
    flexDirection: 'row',
    gap: space.md,
    minHeight: 64,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  rowPressed: {
    opacity: 0.86,
  },
  iconTile: {
    alignItems: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  rowCopy: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  rowTitle: {
    ...typeTokens.subtitle,
    color: colors.text,
  },
  rowDescription: {
    ...typeTokens.caption,
    color: colors.textSecondary,
  },
  chevron: {
    color: colors.textSecondary,
    fontSize: 24,
    lineHeight: 28,
  },
  noteCard: {
    backgroundColor: colors.surface,
    borderColor: colors.outline,
    borderRadius: radius.xl,
    borderWidth: 1,
    gap: space.xs,
    padding: space.lg,
  },
  noteTitle: {
    ...typeTokens.label,
    color: colors.text,
  },
  noteText: {
    ...typeTokens.body,
    color: colors.textSecondary,
  },
  anchorIcon: {
    alignItems: 'center',
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
});
