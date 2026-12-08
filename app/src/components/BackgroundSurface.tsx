import { PropsWithChildren } from 'react';
import { ImageBackground, StyleSheet, View } from 'react-native';

import type { BackgroundSettings } from '../backgrounds/BackgroundPreferences';
import type { WeatherKind } from '../types/weather';
import type { SkyTheme } from '../utils/sky';
import { SkyBackground } from './SkyBackground';

type Props = PropsWithChildren<{
  active?: boolean;
  effectsReady?: boolean;
  /**
   * Root-only switch. The App draws exactly one sky/image surface in
   * `AppSkyLayer`; every page renders a transparent container and lets that
   * surface show through. Leaving this `false` on page call sites is what keeps
   * the gradient, the weather canvas and the animation clock single-instance
   * across routes (`SKY_DECISIONS.md` 决定 2 / `SKY_CONTINUITY_PLAN.md` §2.1).
   */
  ownsSky?: boolean;
  settings: BackgroundSettings;
  skyTheme: SkyTheme;
  weatherKind?: WeatherKind;
}>;

export function BackgroundSurface({
  active = true,
  effectsReady = true,
  children,
  ownsSky = false,
  settings,
  skyTheme,
  weatherKind,
}: Props) {
  // Pages must not mount a second sky/weather instance: that is what made
  // weather restart (or vanish) whenever the route changed. The root layer is
  // always mounted behind `transitionHost`, so a transparent container shows
  // the same gradient and the same running weather effects.
  if (!ownsSky) {
    return <View style={styles.root}>{children}</View>;
  }

  if (settings.mode === 'image' && settings.imageUri) {
    return (
      <ImageBackground
        source={{ uri: settings.imageUri }}
        resizeMode={settings.imageFit}
        style={styles.root}
      >
        {children}
      </ImageBackground>
    );
  }

  return (
    <SkyBackground active={active} effectsReady={effectsReady} theme={skyTheme} weatherKind={weatherKind}>
      {children}
    </SkyBackground>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
