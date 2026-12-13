import { createContext, memo, type PropsWithChildren, useMemo } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import type { SkyTheme } from '../utils/sky';

export const SharedSkyGradientContext = createContext(false);

export const SkyGradient = memo(function SkyGradient({ colors }: { colors: SkyTheme['colors'] }) {
  const locations = useMemo(() =>
    colors.map((_, index) => index / (colors.length - 1)) as [number, number, ...number[]],
  [colors.length]);

  return (
    <LinearGradient
      pointerEvents="none"
      colors={colors}
      locations={locations}
      start={{ x: 0.5, y: 0 }}
      end={{ x: 0.5, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
  );
});

export function SkySurfaceHost({ colors, style, children }: PropsWithChildren<{
  colors: SkyTheme['colors'] | null;
  style: StyleProp<ViewStyle>;
}>) {
  return (
    <SharedSkyGradientContext.Provider value={colors !== null}>
      <View style={style}>
        {colors ? <SkyGradient colors={colors} /> : null}
        {children}
      </View>
    </SharedSkyGradientContext.Provider>
  );
}
