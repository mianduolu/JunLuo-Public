import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';

import {
  SKY_CONTENT_SCRIM_COLOR,
  SKY_CONTENT_SCRIM_OPACITY,
  SKY_SCRIM_CLEAR_HEIGHT_DP,
  SKY_SCRIM_FADE_HEIGHT_DP,
} from '../../theme/skyPages';

function withAlpha(hex: string, alpha: number): string {
  const normalized = hex.replace('#', '');
  const channel = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `#${normalized}${channel}`;
}

type Props = {
  /** 内容区纱幕不透明度；默认取登记表的共享常量（0.98）。 */
  scrim?: number;
  /** 纱幕颜色；默认 `colors.pageLight`。换色必须重跑 `audit:day-night`。 */
  color?: string;
  /** 顶部完全透明的高度（状态栏 + 页头）。 */
  clearHeight?: number;
  /** 从透明过渡到厚纱幕的总高度；此后内容区为满厚度。 */
  fadeHeight?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * 顶部天空 + 向下渐隐到内容纱幕（`SKY_DECISIONS.md` 决定 2）。
 *
 * 子页根容器必须透明，并把这个组件放在内容之下、天空之上：
 *
 * ```tsx
 * <View style={styles.page}>   // backgroundColor: 'transparent'
 *   <SkyScrim />
 *   ...内容...
 * </View>
 * ```
 *
 * 厚度由 `skyPages.ts` 的共享常量推得：`pageLight` 0.98 叠在夜间最暗天空
 * `#1A183D` 上时，`textSecondary #697184` 为 4.51:1（α=0.975 只有 4.46:1），
 * 其余正文/卡片更宽裕。渐隐带内不得放正文或卡片；页头文字走
 * `getSkyTextTone(theme, 'top')`。
 *
 * 夜空页（`today-timeline` / `body`）保留 `pageNight` 例外，不套本纱幕。
 */
export function SkyScrim({
  scrim = SKY_CONTENT_SCRIM_OPACITY,
  color = SKY_CONTENT_SCRIM_COLOR,
  clearHeight = SKY_SCRIM_CLEAR_HEIGHT_DP,
  fadeHeight = SKY_SCRIM_FADE_HEIGHT_DP,
  style,
}: Props) {
  const { height } = useWindowDimensions();
  const total = Math.max(height, 1);
  const clearRatio = Math.min(clearHeight / total, 0.85);
  const fadeRatio = Math.min(Math.max(fadeHeight / total, clearRatio + 0.001), 1);
  const end = Math.max(0, Math.min(1, scrim));

  return (
    <LinearGradient
      colors={[withAlpha(color, 0), withAlpha(color, 0), withAlpha(color, end), withAlpha(color, end)]}
      end={{ x: 0.5, y: 1 }}
      locations={[0, clearRatio, fadeRatio, 1] as [number, number, number, number]}
      pointerEvents="none"
      start={{ x: 0.5, y: 0 }}
      style={[StyleSheet.absoluteFillObject, style]}
    />
  );
}
