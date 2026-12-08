import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import type { VectorImage } from '../assets/vectorImages';
import { AppText as Text } from '../components/AppText';
import { Breathing } from '../components/motion/Breathing';
import { SparkleField } from '../components/motion/SparkleField';
import { Squash } from '../components/motion/Squash';
import { colors } from '../theme/colors';
import { space, type as typeTokens } from '../theme/tokens';
import {
  characterAssets,
  characterPoseHold,
  characterPropPlacement,
  type CharacterId,
  type CharacterPose,
  type CharacterPropId,
} from './characterStates';
import { tonePalette, type Tone } from './tone';

const STAR_PATH =
  'M0,-5 L1.2,-1.6 L5,-1.6 L2,0.8 L3.1,4.8 L0,2.4 L-3.1,4.8 L-2,0.8 L-5,-1.6 L-1.2,-1.6 Z';
const HEART_PATH =
  'M0,4.4 C-6.4,0.4 -6.2,-4.2 -3,-5.2 C-1.4,-5.7 -0.4,-4.1 0,-3.2 C0.4,-4.1 1.4,-5.7 3,-5.2 C6.2,-4.2 6.4,0.4 0,4.4 Z';
const BUBBLE_PATH =
  'M4 2 H20 Q22 2 22 4 V14 Q22 16 20 16 H10 L5 20 V16 H4 Q2 16 2 14 V4 Q2 2 4 2 Z';
const TEAR_PATH = 'M12 2 C12 2 5 11 5 15 A7 7 0 0 0 19 15 C19 11 12 2 12 2 Z';

/** A filled circle as a path, so the prop layer only depends on `Path`. */
const circlePath = (cx: number, cy: number, r: number) =>
  `M${cx - r},${cy} a${r},${r} 0 1 0 ${r * 2},0 a${r},${r} 0 1 0 ${-r * 2},0 Z`;
const FLOWER_PATH = [
  circlePath(12, 5.6, 4.1),
  circlePath(18.2, 10.1, 4.1),
  circlePath(15.8, 17.4, 4.1),
  circlePath(8.2, 17.4, 4.1),
  circlePath(5.8, 10.1, 4.1),
].join(' ');
const FLOWER_CENTER_PATH = circlePath(12, 12, 3.4);

export type CharacterButtonProps = {
  /** 底板角色。默认 'baiyun'（白云当按钮底板）。 */
  character?: CharacterId;
  /**
   * 自定义主图标（`assets/vector/images/icon-*.svg` 的 React 组件）。
   * 传入后整块角色底板换成该 SVG，`character` / `prop` 不再绘制。
   * 首页四区用它恢复旧九宫格的手绘插画辨识度。
   */
  icon?: VectorImage;
  /**
   * 主图标下方的小图标行（子入口代表）。只在传 `icon` 时渲染；
   * 尺寸由 `subIconSize` 决定，窄屏自动换行。
   */
  subIcons?: readonly VectorImage[];
  /** 小图标边长（dp），默认 30。 */
  subIconSize?: number;
  /** 按钮主标签，必填。字数建议 ≤ 4（1.3 字号不截断）。 */
  label: string;
  /** 第二行说明；极矮屏可隐藏，和首页四区的做法一致。 */
  hint?: string;
  /** 前景道具；null/undefined 表示只有角色。 */
  prop?: CharacterPropId | null;
  /** 受控状态；不传则内部管理。 */
  pose?: CharacterPose;
  /** 选中态；等价于 pose='selected'，但保留语义给读屏。 */
  selected?: boolean;
  /** 点击时是否播“按下→开心→回位”的素材切换。默认 true。 */
  celebrateOnPress?: boolean;
  /** 尺寸（角色画板边长，dp）。默认 104；点击目标含 label 自动 ≥ 48。 */
  size?: number;
  /** 自身是否播呼吸；父级已有共享时钟时设 false，避免双循环。默认 true。 */
  animate?: boolean;
  /** 浅色/夜空两种文字与底板。默认 'light'。 */
  tone?: Tone;
  /** 不传则渲染为不可点的插画（空态/装饰用），不产生 Pressable。 */
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityHint?: string;
  /** 默认取 label；需要与页面既有读屏文案完全一致时可覆盖。 */
  accessibilityLabel?: string;
  /**
   * 页面自己持有字号 token 时（例如首页的 zoneLabel 审计），用这两个插槽
   * 渲染 label / hint；默认用组件内的 subtitle / caption。
   */
  renderLabel?: (label: string) => ReactNode;
  renderHint?: (hint: string) => ReactNode;
  /** 自定义 label 样式（仅在未传 renderLabel 时生效）。 */
  labelStyle?: StyleProp<TextStyle>;
  hintStyle?: StyleProp<TextStyle>;
};

function CharacterProp({ id, size }: { id: CharacterPropId; size: number }) {
  const common = { height: size, width: size };
  switch (id) {
    case 'star':
      return (
        <Svg {...common} viewBox="-6 -6 12 12">
          <Path
            d={STAR_PATH}
            fill={colors.lemon}
            stroke={colors.actionPrimary}
            strokeWidth={0.7}
          />
        </Svg>
      );
    case 'heart':
      return (
        <Svg {...common} viewBox="-7 -6.5 14 13">
          <Path d={HEART_PATH} fill={colors.actionPrimary} />
        </Svg>
      );
    case 'bubble':
      return (
        <Svg {...common} viewBox="0 0 24 24">
          <Path
            d={BUBBLE_PATH}
            fill={colors.actionInfo}
            stroke={colors.actionPrimaryInk}
            strokeWidth={0.7}
          />
        </Svg>
      );
    case 'flower':
      return (
        <Svg {...common} viewBox="0 0 24 24">
          <Path d={FLOWER_PATH} fill={colors.actionPrimary} />
          <Path d={FLOWER_CENTER_PATH} fill={colors.lemon} />
        </Svg>
      );
    case 'tear':
      return (
        <Svg {...common} viewBox="0 0 24 24">
          <Path d={TEAR_PATH} fill={colors.actionInfo} />
        </Svg>
      );
    // zzz / pillow / blanket / note are pose-coupled or need CHR-1 art; a
    // missing prop renders nothing rather than a look-alike placeholder.
    default:
      return null;
  }
}

/**
 * Character button: the character art *is* the button face. Pose changes swap
 * the whole SVG (never recolor it), props stack as a second layer, and stars
 * stack as a third. `animate={false}` registers no loop at all (no Breathing,
 * no SparkleField); the shared page clock stays the single driver.
 */
export function CharacterButton({
  character = 'baiyun',
  icon,
  subIcons,
  subIconSize = 30,
  label,
  hint,
  prop = null,
  pose = 'idle',
  selected = false,
  celebrateOnPress = true,
  animate = true,
  size = 104,
  tone = 'light',
  onPress,
  disabled = false,
  style,
  testID,
  accessibilityHint,
  accessibilityLabel,
  renderLabel,
  renderHint,
  labelStyle,
  hintStyle,
}: CharacterButtonProps) {
  const palette = tonePalette(tone);
  const reduceMotion = useReducedMotion();
  const [pressPose, setPressPose] = useState<CharacterPose | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearTimers = () => {
    timers.current.forEach((timer) => clearTimeout(timer));
    timers.current = [];
  };

  useEffect(() => () => clearTimers(), []);

  const poses = characterAssets[character].poses;
  const restingPose: CharacterPose = selected ? 'selected' : pose;
  const activePose = pressPose ?? restingPose;
  const Art = poses[activePose] ?? poses.idle;
  const IconArt = icon;
  const placement = prop && !icon ? characterPropPlacement[prop] : null;
  const propSize = placement ? Math.round(size * placement.scale) : 0;
  const showSparkles = animate && activePose === 'delighted';

  const handlePress = () => {
    if (celebrateOnPress) {
      clearTimers();
      setPressPose(reduceMotion ? 'delighted' : 'pressed');
      if (reduceMotion) {
        timers.current.push(
          setTimeout(() => setPressPose(null), characterPoseHold.delighted),
        );
      } else {
        timers.current.push(
          setTimeout(() => {
            setPressPose('delighted');
            timers.current.push(
              setTimeout(() => setPressPose(null), characterPoseHold.delighted),
            );
          }, characterPoseHold.pressed),
        );
      }
    }
    onPress?.();
  };

  const art = (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[styles.artBoard, { height: size, width: size }]}
    >
      {IconArt ? <IconArt height={size} width={size} /> : <Art height={size} width={size} />}
      {!IconArt && prop && placement ? (
        <View
          style={[
            styles.propLayer,
            {
              height: propSize,
              left: size * placement.x - propSize / 2,
              top: size * placement.y - propSize / 2,
              width: propSize,
            },
          ]}
        >
          <CharacterProp id={prop} size={propSize} />
        </View>
      ) : null}
      {showSparkles ? (
        <View pointerEvents="none" style={styles.sparkles}>
          <SparkleField count={6} peakOpacity={0.45} size={size} />
        </View>
      ) : null}
    </View>
  );

  const labelNode = renderLabel
    ? renderLabel(label)
    : (
      <Text
        numberOfLines={1}
        style={[
          styles.label,
          { color: disabled ? palette.disabledText : palette.text },
          labelStyle,
        ]}
      >
        {label}
      </Text>
    );

  const hintNode = hint
    ? renderHint
      ? renderHint(hint)
      : (
        <Text
          numberOfLines={1}
          style={[
            styles.hint,
            { color: disabled ? palette.disabledText : palette.textSecondary },
            hintStyle,
          ]}
        >
          {hint}
        </Text>
      )
    : null;

  const content = (
    <View style={styles.body}>
      {animate ? <Breathing index={0}>{art}</Breathing> : art}
      {IconArt && subIcons && subIcons.length ? (
        <View style={styles.subIconRow}>
          {subIcons.map((SubIcon, index) => (
            <View
              key={index}
              style={[styles.subIconCell, { height: subIconSize, width: subIconSize }]}
            >
              <SubIcon height={subIconSize} width={subIconSize} />
            </View>
          ))}
        </View>
      ) : null}
      {labelNode}
      {hintNode}
    </View>
  );

  if (!onPress) {
    return (
      <View
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityRole="image"
        style={[styles.container, style]}
        testID={testID}
      >
        {content}
      </View>
    );
  }

  return (
    <Squash
      accessibilityHint={accessibilityHint ?? hint}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={handlePress}
      style={[styles.container, disabled ? styles.disabled : null, style]}
      testID={testID}
    >
      {content}
    </Squash>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 48,
  },
  body: {
    alignItems: 'center',
    gap: space.xs,
    justifyContent: 'center',
  },
  artBoard: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  subIconRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    justifyContent: 'center',
    marginTop: space.xs,
    maxWidth: '100%',
  },
  subIconCell: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  propLayer: {
    position: 'absolute',
  },
  sparkles: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    ...typeTokens.subtitle,
    maxWidth: '100%',
    textAlign: 'center',
  },
  hint: {
    ...typeTokens.caption,
    maxWidth: '100%',
    textAlign: 'center',
  },
  disabled: {
    opacity: 0.55,
  },
});
