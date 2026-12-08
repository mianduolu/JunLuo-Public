import { Children, PropsWithChildren, useEffect, useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { WeatherOverlay } from './WeatherOverlay';
import { CrossFade } from './motion/RefreshFade';
import type { WeatherKind } from '../types/weather';
import type { SkyTheme } from '../utils/sky';
import { getCurrentSkyTheme } from '../utils/sky';
import { refresh } from '../theme/motion';

type Props = PropsWithChildren<{
  active?: boolean;
  effectsReady?: boolean;
  theme?: SkyTheme;
  weatherKind?: WeatherKind;
}>;

export function SkyBackground({
  active = true,
  children,
  effectsReady = true,
  theme = getCurrentSkyTheme(),
  weatherKind = 'unknown',
}: Props) {
  const [effectsMounted, setEffectsMounted] = useState(false);
  const hasEffects = (weatherKind !== 'clear' && weatherKind !== 'unknown')
    || theme.key === 'night' || theme.key === 'midnight';
  useEffect(() => {
    if (effectsMounted || !active || !effectsReady || !hasEffects) return;
    const startedAt = __DEV__ ? Date.now() : 0;
    // Commit the inexpensive background and controls before mounting the canvas.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        setEffectsMounted(true);
        if (__DEV__) console.info('[perf][sky-effects-mount]', { startedAt, ms: Date.now() - startedAt });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [active, effectsMounted, effectsReady, hasEffects]);
  const safeChildren = Children.toArray(children).filter(
    (child) => typeof child !== 'string' && typeof child !== 'number',
  );

  return (
    <View style={styles.root}>
      {/* The weather canvas keeps its own sky to preserve the original cloud blending. */}
      {active ? (
        <CrossFade
          contentKey={theme.colors.join('|')}
          duration={refresh.sky}
          fill
          style={StyleSheet.absoluteFill}
        >
          <LinearGradient
            pointerEvents="none"
            colors={theme.colors}
            locations={theme.colors.map((_, index) => index / (theme.colors.length - 1)) as [number, number, ...number[]]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </CrossFade>
      ) : null}
      {effectsReady && effectsMounted ? <WeatherOverlay active={active} kind={weatherKind} theme={theme} /> : null}
      {safeChildren}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
