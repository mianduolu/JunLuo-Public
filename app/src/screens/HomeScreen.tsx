import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated as RNAnimated,
  AppState,
  StyleSheet,
  View,
  useWindowDimensions,
  type TextStyle,
} from 'react-native';
import Animated, { type SharedValue } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import IconProfileGear from '../../assets/vector/images/icon-profile-gear.svg';
import {
  getVectorAssistantPortrait,
  vectorHomeIcons,
  type VectorImage,
} from '../assets/vectorImages';
import { useAiConfigPreferences } from '../ai/AiConfigPreferences';
import {
  getAssistantPortrait,
  DEFAULT_ASSISTANT_STATE,
  NEAR_STATUS_INTERVAL_MS,
  getHomeAssistantDisplayState,
  loadAssistantState,
  subscribeAssistantStateChanged,
  subscribeNearStatusUpdating,
  type AssistantState,
  type AssistantMoodId,
} from '../ai/assistantState';
import { HOME_ASSISTANT_FALLBACK_ROTATION_MS } from '../ai/homeAssistantFallback';
import { refreshAssistantLifeState } from '../ai/assistantLife';
import { loadJunluoAffectState } from '../life/junluoInnerStateStore';
import { resolveBaiyunPortraitState } from '../life/junluoInnerStateGeneration';
import type { BackgroundSettings } from '../backgrounds/BackgroundPreferences';
import {
  canCommitBackupRestoreDataEpoch,
  captureBackupRestoreDataEpoch,
  runBackupRestoreDataEpochCommit,
} from '../backup/backupRestoreCoordinator';
import { runBackupProtectedTask } from '../backup/backupService';
import { AppText as Text } from '../components/AppText';
import { BackgroundSurface } from '../components/BackgroundSurface';
import { resolveSkyCardSurface } from '../components/sky/skyCardSurface';
import { HomeBackgroundAiStatus } from '../components/HomeBackgroundAiStatus';
import { JunLuoPortraitSurface } from '../components/JunLuoPortraitSurface';
import { Breathing } from '../components/motion/Breathing';
import { useMorph, useMorphAnchor, useMorphExit, useMorphRect, useMorphVeil, useZoneMotion, morphWithAlpha } from '../components/motion/MorphTransition';
import { CrossFade } from '../components/motion/RefreshFade';
import { IdleMotif } from '../components/motion/IdleMotif';
import { SparkleField } from '../components/motion/SparkleField';
import { Squash } from '../components/motion/Squash';
import { useIdleClock } from '../components/motion/useIdleClock';
import { ScalePressable } from '../components/ScalePressable';
import { generateFocusInvitation } from '../focus/focusCompanion';
import {
  canOfferFocusInvite,
  markFocusInviteOffered,
  savePendingFocusInvite,
} from '../focus/focusStore';
import {
  HOME_ZONES,
  type HomeIconName,
  type HomeZone,
  type HomeZoneKey,
} from '../navigation/entries';
import { useWeather } from '../hooks/useWeather';
import { beginRuntimeWorkload, observeRuntimeWorkload } from '../runtime/runtimeWorkloadDiagnostics';
import {
  isAutomaticRemoteAiAllowed,
  loadAutomaticRemoteAiPolicy,
} from '../runtime/automaticRemoteAiPolicy';
import { colors } from '../theme/colors';
import { idle, morph as morphTiming } from '../theme/motion';
import { radius, space, layout, type as typeTokens } from '../theme/tokens';
import {
  getOverlayTextStyle,
  type HomeBackgroundReadability,
} from '../theme/homeReadability';
import type { SkyTheme } from '../utils/sky';
import { formatChineseDate, formatChineseTime, formatChineseWeatherLine } from '../utils/zhDate';
import type { Navigate } from '../types/navigation';

type Props = {
  active: boolean;
  /** Sky/weather layer stays alive while other screens are on top, so returning home never rebuilds clouds. */
  backgroundActive?: boolean;
  backgroundReadability: HomeBackgroundReadability;
  backgroundSettings: BackgroundSettings;
  navigate: Navigate;
  skyTheme: SkyTheme;
  weatherAnimationsEnabled: boolean;
  weatherAnimationsReady?: boolean;
};

const FORCE_DIAGNOSTIC_HOME_RAIN =
  process.env.EXPO_PUBLIC_JUNLUO_RAIN_HOME_DIAGNOSTICS === '1';
const FORCE_DIAGNOSTIC_HOME_HAIL =
  process.env.EXPO_PUBLIC_JUNLUO_HAIL_HOME_DIAGNOSTICS === '1';
const FORCE_DIAGNOSTIC_HOME_SNOW =
  process.env.EXPO_PUBLIC_JUNLUO_SNOW_HOME_DIAGNOSTICS === '1';
const FORCE_DIAGNOSTIC_HOME_FOG =
  process.env.EXPO_PUBLIC_JUNLUO_FOG_HOME_DIAGNOSTICS === '1';
const FORCE_DIAGNOSTIC_HOME_DUST =
  process.env.EXPO_PUBLIC_JUNLUO_DUST_HOME_DIAGNOSTICS === '1';

const devNow = () => (typeof globalThis.performance?.now === 'function' ? globalThis.performance.now() : Date.now());
const devLogHomePerf = (label: string, fields: Record<string, unknown>) => {
  if (__DEV__) {
    console.log(`[perf][home] ${label}`, fields);
  }
};


/** 首页是整页天空（skyPages `full`）：卡片改为不透明，文字色从卡面推导。 */
const HOME_CARD = resolveSkyCardSurface();

const HOME_ACTION_HEIGHT = 56;
const HOME_COMPACT_HEIGHT = 520;
/**
 * 主图标边长（HOME_HANDDRAWN.md）：不得小于 96dp，也不能大到让
 * “生活”区的四枚子图标挤出屏幕。仍然保留“由测量格子推导”的表达式
 * （verify-release-config 的 ui-alignment-rules 会检查），外面再夹上下限。
 */
const HOME_ZONE_ICON_RATIO = 0.5;
const HOME_ZONE_ICON_MIN = 96;
const HOME_ZONE_ICON_MAX = 108;
/** 生活区四枚子图标从 31dp 提到 48dp，并排成 2×2；此刻的时间轴同样 48dp。 */
const HOME_SUB_ICON_SIZE = 48;
const HOME_SUB_ICON_GAP = 6;
/** 主图标与子图标之间留 8dp，保持“手绘小群像”而不是表格。 */
const HOME_ICON_CLUSTER_GAP = 8;
/** 手绘纸片底：透明度 ≤0.25，只托住图标，不形成白色大卡。 */
const HOME_PAPER_OPACITY = 0.16;
const HOME_PAPER_STROKE_OPACITY = 0.12;
const HOME_HORIZONTAL_PADDING = 20;
const HOME_GREETING_FLEX = 1.1;
const HOME_ZONES_FLEX = 2.2;
const HOME_FLEX_TOTAL = HOME_GREETING_FLEX + HOME_ZONES_FLEX;
/**
 * 问候卡高度上限：800×1280 上按比例算出的 394dp 会把卡片撑成一块空地，
 * 上限 228dp 让多余高度回到四区，而不是留在卡里当空白。
 * 393×873 上实际取 228dp（屏幕高度约 26%），云团同时放大到 100dp。
 */
const HOME_GREETING_MAX_HEIGHT = 228;
/** 极矮屏仍要放得下时钟 + 白云一行；同时不许挤掉四区（见 flexHeight × 0.45）。 */
const HOME_GREETING_MIN_HEIGHT = 132;
/**
 * 问候卡云团：高度占比 0.46、绝对上限 96dp。旧版 70dp 上限在 228dp 的卡里
 * 只剩约 58dp 的实际绘制高度，卡片中间看起来是空的。
 */
const HOME_PORTRAIT_RATIO = 0.46;
const HOME_PORTRAIT_MAX = 96;
/** 宽屏 1×4 卡片的高度上限（相对宽度），保证卡片接近方形。 */
const HOME_WIDE_CELL_MAX_ASPECT = 1.12;

/**
 * 首页九种原手绘图标（旧九宫格的每个入口都保留自己的插画）。
 * 大图标 = 该区代表入口，小图标行 = 该区其余入口；四张卡全部直接渲染
 * `assets/vector/images/icon-*.svg`，不再用“云团 + 道具”替代。
 * `我的` 使用手绘齿轮 `icon-profile-gear`，不是旧的扁平金齿轮。
 */
const HOME_ZONE_ICONS: Record<HomeIconName, VectorImage> = {
  'icon-chat-bubble': vectorHomeIcons.chatBubble,
  'icon-memory': vectorHomeIcons.memory,
  'icon-correspondence': vectorHomeIcons.letter,
  'icon-wallet': vectorHomeIcons.wallet,
  'icon-schedule': vectorHomeIcons.schedule,
  'icon-gift': vectorHomeIcons.gift,
  'icon-focus': vectorHomeIcons.focus,
  'icon-timeline': vectorHomeIcons.timeline,
  'icon-profile-gear': IconProfileGear,
};

const ChatBubbleIcon = vectorHomeIcons.chatBubble;

/**
 * 手绘纸片的轮廓：四边都不是直线，转角也不等半径，叠在图标后面只露出
 * 一点点“纸角”。填充透明度 0.2（HOME_PAPER_OPACITY），是纸片/玻璃底而
 * 不是白色圆角大卡；描边用蓝色并压到 0.22，只做很轻的铅笔感轮廓。
 */
const PAPER_SCRAP_PATH =
  'M9 22 C14 9 28 4 39 8 C48 1 61 3 70 9 C80 4 91 13 93 25 '
  + 'C99 35 94 47 96 59 C99 72 92 86 79 91 C69 97 55 92 45 95 '
  + 'C33 99 19 92 15 80 C10 70 14 58 8 48 C2 38 4 29 9 22 Z';

function PaperScrap({ size, soft = false, tilt }: { size: number; soft?: boolean; tilt: number }) {
  // 子图标只有 48dp，纸片会抢走形状辨识度；主图标保留一角纸片即可。
  if (soft) return null;
  // 纸片只从图标右下角露出来，不做整块背景，也不画闭合边框，避免又变成
  // “图标后面的小卡片”。尺寸约为图标的 0.62，旋转 3–8°。
  const patchSize = Math.round(size * 0.62);
  const bleed = Math.max(1, Math.round(size * 0.02));
  return (
    <View
      pointerEvents="none"
      style={[
        styles.paperScrap,
        {
          bottom: -bleed,
          height: patchSize,
          right: -bleed,
          transform: [{ rotate: `${tilt * 2.6}deg` }],
          width: patchSize,
        },
      ]}
    >
      <Svg height={patchSize} viewBox="0 0 100 100" width={patchSize}>
        <Path
          d={PAPER_SCRAP_PATH}
          fill={colors.cardSolid}
          fillOpacity={HOME_PAPER_OPACITY}
          stroke={colors.actionInfo}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity={HOME_PAPER_STROKE_OPACITY * 0.4}
          strokeWidth={1.6}
        />
      </Svg>
    </View>
  );
}

/** 每片纸的倾斜角略有差异，避免九个图标像同一张模板印出来的。 */
const paperTilt = (index: number) => [1.8, -1.6, 1.2, -2.1, 0.9][index % 5];

type ZoneSubIconProps = {
  clock: SharedValue<number>;
  index: number;
  name: HomeIconName;
  size: number;
  subIndex: number;
  zoneKey: HomeZoneKey;
};

/**
 * 子图标单独成组件：`useZoneMotion(zoneKey, subIndex)` 是 hook，不能在
 * `.map` 里按条件调用。扇出由同一个 progress 派生，不新起计时器。
 */
function ZoneSubIcon({ clock, index, name, size, subIndex, zoneKey }: ZoneSubIconProps) {
  const motion = useZoneMotion(zoneKey, subIndex);
  const SubIcon = HOME_ZONE_ICONS[name];
  return (
    <IdleMotif
      clock={clock}
      index={index + 2 + subIndex}
      period={idle.floatPeriod}
      style={[styles.zoneSubCell, { height: size, width: size }]}
      translateY={idle.toolLift}
    >
      <Animated.View style={[styles.zoneSubMotion, { height: size, width: size }, motion.motionStyle]}>
        <PaperScrap size={size} soft tilt={paperTilt(index + subIndex + 1)} />
        <SubIcon height={size} width={size} />
      </Animated.View>
    </IdleMotif>
  );
}

type ZoneClusterProps = {
  zone: HomeZone;
  index: number;
  idleClock: SharedValue<number>;
  iconSize: number;
  subIconSize: number;
  subGridSize: number;
  compactHeight: boolean;
  skyLabelStyle: TextStyle;
  onPress: () => void;
};

/**
 * 一整个区作为一个动画对象：主图标是页面锚点，整簇负责淡出/退后。
 * 主图标 1→1.32 + 弧线上浮只挂在 motion 内层；文字不参与缩放。
 */
function ZoneCluster({
  zone,
  index,
  idleClock,
  iconSize,
  subIconSize,
  subGridSize,
  compactHeight,
  skyLabelStyle,
  onPress,
}: ZoneClusterProps) {
  const anchor = useMorphAnchor(zone.key);
  const zoneMotion = useZoneMotion(zone.key);
  const MainIcon = HOME_ZONE_ICONS[zone.icon];
  const hasSubIcons = zone.subIcons.length > 0;
  const subGridWidth = zone.subIcons.length > 1 ? subGridSize : subIconSize;
  const clusterWidth = hasSubIcons
    ? iconSize + HOME_ICON_CLUSTER_GAP + subGridWidth
    : iconSize;
  return (
    <IdleMotif
      clock={idleClock}
      index={index}
      period={idle.floatPeriod}
      style={[styles.zoneCluster, { width: clusterWidth }]}
      translateY={idle.iconAreaLift}
    >
      <Animated.View style={[styles.zoneFade, zoneMotion.fadeStyle]}>
        <Squash
          accessibilityLabel={`${zone.label}，${zone.hint}`}
          accessibilityRole="button"
          hitSlop={8}
          onPress={onPress}
          style={styles.zonePress}
        >
          <View style={[styles.zoneArtRow, { gap: HOME_ICON_CLUSTER_GAP }]}>
            <IdleMotif
              clock={idleClock}
              index={index + 1}
              period={idle.floatPeriod}
              rotateDeg={idle.wobbleDegrees}
              style={[styles.zoneArt, { height: iconSize, width: iconSize }]}
            >
              <Animated.View
                style={[
                  styles.zoneMainMotion,
                  { height: iconSize, width: iconSize },
                  zoneMotion.motionStyle,
                ]}
              >
                <View
                  onLayout={anchor.onLayout}
                  ref={anchor.ref}
                  style={[styles.zoneAnchor, { height: iconSize, width: iconSize }]}
                >
                  <PaperScrap size={iconSize} tilt={paperTilt(index)} />
                  <MainIcon height={iconSize} width={iconSize} />
                </View>
              </Animated.View>
            </IdleMotif>
            {hasSubIcons ? (
              <View
                style={[
                  styles.zoneSubGrid,
                  { gap: HOME_SUB_ICON_GAP, width: subGridWidth },
                ]}
              >
                {zone.subIcons.map((name, subIndex) => (
                  <ZoneSubIcon
                    key={name}
                    clock={idleClock}
                    index={index}
                    name={name}
                    size={subIconSize}
                    subIndex={subIndex}
                    zoneKey={zone.key}
                  />
                ))}
              </View>
            ) : null}
          </View>
          <Text numberOfLines={1} style={[styles.featureLabel, skyLabelStyle]}>
            {zone.label}
          </Text>
          {compactHeight ? null : (
            <Text numberOfLines={1} style={[styles.featureHint, skyLabelStyle]}>
              {zone.hint}
            </Text>
          )}
        </Squash>
      </Animated.View>
    </IdleMotif>
  );
}

function HomeClock({
  active,
  compact,
  hideDetail,
  weatherText,
}: {
  active: boolean;
  compact: boolean;
  hideDetail: boolean;
  weatherText: string;
}) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleNextMinute = () => {
      const delay = 60_000 - (Date.now() % 60_000) + 50;
      timer = setTimeout(() => {
        setNow(new Date());
        scheduleNextMinute();
      }, delay);
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      if (timer !== undefined) clearTimeout(timer);
      setNow(new Date());
      scheduleNextMinute();
    });

    setNow(new Date());
    scheduleNextMinute();
    return () => {
      subscription.remove();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [active]);

  const timeText = formatChineseTime(now);
  const dateText = formatChineseDate(now);

  return (
    <View style={styles.clockRow}>
      <Text
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        numberOfLines={1}
        style={[styles.time, compact ? styles.timeCompact : null]}
      >
        {timeText}
      </Text>
      {/*
        日期 + 天气固定中文格式（周二 / 12月8日），不依赖设备 locale；日期单独
        占一行、单行收尾：内容再长也只缩字，不再换行把卡片顶高。
      */}
      {hideDetail ? null : (
        <CrossFade
          contentKey={`${dateText} · ${weatherText}`}
          style={styles.clockDetail}
        >
          <Text
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            numberOfLines={1}
            style={[styles.date, compact ? styles.dateCompact : null]}
          >
            {dateText} · {weatherText}
          </Text>
        </CrossFade>
      )}
    </View>
  );
}

function BaiyunPortrait({
  active,
  mood,
  cloudForm,
  size = 70,
}: {
  active: boolean;
  mood: AssistantMoodId;
  cloudForm?: AssistantState['cloudForm'];
  size?: number;
}) {
  const moodBounce = useRef(new RNAnimated.Value(1)).current;
  const previousMood = useRef(mood);
  const StatusArt = getVectorAssistantPortrait(mood, cloudForm);
  const artSize = size + 10;

  useEffect(() => {
    if (previousMood.current === mood) {
      return;
    }

    previousMood.current = mood;
    moodBounce.setValue(0.9);
    RNAnimated.spring(moodBounce, {
      toValue: 1,
      speed: 22,
      bounciness: 12,
      useNativeDriver: true,
    }).start();
  }, [mood, moodBounce]);

  return (
    <RNAnimated.View
      style={[
        styles.aiPortraitSurfaceFrame,
        { height: size, width: size },
        {
          transform: [{ scale: moodBounce }],
        },
      ]}
    >
      {/* 云形态换图不再硬切：旧图留在下层，新图 320ms 淡入（REFRESH_CONTINUITY_PLAN L1-1）。 */}
      <CrossFade
        contentKey={`cloud-${cloudForm ?? 'default'}`}
        fill
        style={{ height: size, width: size }}
      >
        {StatusArt ? (
          // The vector portrait breathes with the greeting card; only the cloud
          // body moves so the face stays readable.
          <Breathing style={[styles.aiPortraitSurface, { height: artSize, width: artSize }]}>
            <StatusArt height={size} width={size} />
          </Breathing>
        ) : (
          // A mood without vector art still falls back to the original PNG.
          <JunLuoPortraitSurface
            active={active}
            source={getAssistantPortrait(mood, cloudForm)}
            style={[styles.aiPortraitSurface, { height: artSize, width: artSize }]}
          />
        )}
      </CrossFade>
    </RNAnimated.View>
  );
}

export function HomeScreen({
  active,
  backgroundActive = true,
  backgroundReadability,
  backgroundSettings,
  navigate,
  skyTheme,
  weatherAnimationsEnabled,
  weatherAnimationsReady = true,
}: Props) {
  const { chatConnection, chatKey, lifeCreativeConnection, lifeCreativeKey, loaded: aiConfigLoaded, profile } = useAiConfigPreferences();
  const lifeCreativeConnectionForUse = lifeCreativeConnection ?? chatConnection;
  const lifeCreativeKeyForUse = lifeCreativeConnection ? lifeCreativeKey : chatKey;
  const readability = backgroundReadability;
  const [assistantStatus, setAssistantStatus] = useState(DEFAULT_ASSISTANT_STATE);
  const assistantDisplayVersionRef = useRef({ version: 0, updatedAt: 0, dataEpoch: null as number | null });
  const homeMountSpanRef = useRef<ReturnType<typeof beginRuntimeWorkload>>(null);
  const sky = skyTheme;
  const weather = useWeather(active);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // 根视图铺满屏幕（含状态栏），而 useWindowDimensions().height 不含状态栏，
  // 直接拿它算会少算约一个状态栏高度。首帧按 window + 状态栏兜底，之后用实测值。
  const [measuredPageHeight, setMeasuredPageHeight] = useState(0);
  const pageHeight = measuredPageHeight > 0 ? measuredPageHeight : height + (insets.top || 0);

  // 首页禁止滚动（HOME_REDESIGN.md 三）：可用高度 = 页面 − 安全区 − 上下内边距。
  const provisionalGap = space.md;
  const provisionalAvailable = Math.max(0, pageHeight - insets.top - insets.bottom - provisionalGap * 2);
  const compactHeight = provisionalAvailable < HOME_COMPACT_HEIGHT;
  const pageGap = compactHeight ? space.sm : space.md;
  const pageInnerHeight = Math.max(0, pageHeight - insets.top - insets.bottom - pageGap * 2);
  const flexHeight = Math.max(0, pageInnerHeight - HOME_ACTION_HEIGHT - pageGap * 2);
  // 首页竖屏锁定，所以 1×4 只用于横屏/方形（宽 > 高）。
  // 800×1280 这类竖屏宽设备走 2×2：1×4 时四张卡被宽度限制成 ~171dp 宽、
  // 高度最多 ~191dp，1120dp 的可用高度里必然剩下约 690dp 的竖向空白。
  const wide = width > height;
  // 内容列封顶并居中（与 layout.maxContentWidth 一致），800dp 宽屏不再把四区拉散。
  const contentWidth = Math.max(
    0,
    Math.min(width - HOME_HORIZONTAL_PADDING * 2, layout.maxContentWidth),
  );

  // 问候卡高度首帧就定死：flex 1.1 分到的高度，再夹在 [下限, 上限] 之间。
  // 实际高度用 minHeight/maxHeight 双双夹住，内容再长也撑不开 —— 卡片不会在启动
  // 十几秒后因为内容测量再变高，内容只影响卡内对齐（超出部分由 overflow 收住）。
  const greetingMinHeight = Math.round(Math.min(HOME_GREETING_MIN_HEIGHT, flexHeight * 0.45));
  const idealGreetingHeight = flexHeight * (HOME_GREETING_FLEX / HOME_FLEX_TOTAL);
  // 日期行已固定单行（不换行），高度预算不再需要为第二行留 allowance。
  const greetingHeight = Math.min(
    HOME_GREETING_MAX_HEIGHT,
    Math.max(greetingMinHeight, idealGreetingHeight),
  );
  const compactGreeting = greetingHeight < 200;
  const zonesHeight = Math.max(0, flexHeight - greetingHeight);
  const showBackgroundStatus = greetingHeight >= 220;
  const portraitSize = Math.max(
    44,
    Math.min(HOME_PORTRAIT_MAX, Math.round(greetingHeight * HOME_PORTRAIT_RATIO)),
  );

  const columns = wide ? 4 : 2;
  const rows = wide ? 1 : 2;
  const cellW = Math.max(0, (contentWidth - pageGap * (columns - 1)) / columns);
  // 1×4 高度跟着宽度走并封顶 1.12×宽（不被 zonesHeight 拉成细长条）；
  // 2×2 按区容器均分：800×1280 上 354×424dp（宽:高 ≈ 0.83），
  // 360×640 上 154×154dp、393×873 上 170×222dp，都不再留竖向空白。
  const cellH = wide
    ? Math.min(Math.max(0, zonesHeight), cellW * HOME_WIDE_CELL_MAX_ASPECT)
    : Math.max(0, (zonesHeight - pageGap * (rows - 1)) / rows);
  // 图标尺寸 = min(cellW, cellH) × 比例，另按四区可用高度给一个下限，
  // 再夹在 [96, 108]；极矮屏也保底 96dp（HOME_HANDDRAWN.md：图标是主角）。
  const zoneIconFromCell = Math.min(cellW, cellH) * HOME_ZONE_ICON_RATIO;
  const zoneIconSize = Math.max(
    HOME_ZONE_ICON_MIN,
    Math.min(
      HOME_ZONE_ICON_MAX,
      Math.round(Math.max(zoneIconFromCell, zonesHeight * 0.24)),
    ),
  );
  // 生活区四枚子图标并排 2×2，单枚 48dp；此刻的时间轴也是同一尺寸。
  const zoneSubIconSize = HOME_SUB_ICON_SIZE;
  const zoneSubGridSize = zoneSubIconSize * 2 + HOME_SUB_ICON_GAP;
  // 2×2 的阅读顺序：白云 / 生活，此刻 / 我的；横屏 1×4 时只有一行。
  const zoneRows = Array.from({ length: rows }, (_, rowIndex) =>
    HOME_ZONES.slice(rowIndex * columns, rowIndex * columns + columns),
  );
  const skyLabelStyle = getOverlayTextStyle(readability.exposedLabelText);

  const zoneActions: Record<HomeZoneKey, () => void> = {
    baiyun: () => navigate('chat'),
    life: () => navigate('life'),
    now: () => navigate('now'),
    profile: () => navigate('settings'),
  };
  // One ambient clock drives all four zones. Individual icons only add phase, so
  // the whole page stays at three looping drivers (this, the cloud, sparkles).
  const idleClock = useIdleClock({ period: idle.floatPeriod });
  // Morph hand-off into the chat composer (MOTION_DESIGN.md §2.8): the greeting
  // and zones rise into the sky on a trailing schedule while the chat pill hands
  // its geometry to the composer bar. Every style is identity when idle, so a
  // screen that never morphs is unaffected.
  const greetingExit = useMorphExit({ start: 0.06, end: 0.55, rise: -morphTiming.rise });
  const zonesExit = useMorphExit({ start: 0.1, end: 0.6, rise: -morphTiming.rise * 0.8 });
  const chatExit = useMorphExit({ start: 0, end: 0.055, rise: -morphTiming.rise * 0.3 });
  const chatSource = useMorphRect('source');
  // Hub expansion (MOTION_DESIGN.md §2.10): the zones stop using one whole-block
  // exit and switch to per-zone motion so the selected icon can grow while the
  // other three recede. Chat keeps the original `zonesExit` untouched.
  const morphState = useMorph();
  const hubMorphing = morphState.kind === 'hub';
  const zonesExitStyle = hubMorphing ? undefined : zonesExit;
  const veilColor = sky.colors[sky.colors.length - 1];
  const veilColors = useMemo(
    () => [
      morphWithAlpha(veilColor, 0),
      morphWithAlpha(veilColor, 0.38),
      morphWithAlpha(veilColor, 0.38),
      morphWithAlpha(veilColor, 0),
    ] as const,
    [veilColor],
  );
  const veilStyle = useMorphVeil(veilColor);
  const weatherText = weather.isLoading
    ? '天气读取中'
    : formatChineseWeatherLine({
        placeLabel: weather.placeLabel,
        label: weather.label,
        temperature: weather.temperature,
      });
  const displayedWeatherKind = weatherAnimationsEnabled ? weather.kind : 'clear';
  const showAssistantState = async (state: AssistantState, isCurrent: () => boolean) => {
    const dataEpoch = captureBackupRestoreDataEpoch();
    const previous = assistantDisplayVersionRef.current;
    if (!isCurrent() || dataEpoch === null
      || (previous.dataEpoch === dataEpoch && state.updatedAt < previous.updatedAt)) return;
    const version = previous.version + 1;
    assistantDisplayVersionRef.current = { version, updatedAt: state.updatedAt, dataEpoch };
    const canDisplay = () => isCurrent() && version === assistantDisplayVersionRef.current.version
      && canCommitBackupRestoreDataEpoch(dataEpoch);
    // Resolve the portrait before publishing: an awake state may still contain yesterday's sleep mood.
    const affect = state.lifeMode === 'sleeping' ? null : await loadJunluoAffectState().catch(() => null);
    if (!canDisplay()) return;
    setAssistantStatus(current => {
      if (!canDisplay()) return current;
      const moodId = state.lifeMode === 'sleeping' ? 'asleep'
        : affect ? resolveBaiyunPortraitState({ affect, sleeping: false })
          : current.moodId === 'asleep' ? DEFAULT_ASSISTANT_STATE.moodId : current.moodId;
      return { ...getHomeAssistantDisplayState(state, Date.now(), weather), moodId };
    });
  };

  useEffect(() => {
    const span = beginRuntimeWorkload('home.mount_lifetime');
    homeMountSpanRef.current = span;
    return () => {
      span?.finish('cancelled');
      if (homeMountSpanRef.current === span) homeMountSpanRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    let current = true;
    let readVersion = 0;
    const reload = () => {
      const version = ++readVersion;
      void loadAssistantState().then(state => {
        if (current && version === readVersion) void showAssistantState(state, () => current && version === readVersion);
      }).catch(() => undefined);
    };
    reload();
    const unsubscribe = subscribeAssistantStateChanged((state) => {
      const version = ++readVersion;
      if (current) void showAssistantState(state, () => current && version === readVersion);
    });
    const unsubscribeUpdating = subscribeNearStatusUpdating(reload);
    return () => {
      current = false;
      unsubscribe();
      unsubscribeUpdating();
    };
  }, [active, weather.error, weather.isLoading, weather.kind, weather.temperature]);

  useEffect(() => {
    if (!active || !aiConfigLoaded) return;
    let current = true;
    const refreshState = async () => {
      const dataEpoch = captureBackupRestoreDataEpoch();
      if (dataEpoch === null) return;
      const automaticRemoteAiEnabled = isAutomaticRemoteAiAllowed(
        await loadAutomaticRemoteAiPolicy(),
      );
      const startedAt = devNow();
      const preflight = await runBackupProtectedTask(async () => true);
      if (!preflight.ran || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      const refreshed = await refreshAssistantLifeState({
        apiKey: automaticRemoteAiEnabled ? lifeCreativeKeyForUse : undefined,
        connection: automaticRemoteAiEnabled ? lifeCreativeConnectionForUse : undefined,
        dataEpoch,
        profile,
      });
      if (!canCommitBackupRestoreDataEpoch(dataEpoch)) return;
      devLogHomePerf('assistant-state-refresh', {
        ms: Math.round(devNow() - startedAt),
        lifeMode: refreshed.lifeMode,
        sourceType: refreshed.sourceType,
      });
      if (current) await showAssistantState(refreshed, () => current && canCommitBackupRestoreDataEpoch(dataEpoch));
    };

    void refreshState().catch(() => undefined);
    return () => {
      current = false;
    };
  }, [active, aiConfigLoaded, lifeCreativeConnectionForUse, lifeCreativeKeyForUse, profile]);

  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expireText = () => setAssistantStatus(state => getHomeAssistantDisplayState(state, Date.now(), weather));
    const scheduleDisplayDeadline = () => {
      expireText();
      const now = Date.now();
      const writtenAt = assistantStatus.textUpdatedAt ?? 0;
      const expiresAt = writtenAt + NEAR_STATUS_INTERVAL_MS;
      const nextRotationAt = (Math.floor(now / HOME_ASSISTANT_FALLBACK_ROTATION_MS) + 1)
        * HOME_ASSISTANT_FALLBACK_ROTATION_MS;
      const nextAt = assistantStatus.lifeMode !== 'sleeping'
        && writtenAt > 0 && writtenAt <= now && expiresAt > now
        ? expiresAt
        : nextRotationAt;
      timer = setTimeout(scheduleDisplayDeadline, Math.max(1, nextAt - now));
    };
    // One display-only timer: first withdraw an expired model draft, then rotate local copy by time slot.
    scheduleDisplayDeadline();
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      if (timer !== undefined) clearTimeout(timer);
      scheduleDisplayDeadline();
    });
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      subscription.remove();
    };
  }, [active, assistantStatus.lifeMode, assistantStatus.textUpdatedAt, assistantStatus.sleepNearStatus,
    weather.error, weather.isLoading, weather.kind, weather.temperature]);

  useEffect(() => {
    if (!active || !lifeCreativeConnectionForUse || !lifeCreativeKeyForUse.trim()) return;
    let current = true;
    const timerId = setTimeout(() => {
      void observeRuntimeWorkload('home.focus_invite_prepare', async () => {
        if (!isAutomaticRemoteAiAllowed(await loadAutomaticRemoteAiPolicy())) return;
        const dataEpoch = captureBackupRestoreDataEpoch();
        if (dataEpoch === null) return;
        const prepared = await runBackupProtectedTask(async () => {
          if (!current || !(await canOfferFocusInvite())) return null;
          return true;
        });
        if (
          !prepared.ran
          || !prepared.value
          || !current
          || !canCommitBackupRestoreDataEpoch(dataEpoch)
        ) return;
        const currentState = await refreshAssistantLifeState({
          apiKey: lifeCreativeKeyForUse,
          connection: lifeCreativeConnectionForUse,
          dataEpoch,
          profile,
        }).catch(() => loadAssistantState());
        if (
          !current
          || currentState.lifeMode === 'sleeping'
          || !canCommitBackupRestoreDataEpoch(dataEpoch)
        ) return;
        const invitation = await generateFocusInvitation({
          apiKey: lifeCreativeKeyForUse,
          previousState: currentState,
          connection: lifeCreativeConnectionForUse,
          profile,
          skipGlobalCognition: true,
        });
        if (!current || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
        const offered = await runBackupRestoreDataEpochCommit(dataEpoch, async () => {
          if (!current || !(await canOfferFocusInvite())) return false;
          await markFocusInviteOffered();
          return true;
        });
        if (!offered.committed || !offered.value || !canCommitBackupRestoreDataEpoch(dataEpoch) || !invitation) return;
        void showAssistantState(currentState, () => current && canCommitBackupRestoreDataEpoch(dataEpoch));
        Alert.alert('我想一起专注', invitation.message, [
          { text: '先不要', style: 'cancel' },
          {
            text: '一起',
            onPress: () => {
              void (async () => {
                const saved = await runBackupRestoreDataEpochCommit(dataEpoch, () =>
                  savePendingFocusInvite({
                    baiyunActivity: invitation.baiyunActivity,
                    readingId: invitation.readingId,
                    readingActivityId: invitation.readingActivityId,
                    createdAt: Date.now(),
                    message: invitation.message,
                    mode: 'cowork',
                  }),
                );
                if (!saved.committed || !canCommitBackupRestoreDataEpoch(dataEpoch)) return;
                navigate('focus');
              })().catch(() => undefined);
            },
          },
        ]);
      });
    }, 45 * 1000);
    return () => {
      current = false;
      clearTimeout(timerId);
    };
  }, [active, lifeCreativeConnectionForUse, lifeCreativeKeyForUse, navigate, profile]);


  return (
    <BackgroundSurface active={backgroundActive}
      effectsReady={weatherAnimationsReady}
      settings={backgroundSettings}
      skyTheme={sky}
      weatherKind={FORCE_DIAGNOSTIC_HOME_DUST ? 'dust' : FORCE_DIAGNOSTIC_HOME_FOG ? 'fog' : FORCE_DIAGNOSTIC_HOME_HAIL ? 'hail' : FORCE_DIAGNOSTIC_HOME_SNOW ? 'snow' : FORCE_DIAGNOSTIC_HOME_RAIN ? 'rain' : displayedWeatherKind}
    >
      <View
        onLayout={(event) => {
          const ph = Math.round(event.nativeEvent.layout.height);
          setMeasuredPageHeight((current) => (current === ph ? current : ph));
        }}
        style={[
          styles.page,
          {
            gap: pageGap,
            paddingBottom: (insets.bottom || 0) + pageGap,
            paddingTop: (insets.top || 0) + pageGap,
          },
        ]}
      >
        {/* 第一层：问候卡（时钟 + 白云状态）；高度由 flex 1.1 比例 + 上下限夹死 */}
        <Animated.View
          style={[
            styles.greetingSection,
            styles.sectionColumn,
            { maxHeight: greetingHeight, minHeight: greetingHeight },
            greetingExit,
          ]}
        >
          <View
            style={[
              styles.greetingCard,
              {
                gap: compactHeight ? space.xs : space.sm,
                paddingVertical: space.sm,
              },
            ]}
          >
            <HomeClock
              active={active}
              compact={compactGreeting}
              hideDetail={compactHeight}
              weatherText={weatherText}
            />
            <View style={styles.aiCard}>
              <View pointerEvents="none" style={styles.aiSparkles}>
                <SparkleField
                  count={5}
                  peakOpacity={0.5}
                  period={idle.sparklePeriod}
                  size={124}
                />
              </View>
              <ScalePressable
                accessibilityLabel="查看白云日记"
                accessibilityRole="button"
                onPress={() => navigate('assistant-diary')}
              >
                <BaiyunPortrait
                  active={active}
                  cloudForm={assistantStatus.cloudForm}
                  mood={assistantStatus.moodId}
                  size={portraitSize}
                />
              </ScalePressable>
              <View style={styles.aiCopy}>
                <ScalePressable accessibilityRole="button" onPress={() => navigate('assistant-diary')}>
                  <CrossFade contentKey={`title-${assistantStatus.title}`} separate>
                    <Text adjustsFontSizeToFit minimumFontScale={0.8} numberOfLines={1} style={styles.aiTitle}>
                      {assistantStatus.title}
                    </Text>
                  </CrossFade>
                </ScalePressable>
                <CrossFade contentKey={`activity-${assistantStatus.activity}`} separate>
                  <Text
                    ellipsizeMode="tail"
                    numberOfLines={compactHeight ? 1 : 2}
                    style={styles.aiStatus}
                  >
                    {assistantStatus.activity}
                  </Text>
                </CrossFade>
                {showBackgroundStatus ? <HomeBackgroundAiStatus active={active} /> : null}
              </View>
            </View>
          </View>
        </Animated.View>

        {/*
          第二层：四区入口；宽 > 高（横屏/方形）走 1×4，竖屏走 2×2。
          没有白卡：图标直接浮在天空上，只垫一片透明度 ≤0.25 的手绘纸片；
          生活区的四枚子图标排在主图标右侧 2×2，此刻的时间轴单列并排。
        */}
        <Animated.View
          style={[
            styles.zonesSection,
            styles.sectionColumn,
            zonesExitStyle,
          ]}
        >
          <Animated.View pointerEvents="none" style={[styles.zoneVeil, veilStyle]}>
            <LinearGradient
              colors={veilColors}
              end={{ x: 1, y: 0.5 }}
              locations={[0, 0.18, 0.82, 1]}
              start={{ x: 0, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
          {zoneRows.map((rowZones, rowIndex) => (
            <View
              key={`zone-row-${rowIndex}`}
              style={[styles.zoneRow, { gap: pageGap }]}
            >
              {rowZones.map((zone, columnIndex) => {
                const index = rowIndex * columns + columnIndex;
                return (
                  <ZoneCluster
                    key={zone.key}
                    zone={zone}
                    index={index}
                    idleClock={idleClock}
                    iconSize={zoneIconSize}
                    subIconSize={zoneSubIconSize}
                    subGridSize={zoneSubGridSize}
                    compactHeight={compactHeight}
                    skyLabelStyle={skyLabelStyle}
                    onPress={zoneActions[zone.key]}
                  />
                );
              })}
            </View>
          ))}
        </Animated.View>

        {/* 第三层：主动作，固定 56dp 触摸目标 */}
        <Animated.View
          style={[styles.sectionColumn, styles.chatSection, chatExit]}
        >
          <IdleMotif
            clock={idleClock}
            index={8}
            period={idle.floatPeriod}
            translateY={idle.chatLift}
          >
            <View ref={chatSource.ref} onLayout={chatSource.onLayout}>
              <Squash
                accessibilityLabel="来说说话吧"
                accessibilityRole="button"
                hitSlop={12}
                onPress={() => navigate('chat')}
                style={styles.chatEntry}
              >
                <ChatBubbleIcon height={28} style={styles.chatBubble} width={28} />
                <Text numberOfLines={1} style={styles.chatText}>
                  来说说话吧
                </Text>
              </Squash>
            </View>
          </IdleMotif>
        </Animated.View>
      </View>
    </BackgroundSurface>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    paddingHorizontal: HOME_HORIZONTAL_PADDING,
  },
  /** 三个分层的公共列约束：封顶 720dp 并居中（与 layout.maxContentWidth 一致）。 */
  sectionColumn: {
    alignSelf: 'center',
    maxWidth: layout.maxContentWidth,
    width: '100%',
  },
  greetingSection: {
    flex: 1.1,
    justifyContent: 'center',
    minHeight: 0,
  },
  greetingCard: {
    backgroundColor: HOME_CARD.card,
    borderColor: colors.outline,
    borderRadius: radius.xl,
    borderWidth: 1,
    flex: 1,
    justifyContent: 'center',
    overflow: 'hidden',
    paddingHorizontal: space.lg,
  },
  clockRow: {
    alignItems: 'flex-start',
    flexDirection: 'column',
    gap: 2,
  },
  clockDetail: {
    width: '100%',
  },
  time: {
    ...typeTokens.display,
    color: colors.text,
  },
  timeCompact: {
    ...typeTokens.headline,
  },
  date: {
    ...typeTokens.subtitle,
    color: HOME_CARD.body,
    flexShrink: 1,
    textAlign: 'left',
    width: '100%',
  },
  dateCompact: {
    ...typeTokens.caption,
  },
  aiCard: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.sm,
    minHeight: 0,
  },
  aiSparkles: {
    position: 'absolute',
    right: 8,
    top: -14,
  },
  aiPortraitSurfaceFrame: {
    overflow: 'visible',
  },
  aiPortraitSurface: {
    left: -5,
    position: 'absolute',
    top: -5,
  },
  aiCopy: {
    flex: 1,
    gap: 2,
    justifyContent: 'center',
    minWidth: 0,
  },
  aiTitle: {
    ...typeTokens.title,
    color: colors.text,
  },
  aiStatus: {
    ...typeTokens.body,
    color: HOME_CARD.body,
  },
  zonesSection: {
    alignItems: 'center',
    flex: 2.2,
    flexDirection: 'column',
    justifyContent: 'space-evenly',
    minHeight: 0,
    width: '100%',
  },
  zoneRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
  },
  zoneCluster: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoneFade: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoneMainMotion: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoneAnchor: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoneSubMotion: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoneVeil: {
    bottom: 0,
    left: -HOME_HORIZONTAL_PADDING,
    position: 'absolute',
    right: -HOME_HORIZONTAL_PADDING,
    top: 0,
  },
  zonePress: {
    alignItems: 'center',
    gap: 2,
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 48,
  },
  zoneArtRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  zoneArt: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoneSubGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  zoneSubCell: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  paperScrap: {
    position: 'absolute',
  },
  featureLabel: {
    ...typeTokens.subtitle,
    maxWidth: '100%',
    textAlign: 'center',
  },
  featureHint: {
    ...typeTokens.caption,
    maxWidth: '100%',
    textAlign: 'center',
  },
  chatSection: {
    justifyContent: 'center',
  },
  chatEntry: {
    alignItems: 'center',
    backgroundColor: HOME_CARD.card,
    borderColor: colors.outline,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: space.sm,
    height: HOME_ACTION_HEIGHT,
    justifyContent: 'center',
    minHeight: HOME_ACTION_HEIGHT,
    paddingHorizontal: space.lg,
  },
  chatText: {
    ...typeTokens.title,
    color: colors.text,
    flexShrink: 1,
    textAlign: 'center',
  },
  chatBubble: {
    height: 28,
    width: 28,
  },
});
