import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { vectorHomeIcons, type VectorImage } from '../assets/vectorImages';
import { AppHeader } from '../components/AppHeader';
import { AppText as Text } from '../components/AppText';
import { SkyPageBody, SkyScrim } from '../components/sky/SkyScrim';
import {
  LIFE_HUB_ENTRIES,
  LIFE_HUB_SECTIONS,
  type LifeHubEntry,
  type LifeHubKey,
} from '../navigation/entries';
import { colors } from '../theme/colors';
import { radius, space, type as typeTokens } from '../theme/tokens';
import type { Navigate } from '../types/navigation';

type Props = {
  navigate: Navigate;
};

/**
 * The ten life routes reuse the vector set that already ships with the app.
 * Body keeps the "with you" glyph; perception uses focus (a gaze), timeline
 * (observation history) and memory (the nearby world).
 */
const HUB_ICONS: Record<string, VectorImage> = {
  'icon-correspondence': vectorHomeIcons.letter,
  'icon-memory': vectorHomeIcons.memory,
  'icon-wallet': vectorHomeIcons.wallet,
  'icon-schedule': vectorHomeIcons.schedule,
  'icon-gift': vectorHomeIcons.gift,
  'icon-with-you': vectorHomeIcons.withYou,
  'icon-focus': vectorHomeIcons.focus,
  'icon-timeline': vectorHomeIcons.timeline,
};

/** 40dp anchor: the same hand-drawn icon the home cluster grows out of. */
const AnchorIcon = vectorHomeIcons.memory;

function HubRow({ entry, onPress }: { entry: LifeHubEntry; onPress: () => void }) {
  const Icon = HUB_ICONS[entry.icon] ?? vectorHomeIcons.memory;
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

export function LifeHubScreen({ navigate }: Props) {
  // Literal routes per row keep the navigation graph statically resolvable.
  const actions: Record<LifeHubKey, () => void> = {
    letter: () => navigate('letter'),
    memory: () => navigate('memory'),
    expense: () => navigate('expense'),
    schedule: () => navigate('schedule'),
    'co-reading': () => navigate('co-reading'),
    period: () => navigate('period'),
    body: () => navigate('body'),
    'camera-perception': () => navigate('camera-perception'),
    'camera-observation-history': () => navigate('camera-observation-history'),
    'nearby-world': () => navigate('nearby-world'),
  };

  return (
    <View style={styles.page}>
      <SkyScrim />
      <AppHeader
        title="生活"
        subtitle="白云小姐在整理这些生活片段中"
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
          {LIFE_HUB_SECTIONS.map((section) => {
            const entries = LIFE_HUB_ENTRIES.filter((entry) => entry.section === section.key);
            if (!entries.length) return null;
            return (
              <View key={section.key} style={styles.section}>
                <Text style={styles.sectionTitle}>{section.label}</Text>
                <View style={styles.sectionRows}>
                  {entries.map((entry) => (
                    <HubRow key={entry.key} entry={entry} onPress={actions[entry.key]} />
                  ))}
                </View>
              </View>
            );
          })}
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
    gap: space.xxl,
  },
  section: {
    gap: space.sm,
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
  anchorIcon: {
    alignItems: 'center',
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
});
