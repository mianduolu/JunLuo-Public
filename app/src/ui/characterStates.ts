import type { ComponentType } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

// 白云 24 态里只取按钮需要的 6 个（CHARACTER_ASSETS_PLAN.md §4.3）。
// 素材路径集中在这里：CHR-1 补画后只改本文件的 import，不动 CharacterButton。
import BaiyunAffectionate from '../../assets/vector/images/baiyun-status/affectionate.svg';
import BaiyunCalm from '../../assets/vector/images/baiyun-status/calm.svg';
import BaiyunConfused from '../../assets/vector/images/baiyun-status/confused.svg';
import BaiyunExpectant from '../../assets/vector/images/baiyun-status/expectant.svg';
import BaiyunHappy from '../../assets/vector/images/baiyun-status/happy.svg';
import BaiyunSurprised from '../../assets/vector/images/baiyun-status/surprised.svg';
import BlackAffectionate from '../../assets/vector/images/black-cloud-status/affectionate.svg';
import BlackCalm from '../../assets/vector/images/black-cloud-status/calm.svg';
import BlackConfused from '../../assets/vector/images/black-cloud-status/confused.svg';
import BlackExpectant from '../../assets/vector/images/black-cloud-status/expectant.svg';
import BlackHappy from '../../assets/vector/images/black-cloud-status/happy.svg';
import BlackSurprised from '../../assets/vector/images/black-cloud-status/surprised.svg';
// CHR-1 手写仓鼠姿态（96×96，透明底，与 vtracer 目录分开存放）。
// 若这批素材回退，把下面 6 行改回 me-portrait-default 即可，组件不用动。
import HamsterDelighted from '../../assets/vector/images/hand-authored/hamster-delighted.svg';
import HamsterHappy from '../../assets/vector/images/hand-authored/hamster-happy.svg';
import HamsterIdle from '../../assets/vector/images/hand-authored/hamster-idle.svg';
import HamsterPressed from '../../assets/vector/images/hand-authored/hamster-pressed.svg';
import HamsterThinking from '../../assets/vector/images/hand-authored/hamster-thinking.svg';
import { refresh, stagger } from '../theme/motion';

export type CharacterId = 'baiyun' | 'hamster' | 'baiyun-black';

export type CharacterPose =
  | 'idle'
  | 'hover'
  | 'pressed'
  | 'selected'
  | 'thinking'
  | 'delighted';

export type CharacterPropId =
  | 'star'
  | 'heart'
  | 'flower'
  | 'bubble'
  | 'note'
  | 'zzz'
  | 'tear'
  | 'pillow'
  | 'blanket';

export type CharacterArt = ComponentType<{
  width?: number | string;
  height?: number | string;
  style?: StyleProp<ViewStyle>;
}>;

export type CharacterPoseSet = Partial<Record<CharacterPose, CharacterArt>> & {
  idle: CharacterArt;
};

/** Normalised (0..1) positions on the square art board. */
export type CharacterAnchor = 'aboveHead' | 'faceL' | 'faceR' | 'ground';

export type CharacterAssetSet = {
  poses: CharacterPoseSet;
  anchors: Partial<Record<CharacterAnchor, { x: number; y: number }>>;
};

/**
 * 状态 → 24 态素材名。表只服务按钮视觉，不驱动消息表情
 * （CHARACTER_ASSETS_PLAN.md §6.1：消息表情继续走 `[STICKER:mood]`）。
 */
export const characterPoseMood = {
  idle: 'calm',
  hover: 'expectant',
  pressed: 'surprised',
  selected: 'happy',
  thinking: 'confused',
  delighted: 'affectionate',
} as const satisfies Record<CharacterPose, string>;

/**
 * Pose → asset. A pose may legitimately reuse the idle art (hamster has only
 * one drawing today); the component still swaps the SVG component when the
 * celebration runs, and CHR-1 can add a pose by filling one line here.
 */
export const characterAssets: Record<CharacterId, CharacterAssetSet> = {
  baiyun: {
    poses: {
      idle: BaiyunCalm,
      hover: BaiyunExpectant,
      pressed: BaiyunSurprised,
      selected: BaiyunHappy,
      thinking: BaiyunConfused,
      delighted: BaiyunAffectionate,
    },
    anchors: {
      aboveHead: { x: 0.5, y: 0.1 },
      faceL: { x: 0.34, y: 0.46 },
      faceR: { x: 0.66, y: 0.46 },
      ground: { x: 0.5, y: 0.9 },
    },
  },
  'baiyun-black': {
    poses: {
      idle: BlackCalm,
      hover: BlackExpectant,
      pressed: BlackSurprised,
      selected: BlackHappy,
      thinking: BlackConfused,
      delighted: BlackAffectionate,
    },
    anchors: {
      aboveHead: { x: 0.5, y: 0.1 },
      faceL: { x: 0.34, y: 0.46 },
      faceR: { x: 0.66, y: 0.46 },
      ground: { x: 0.5, y: 0.9 },
    },
  },
  hamster: {
    // CHR-1 已产出 6 个手写姿态；`hover` 复用 idle（桌面端才有 hover），
    // `pressed` 直接用压扁的 hamster-pressed。素材缺失时回退到 idle。
    poses: {
      idle: HamsterIdle,
      hover: HamsterIdle,
      pressed: HamsterPressed,
      selected: HamsterHappy,
      thinking: HamsterThinking,
      delighted: HamsterDelighted,
    },
    anchors: {
      aboveHead: { x: 0.5, y: 0.12 },
      faceL: { x: 0.34, y: 0.46 },
      faceR: { x: 0.66, y: 0.46 },
      ground: { x: 0.5, y: 0.92 },
    },
  },
};

/**
 * 道具层位置：`x/y` 是道具中心在画板上的比例，`scale` 是相对按钮画板边长。
 * 位置贴着画板边缘，避免盖住角色的眼睛（CHARACTER_ASSETS_PLAN.md §5.2）。
 */
export const characterPropPlacement: Record<
  CharacterPropId,
  { x: number; y: number; scale: number }
> = {
  star: { x: 0.84, y: 0.16, scale: 0.26 },
  heart: { x: 0.16, y: 0.2, scale: 0.28 },
  flower: { x: 0.16, y: 0.82, scale: 0.3 },
  bubble: { x: 0.84, y: 0.22, scale: 0.32 },
  note: { x: 0.8, y: 0.18, scale: 0.24 },
  zzz: { x: 0.8, y: 0.12, scale: 0.24 },
  tear: { x: 0.34, y: 0.5, scale: 0.18 },
  pillow: { x: 0.5, y: 0.78, scale: 0.36 },
  blanket: { x: 0.5, y: 0.84, scale: 0.4 },
};

/**
 * Press celebration timing. The plan proposed 80ms / 420ms; we reuse the
 * existing tokens instead so `src/ui` never carries a bare duration
 * (audit-ui-primitives rule 1). 70ms + 320ms still reads as
 * "surprised → delighted → back".
 */
export const characterPoseHold = {
  pressed: stagger.step,
  delighted: refresh.crossfade,
} as const;
