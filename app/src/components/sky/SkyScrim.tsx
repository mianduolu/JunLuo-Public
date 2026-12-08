import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import {
  SKY_CONTENT_SCRIM_COLOR,
  SKY_CONTENT_SCRIM_OPACITY,
  SKY_PAGE_BODY_TOP_PADDING_DP,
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
 * 几何由 `skyPages.ts` 的共享常量给出：`SKY_SCRIM_CLEAR_HEIGHT_DP = 72` 起，
 * 到 `SKY_SCRIM_FADE_HEIGHT_DP = 160` 达到满厚度（SKY-C 由 220 收紧），
 * 160dp 处 alpha = 0.98：夜间最暗天空 `#1A183D` 上 `textSecondary #697184`
 * 为 4.51:1、正文 9.57:1。
 *
 * 渐隐带（72–160dp）内不得放正文、卡片或按钮文字：130dp 处 alpha≈0.646，
 * `textSecondary` 只有 2.13:1。页首要压带内的内容用 `SkyPageBody` 下推。
 * 页头文字本身由 `AppHeader` 自带的柔和底承载（`skyHeaderSurface.ts`）。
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

type SkyPageBodyProps = {
  children: ReactNode;
  /** 顶部留白；默认 `SKY_PAGE_BODY_TOP_PADDING_DP`（把首个区块推到满纱幕之下）。 */
  topPadding?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * 统一的“内容起点”包装器（SKY-C，可选组件）。
 *
 * 渐隐带 72–160dp 内放正文会低于阈值（130dp 处 `textSecondary` 2.13:1），
 * 所以页头之下的第一个区块必须从 ≥160dp 开始。把内容包进本组件即可：
 *
 * ```tsx
 * <SkyScrim />
 * <AppHeader ... />
 * <SkyPageBody>
 *   <ScrollView ...>…</ScrollView>
 * </SkyPageBody>
 * ```
 *
 * **状态：尚未接入**。`app/src/screens/**` 由并行批次维护，本包只提供组件与
 * 常量；页面接入时按页确认首个区块的实测位置（真机抽帧，见
 * `screenshots/after-unify/sky/BASELINE.md`）。
 */
export function SkyPageBody({
  children,
  topPadding = SKY_PAGE_BODY_TOP_PADDING_DP,
  style,
}: SkyPageBodyProps) {
  return <View style={[styles.body, { paddingTop: topPadding }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  // 包住 ScrollView 时必须有高度，否则 flex:1 的子项会被算成 0。
  body: {
    flex: 1,
  },
});
