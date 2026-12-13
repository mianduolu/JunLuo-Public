import { Children, PropsWithChildren, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useReduceMotion } from './MotionPreferences';
import { SkyGradient } from './SkyGradient';
import { WeatherOverlay } from './WeatherOverlay';
import { useAppInForeground } from '../runtime/useAppInForeground';
import type { WeatherKind } from '../types/weather';
import type { SkyTheme } from '../utils/sky';
import { getCurrentSkyTheme } from '../utils/sky';

type Props = PropsWithChildren<{
  active?: boolean;
  drawGradient?: boolean;
  effectsReady?: boolean;
  theme?: SkyTheme;
  weatherKind?: WeatherKind;
}>;

export function SkyBackground({
  active = true,
  drawGradient = true,
  children,
  effectsReady = true,
  theme = getCurrentSkyTheme(),
  weatherKind = 'unknown',
}: Props) {
  const reduceMotion = useReduceMotion();
  const [effectsMounted, setEffectsMounted] = useState(false);
  const hasEffects = (weatherKind !== 'clear' && weatherKind !== 'unknown')
    || theme.key === 'night' || theme.key === 'midnight';
  const canPrepareEffects = useAppInForeground(active && effectsReady && hasEffects && !reduceMotion && !effectsMounted);
  useEffect(() => {
    if (!canPrepareEffects) return;
    const startedAt = __DEV__ ? Date.now() : 0;
    // Commit the inexpensive background and controls before mounting the canvas.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        setEffectsMounted(true);
        if (__DEV__) console.info('[perf][sky-effects-mount]', { startedAt, ms: Date.now() - startedAt });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [canPrepareEffects]);
  const safeChildren = Children.toArray(children).filter(
    (child) => typeof child !== 'string' && typeof child !== 'number',
  );
  return (
    <View style={styles.root}>
      {/* The weather canvas keeps its own sky to preserve the original cloud blending. */}
      {active && drawGradient ? <SkyGradient colors={theme.colors} /> : null}
      {effectsReady && effectsMounted && !reduceMotion ? <WeatherOverlay active={active} kind={weatherKind} theme={theme} /> : null}
      {safeChildren}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
