import { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { radius } from '../../theme/tokens';
import { useSkyReadability, type SkyHeaderTone } from './SkyReadabilityContext';
import { resolveSkyHeaderSurface, type SkyHeaderSurface } from './skyHeaderSurface';

/**
 * 页头柔和底的可复用出口（`SKY_DECISIONS.md` §三：页头必须有柔和底）。
 *
 * `AppHeader` 自绘页头的页面直接用 AppHeader；聊天、一起专注这类自绘页头
 * 不改成 AppHeader（会动布局），只复用同一份 `skyHeaderSurface` 结果：
 * 浅色 tone = `pageLight` @0.95，深色 tone = `pageNight` @0.80，文字色由
 * `readableOn` / `compositeOver` 从该底色推导。
 *
 * 用法（底带是绝对定位的绘制层，不占布局）：
 *
 * ```tsx
 * const surface = useSkyHeaderSurface();
 * <View style={styles.header}>
 *   <SkyHeaderPlate surface={surface} style={{ top: -6, bottom: -8 }} />
 *   <Text style={{ color: surface.title }}>…</Text>
 * </View>
 * ```
 */
export function useSkyHeaderSurface(tone?: SkyHeaderTone): SkyHeaderSurface {
  const readability = useSkyReadability();
  const resolvedTone: SkyHeaderTone = tone ?? readability?.tone ?? 'light';
  const skyColors = readability?.skyTheme.colors;
  return useMemo(
    () => resolveSkyHeaderSurface(resolvedTone, skyColors ?? []),
    [resolvedTone, skyColors],
  );
}

type Props = {
  /** 已解析的页头底色；省略时按当前 Context 现算一份。 */
  surface?: SkyHeaderSurface;
  tone?: SkyHeaderTone;
  style?: StyleProp<ViewStyle>;
};

export function SkyHeaderPlate({ surface, tone, style }: Props) {
  const resolved = useSkyHeaderSurface(tone);
  const active = surface ?? resolved;
  return (
    <View
      pointerEvents="none"
      style={[styles.plate, { backgroundColor: active.plate }, style]}
    />
  );
}

const styles = StyleSheet.create({
  plate: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    borderRadius: radius.lg,
  },
});
