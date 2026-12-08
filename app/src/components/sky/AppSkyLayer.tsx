import { StyleSheet, View } from 'react-native';

import { BackgroundSurface } from '../BackgroundSurface';
import type { BackgroundSettings } from '../../backgrounds/BackgroundPreferences';
import type { WeatherKind } from '../../types/weather';
import type { SkyTheme } from '../../utils/sky';

type Props = {
  backgroundSettings: BackgroundSettings;
  effectsReady?: boolean;
  skyTheme: SkyTheme;
  weatherKind?: WeatherKind;
};

/**
 * App 根层天空（`SKY_DECISIONS.md` §二 决定 2 / `SKY_CONTINUITY_PLAN.md` §2.1）。
 *
 * 唯一一份天空实例：挂在 `App.tsx` 根容器、`transitionHost` 之外，始终
 * 挂载，不随 `screen` 卸载。转场只动内容层，这一层保持静止。
 *
 * - `BackgroundSurface` 同时支持“天空渐变”和“用户自定义图片”两种模式：
 *   换图后子页仍跟随同一张图片，不会退回纯色/天空。
 * - `active` 固定为 true：渐变不因为离开天空页而被移除；天气层只在
 *   `effectsReady` 后挂载，避免和启动动画抢帧。
 * - `ownsSky`：只有这一层真正绘制渐变/图片与天气。页面的
 *   `BackgroundSurface` 走透明透传，避免再挂第二份天空（SKY-E）。
 * - `pointerEvents="none"`：天空只作背景，不拦截页面手势。
 */
export function AppSkyLayer({
  backgroundSettings,
  effectsReady = true,
  skyTheme,
  weatherKind,
}: Props) {
  return (
    <View pointerEvents="none" style={styles.root}>
      <BackgroundSurface
        active
        effectsReady={effectsReady}
        ownsSky
        settings={backgroundSettings}
        skyTheme={skyTheme}
        weatherKind={weatherKind}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
  },
});
