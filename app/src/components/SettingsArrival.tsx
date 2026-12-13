import { type PropsWithChildren, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { ScreenName } from '../types/navigation';
import { MotionReveal } from './MotionReveal';

const settingsPageColors = {
  settings: '#F7FBFA',
  appearance: '#FFF9F4',
  'tool-settings': '#FFF9F4',
  'device-sync': '#F7FBFA',
} as const;

type SettingsPage = keyof typeof settingsPageColors;

export function settingsArrivalDirection(from: ScreenName, to: SettingsPage): number {
  if (from === 'settings' && to !== 'settings') return 1;
  if (to === 'settings' && (from === 'appearance' || from === 'tool-settings' || from === 'device-sync')) return -1;
  return 0;
}

export function SettingsArrival({ from, to, children }: PropsWithChildren<{ from: ScreenName; to: SettingsPage }>) {
  const [direction] = useState(() => settingsArrivalDirection(from, to));
  if (!direction) return children;

  return (
    <View style={[styles.backing, { backgroundColor: settingsPageColors[to] }]}>
      <MotionReveal animateOnMount revision={to} fromX={direction * 12} fromOpacity={0.84} duration={180} style={styles.fill}>
        {children}
      </MotionReveal>
    </View>
  );
}

const styles = StyleSheet.create({
  backing: { flex: 1, overflow: 'hidden' },
  fill: { flex: 1 },
});
