import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolateColor,
  makeMutable,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { colors } from '../../theme/colors';
import { curve, hubMorph, morph, springSpec, stagger } from '../../theme/motion';

/** Window-space rectangle (from `measureInWindow`). */
export type MorphRect = { x: number; y: number; width: number; height: number };
export type MorphPhase = 'idle' | 'forward' | 'back';
/** Which destination the current morph belongs to; gates chat-only overlays. */
export type MorphKind = 'chat' | 'hub';
export type HubSection = 'life' | 'now';

export type MorphController = {
  /** 0 = home resting state, 1 = destination resting state. */
  progress: SharedValue<number>;
  /** 1 while a morph is running, 0 at rest. Styles read this to stay identity. */
  active: SharedValue<number>;
  /** Where the morphing surface starts (measured by the source screen). */
  source: SharedValue<MorphRect | null>;
  /** Where it lands (measured by the destination screen). */
  target: SharedValue<MorphRect | null>;
  /** Three 0..1 values for the action droplets that split out of the bar. */
  drops: SharedValue<number>[];
  /** Window origin of the overlay host, so measured rects can be made local. */
  hostX: SharedValue<number>;
  hostY: SharedValue<number>;
  /** Hub anchors keyed by HOME_ZONES key (baiyun/life/now/profile). */
  anchors: SharedValue<Record<string, MorphRect>>;
  /**
   * Last measured host box per hub zone. The host can unmount and remount
   * mid-choreography (its local width resets to 0); the cache lets the page
   * style keep real geometry across a remount instead of flashing invisible.
   */
  boxes: SharedValue<Record<string, { w: number; h: number }>>;
  /** Which hand-off is running; chat overlays must check this. */
  kind: MorphKind | null;
  /** Shared mirrors of kind/hubScreen: worklets must not close over React state. */
  kindSync: SharedValue<MorphKind | null>;
  hubSync: SharedValue<HubSection | null>;
  /** Synchronous mirror of active, for render-frame decisions (state is async). */
  activeSync: React.MutableRefObject<boolean>;
  /** Destination hub for a `hub` morph. */
  hubScreen: HubSection | null;
  phase: MorphPhase;
  reducedMotion: boolean;
  forward: () => void;
  /** Start a hub morph immediately; does not wait for a target rect. */
  forwardHub: (screen: HubSection) => void;
  /** Reverse a morph. Pass the hub section to shrink a hub page back into its icon. */
  backward: (hubSection?: HubSection) => void;
  /** Destination screen calls this once its measured rect is published. */
  notifyReady: () => void;
};

const splitEasing = Easing.bezier(curve.enter[0], curve.enter[1], curve.enter[2], curve.enter[3]);
const glideEasing = Easing.bezier(curve.glide[0], curve.glide[1], curve.glide[2], curve.glide[3]);
const reverseEasing = Easing.bezier(curve.exit[0], curve.exit[1], curve.exit[2], curve.exit[3]);

/**
 * Mirror a cubic-bezier easing by reflecting its control points through
 * (0.5, 0.5): (x1, y1, x2, y2) -> (1 - x2, 1 - y2, 1 - x1, 1 - y1). Running a
 * segment on its mirror is the exact time-reverse of running it forwards, so a
 * mirrored chain retraces the forward velocity profile instead of inventing a
 * second one: every internal boundary keeps the velocity it had going forwards
 * (zero at the glide joins) instead of slamming into the next segment.
 */
function mirrorEasing(bezier: readonly number[]) {
  return Easing.bezier(1 - bezier[2], 1 - bezier[3], 1 - bezier[0], 1 - bezier[1]);
}
const flowMirrorEasing = mirrorEasing(curve.glide);
const leadMirrorEasing = mirrorEasing(curve.enter);

/**
 * One progress value for a whole shape-morph hand-off.
 *
 * The forward leg is `withSequence(lead @ curve.enter, flow @ curve.glide)`;
 * the reverse leg mirrors it — `flow @ mirror(glide), lead @ mirror(enter)` —
 * so the shrink retraces the growth along the same path at the same velocity
 * profile instead of running a separately-timed close/return. Every consumer
 * derives its own stages from `progress`, so the home exit, the bar travel and
 * the action split stay frame-locked instead of racing separate timers.
 *
 * Halting reduced motion jumps `progress` straight to the destination and never
 * registers the sequence, so the terminal layout is identical without motion.
 */
export function useMorphController(): MorphController {
  const progress = useSharedValue(0);
  const active = useSharedValue(0);
  const source = useSharedValue<MorphRect | null>(null);
  const target = useSharedValue<MorphRect | null>(null);
  const hostX = useSharedValue(0);
  const hostY = useSharedValue(0);
  const dropA = useSharedValue(0);
  const dropB = useSharedValue(0);
  const dropC = useSharedValue(0);
  const drops = useMemo(() => [dropA, dropB, dropC], [dropA, dropB, dropC]);
  const anchors = useSharedValue<Record<string, MorphRect>>({});
  const boxes = useSharedValue<Record<string, { w: number; h: number }>>({});
  const kindSync = useSharedValue<MorphKind | null>(null);
  const hubSync = useSharedValue<HubSection | null>(null);
  const reducedMotion = useReducedMotion();
  const [phase, setPhase] = useState<MorphPhase>('idle');
  const activeSync = useRef(false);
  const [kind, setKind] = useState<MorphKind | null>(null);
  const [hubScreen, setHubScreen] = useState<HubSection | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waitingForTarget = useRef(false);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);
  const stopReadyTimer = useCallback(() => {
    if (readyTimer.current !== null) {
      clearTimeout(readyTimer.current);
      readyTimer.current = null;
    }
  }, []);
  useEffect(() => () => {
    stopTimer();
    stopReadyTimer();
  }, [stopReadyTimer, stopTimer]);

  const finish = useCallback(() => {
    stopTimer();
    activeSync.current = false;
    active.value = 0;
    setPhase('idle');
    setKind(null);
    setHubScreen(null);
    kindSync.value = null;
    hubSync.value = null;
  }, [active, kindSync, hubSync, stopTimer]);

  /**
   * Runs the staged timeline. It waits for the destination to publish its rect
   * on a cold mount, otherwise the first frames would play behind the loading
   * shell and the hand-off would be invisible.
   */
  const startTimeline = useCallback(() => {
    stopReadyTimer();
    waitingForTarget.current = false;
    progress.value = withSequence(
      withTiming(0.12, { duration: morph.lead, easing: splitEasing }),
      withTiming(1, { duration: morph.flow, easing: glideEasing }, (done) => {
        // Finish on real completion, not a wall-clock timer: a blocked UI
        // thread delays the whole sequence, and a fixed timer would cut the
        // flow short (the page would unmount mid-shrink). This callback runs
        // on the UI thread, so finish() must cross back through runOnJS —
        // calling the captured JS closure directly crashes the process.
        if (done) runOnJS(finish)();
      }),
    );
    drops.forEach((drop, index) => {
      drop.value = 0;
      drop.value = withDelay(
        morph.split + index * stagger.step,
        withSpring(1, springSpec.bubble),
      );
    });
    timer.current = setTimeout(finish, morph.lead + morph.flow + 1000);
  }, [drops, finish, progress, stopReadyTimer]);

  const notifyReady = useCallback(() => {
    if (!waitingForTarget.current) return;
    startTimeline();
  }, [startTimeline]);

  const forward = useCallback(() => {
    activeSync.current = true;
    stopTimer();
    stopReadyTimer();
    cancelAnimation(progress);
    setPhase('forward');
    setKind('chat');
    setHubScreen(null);
    kindSync.value = 'chat';
    hubSync.value = null;
    progress.value = 0;
    if (reducedMotion) {
      waitingForTarget.current = false;
      progress.value = 1;
      drops.forEach((drop) => { drop.value = 1; });
      active.value = 0;
      setPhase('idle');
      setKind(null);
      kindSync.value = null;
      hubSync.value = null;
      return;
    }
    active.value = 1;
    drops.forEach((drop) => { drop.value = 0; });
    if (target.value) {
      startTimeline();
    } else {
      // Cold chat mount: hold the home screen and start as soon as the chat
      // composer reports its rect. The timeout is a safety net only.
      waitingForTarget.current = true;
      readyTimer.current = setTimeout(startTimeline, morph.ready);
    }
  }, [active, drops, kindSync, hubSync, progress, reducedMotion, startTimeline, stopReadyTimer, stopTimer]);

  /**
   * Hub expansion: the page anchor is already on screen (the main icon was
   * measured on home layout), so there is nothing to wait for. Starting at once
   * keeps the tap-to-growth causal. Missing anchors fall through to a hard cut
   * rather than growing a page out of the window's top-left corner.
   */
  const forwardHub = useCallback((screen: HubSection) => {
    if (!anchors.value[screen]) return;
    activeSync.current = true;
    stopTimer();
    stopReadyTimer();
    waitingForTarget.current = false;
    cancelAnimation(progress);
    setPhase('forward');
    setKind('hub');
    setHubScreen(screen);
    kindSync.value = 'hub';
    hubSync.value = screen;
    progress.value = 0;
    if (reducedMotion) {
      progress.value = 1;
      drops.forEach((drop) => { drop.value = 0; });
      active.value = 0;
      setPhase('idle');
      setKind(null);
      setHubScreen(null);
      kindSync.value = null;
      hubSync.value = null;
      return;
    }
    active.value = 1;
    drops.forEach((drop) => { drop.value = 0; });
    progress.value = withSequence(
      withTiming(0.12, { duration: morph.lead, easing: splitEasing }),
      withTiming(1, { duration: morph.flow, easing: glideEasing }, (done) => {
        if (done) runOnJS(finish)();
      }),
    );
    timer.current = setTimeout(finish, morph.lead + morph.flow + 1000);
  }, [active, anchors, drops, finish, kindSync, hubSync, progress, reducedMotion, stopReadyTimer, stopTimer]);

  const backward = useCallback((hubSection?: HubSection) => {
    activeSync.current = true;
    stopTimer();
    stopReadyTimer();
    waitingForTarget.current = false;
    cancelAnimation(progress);
    const from = progress.value;
    if (from <= 0.02) {
      // Barely started (or no morph was running): nothing to retrace. Land at
      // rest and clear any morph state so the route flip is a clean cut home.
      progress.value = 0;
      drops.forEach((drop) => { drop.value = 0; });
      finish();
      return;
    }
    setPhase('back');
    if (hubSection) {
      // Hub return: keep the page host mounted and shrink it back into the icon.
      // kind/hubScreen stay set until finish() so MorphHubHost does not unmount
      // the frame `screen` flips to home; the page then reverses through the same
      // progress-driven styles it grew with (CONTAINER_MORPH_PLAN §4.2 / §5.4).
      setKind('hub');
      setHubScreen(hubSection);
      kindSync.value = 'hub';
      hubSync.value = hubSection;
    } else {
      // Chat return: re-arm the chat hand-off for the reverse leg. The shell
      // gate in App.tsx keeps the chat host mounted and the ComposerMorphBar
      // overlay alive only while `kind === 'chat'`, so without this the settled
      // page would hard-cut (chat hidden, no bar to shrink) instead of
      // mirroring the open. finish() clears kind when the reverse lands.
      setKind('chat');
      setHubScreen(null);
      kindSync.value = 'chat';
      hubSync.value = null;
    }
    if (reducedMotion) {
      progress.value = 0;
      drops.forEach((drop) => { drop.value = 0; });
      active.value = 0;
      setPhase('idle');
      setKind(null);
      setHubScreen(null);
      kindSync.value = null;
      hubSync.value = null;
      return;
    }
    active.value = 1;
    if (!hubSection) {
      // Droplets only exist on the chat composer; a hub return has nothing to retract.
      drops.forEach((drop, index) => {
        drop.value = withDelay(
          (drops.length - 1 - index) * stagger.step,
          withTiming(0, { duration: morph.retract, easing: reverseEasing }),
        );
      });
    }
    // The reverse leg is the forward leg mirrored: the flow plays back on
    // mirror(curve.glide) and the lead closes on mirror(curve.enter), so the
    // shrink retraces the growth at the same velocity profile — no slam-to-stop
    // mid-way and no second timeline to drift out of sync with the open.
    if (from > 0.12) {
      // Mid-flight reversal: scale the flow segment by the distance actually
      // left so the rewind keeps speed instead of slow-motion.
      const flowMs = Math.max(80, Math.round(morph.flow * ((from - 0.12) / (1 - 0.12))));
      progress.value = withSequence(
        withTiming(0.12, { duration: flowMs, easing: flowMirrorEasing }),
        withTiming(0, { duration: morph.lead, easing: leadMirrorEasing }, (done) => {
          // Same completion-driven finish as the forward timelines: the mirror
          // starts whenever the UI thread gets to it, so the timer is only a
          // safety net and must never cut the shrink short.
          if (done) runOnJS(finish)();
        }),
      );
      timer.current = setTimeout(finish, flowMs + morph.lead + 1000);
    } else {
      // Reversed inside the lead: only the acknowledgement plays back.
      const leadMs = Math.max(40, Math.round(morph.lead * (from / 0.12)));
      progress.value = withTiming(0, { duration: leadMs, easing: leadMirrorEasing }, (done) => {
        if (done) runOnJS(finish)();
      });
      timer.current = setTimeout(finish, leadMs + 1000);
    }
  }, [active, drops, finish, kindSync, hubSync, progress, reducedMotion, stopReadyTimer, stopTimer]);

  return useMemo(() => ({
    progress,
    active,
    source,
    target,
    drops,
    hostX,
    hostY,
    anchors,
    boxes,
    kind,
    kindSync,
    hubSync,
    activeSync,
    hubScreen,
    phase,
    reducedMotion,
    forward,
    forwardHub,
    backward,
    notifyReady,
  }), [active, activeSync, anchors, boxes, backward, drops, forward, forwardHub, hostX, hostY, hubScreen, hubSync, kind, kindSync, notifyReady, phase, progress, reducedMotion, source, target]);
}

const noopController: MorphController = {
  progress: makeMutable(0),
  active: makeMutable(0),
  source: makeMutable<MorphRect | null>(null),
  target: makeMutable<MorphRect | null>(null),
  drops: [makeMutable(0), makeMutable(0), makeMutable(0)],
  hostX: makeMutable(0),
  hostY: makeMutable(0),
  anchors: makeMutable<Record<string, MorphRect>>({}),
  boxes: makeMutable<Record<string, { w: number; h: number }>>({}),
  kind: null,
  kindSync: makeMutable<MorphKind | null>(null),
  hubSync: makeMutable<HubSection | null>(null),
  activeSync: { current: false },
  hubScreen: null,
  phase: 'idle',
  reducedMotion: true,
  forward: () => undefined,
  forwardHub: () => undefined,
  backward: () => undefined,
  notifyReady: () => undefined,
};

const MorphContext = createContext<MorphController>(noopController);

export function MorphProvider({ controller, children }: { controller: MorphController; children: ReactNode }) {
  return <MorphContext.Provider value={controller}>{children}</MorphContext.Provider>;
}

/** Read the active morph controller. Safe outside a provider: no-op fallback. */
export function useMorph(): MorphController {
  return useContext(MorphContext);
}

/**
 * Measures a view in window space and publishes it to the controller.
 * Spread the returned props on the source pill / destination dock:
 *
 *   const source = useMorphRect('source');
 *   <View ref={source.ref} onLayout={source.onLayout} />
 */
export function useMorphRect(kind: 'source' | 'target') {
  const controller = useMorph();
  const ref = useRef<View>(null);
  const onLayout = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    node.measureInWindow((x, y, width, height) => {
      if (width <= 0 || height <= 0) return;
      const rect = { x, y, width, height };
      if (kind === 'source') controller.source.value = rect;
      else controller.target.value = rect;
    });
  }, [controller, kind]);
  return { ref, onLayout };
}

function clamp01(value: number) {
  'worklet';
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/** `withAlpha` twin used by the cloud veil; kept here so the morph owns its own colour. */
export function morphWithAlpha(hex: string, alpha: number): string {
  const normalized = hex.replace('#', '');
  const channel = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `#${normalized}${channel}`;
}

/**
 * Publishes a main icon's window rect into the controller's anchor table.
 * Home calls it for all four zones: life/now are page anchors, the other two
 * only give `useZoneMotion` a direction to push away from the selected zone.
 */
export function useMorphAnchor(key: string) {
  const { anchors } = useMorph();
  const ref = useRef<View>(null);
  const publish = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    node.measureInWindow((x, y, width, height) => {
      if (width <= 0 || height <= 0) return;
      const previous = anchors.value[key];
      if (previous && previous.x === x && previous.y === y
        && previous.width === width && previous.height === height) return;
      anchors.value = { ...anchors.value, [key]: { x, y, width, height } };
    });
  }, [anchors, key]);
  useEffect(() => {
    publish();
    const id = setInterval(publish, 600);
    return () => clearInterval(id);
  }, [publish]);
  return { ref, onLayout: publish };
}

type ZoneMotion = {
  /** Whole-cluster style: selected fades after the page covers it, others recede. */
  fadeStyle: StyleProp<ViewStyle>;
  /** Main icon arc (selected) or sub-icon fan (when `sub` is given). */
  motionStyle: StyleProp<ViewStyle>;
};

/**
 * Per-zone motion for the container-expansion morph.
 *
 * Cluster level (`sub` undefined): the selected zone only fades (0.44 → 0.58)
 * while its main icon follows the sine arc; the other zones scale to 0.84, rise
 * 20dp, fade to 0.12 and drift away from the selected zone.
 *
 * Sub level (`sub` number): the icon fans out along its quadrant direction,
 * shrinks to 0.9 and disappears before the selected cluster starts fading.
 *
 * Chat morphs (and idle) return identity so the existing `useMorphExit` timing
 * stays frame-identical; only `kind === 'hub'` drives these styles.
 */
export function useZoneMotion(zoneKey: string, sub?: number): ZoneMotion {
  const { progress, active, kindSync, hubSync, anchors } = useMorph();
  const { width } = useWindowDimensions();

  const fadeStyle = useAnimatedStyle(() => {
    if (!active.value || kindSync.value !== 'hub' || sub !== undefined) return {};
    const p = clamp01(progress.value);
    const selected = hubSync.value === zoneKey;
    if (selected) {
      const start = hubMorph.handoffStart;
      const end = hubMorph.handoffEnd;
      const opacity = p <= start ? 1 : p >= end ? 0 : 1 - (p - start) / (end - start);
      return { opacity };
    }
    const r = clamp01((p - hubMorph.recedeStart) / hubMorph.recedeSpan);
    const self = anchors.value[zoneKey];
    const target = hubSync.value ? anchors.value[hubSync.value] : undefined;
    let pushX = 0;
    let pushY = 0;
    if (self && target) {
      const dx = (self.x + self.width / 2) - (target.x + target.width / 2);
      const dy = (self.y + self.height / 2) - (target.y + target.height / 2);
      const length = Math.sqrt(dx * dx + dy * dy);
      if (length > 1) {
        pushX = (hubMorph.recedePush * r * dx) / length;
        pushY = (hubMorph.recedePush * r * dy) / length;
      }
    }
    return {
      opacity: 1 - (1 - hubMorph.recedeOpacity) * r,
      transform: [
        { translateX: pushX },
        { translateY: -hubMorph.recedeRise * r + pushY },
        { scale: 1 - (1 - hubMorph.recedeScale) * r },
      ],
    };
  });

  const motionStyle = useAnimatedStyle(() => {
    const p = clamp01(progress.value);
    const anchor = anchors.value[zoneKey];
    if (!active.value || kindSync.value !== 'hub') return {};

    if (sub !== undefined) {
      if (hubSync.value !== zoneKey) return {};
      const fan = clamp01(
        (p - hubMorph.fanStart - sub * hubMorph.fanStep) / hubMorph.fanSpan,
      );
      // Life sub icons sit in a 2×2 grid, so index selects the quadrant; the
      // single "now" timeline sits to the right of its main icon.
      const single = zoneKey === 'now';
      const dirX = single ? 1 : sub % 2 === 0 ? -1 : 1;
      const dirY = single ? -0.15 : sub < 2 ? -1 : 1;
      return {
        opacity: 1 - fan,
        transform: [
          { translateX: dirX * hubMorph.fanTravel * fan },
          { translateY: dirY * hubMorph.fanTravel * fan },
          { scale: 1 - (1 - hubMorph.fanScale) * fan },
        ],
      };
    }

    if (hubSync.value !== zoneKey || !anchor) return {};
    const t = clamp01(p / 0.42);
    const half = (anchor.width * hubMorph.scale) / 2;
    const cx = anchor.x + anchor.width / 2;
    const cy = anchor.y + anchor.height / 2;
    const min = hubMorph.margin + half;
    const max = width - hubMorph.margin - half;
    const wantCx = max < min ? width / 2 : Math.max(min, Math.min(max, cx));
    const inward = wantCx >= cx ? 1 : -1;
    return {
      transform: [
        {
          translateX:
            (wantCx - cx) * t + inward * hubMorph.bow * Math.sin(Math.PI * t),
        },
        { translateY: -hubMorph.lift * t },
        { scale: 1 + (hubMorph.scale - 1) * t },
      ],
    };
  });

  return { fadeStyle, motionStyle };
}

/**
 * Low-saturation cloud veil behind the four zones. It reads as depth-of-field
 * without a blur dependency: colours come from the current sky bottom, the
 * caller renders one full-width LinearGradient, and this hook only drives
 * opacity/scale from the shared progress. Identity for chat morphs and at rest.
 */
export function useMorphVeil(_skyColor: string) {
  const { progress, active, kindSync } = useMorph();
  return useAnimatedStyle(() => {
    if (!active.value || kindSync.value !== 'hub') return { opacity: 0, transform: [{ scale: 1 }] };
    const p = clamp01(progress.value);
    const r = clamp01((p - hubMorph.recedeStart) / hubMorph.recedeSpan);
    return {
      opacity: hubMorph.veil * r,
      transform: [{ scale: 1 + (hubMorph.veilScale - 1) * r }],
    };
  });
}

/**
 * Host for a hub page during the expansion morph. At rest it is a plain
 * full-screen host. While `kind === 'hub'` and this zone is the destination it
 * grows from the measured icon rect (scale s0, rounded paper edge) to the full
 * screen, following the same progress as the icon arc.
 */
export function MorphHubHost({
  zoneKey,
  style,
  children,
  pointerEvents,
}: {
  zoneKey: HubSection;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  pointerEvents?: ViewProps['pointerEvents'];
}) {
  const { active, progress, kindSync, hubSync, anchors, boxes, hostX, hostY } = useMorph();
  const width = useSharedValue(0);
  const height = useSharedValue(0);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    const h = event.nativeEvent.layout.height;
    width.value = w;
    height.value = h;
    // Cache the box on the controller so a remount (local width resets to 0)
    // can recover real geometry until the next layout pass lands.
    boxes.value = { ...boxes.value, [zoneKey]: { w, h } };
  }, [boxes, height, width, zoneKey]);

  const pageStyle = useAnimatedStyle(() => {
    if (!active.value || kindSync.value !== 'hub' || hubSync.value !== zoneKey) return {};
    const anchor = anchors.value[zoneKey];
    // Prefer the live layout box; fall back to the cached box from a previous
    // mount so a remount mid-choreography does not blank the page for a frame.
    const cached = boxes.value[zoneKey];
    const boxW = width.value > 0 ? width.value : (cached?.w ?? 0);
    const boxH = height.value > 0 ? height.value : (cached?.h ?? 0);
    // Before the first layout pass (and if the anchor never published) the host
    // has no geometry yet; an identity style here would flash the full-size page
    // for a frame before the grow transform lands. Stay invisible instead.
    if (!anchor || boxW <= 0 || boxH <= 0) return { opacity: 0 };

    const p = clamp01(progress.value);
    const q = clamp01((p - hubMorph.growStart) / hubMorph.growSpan);
    const s0 = Math.min(0.34, Math.max(0.18, anchor.width / boxW));

    // The page must start where the icon *is* at growStart, not where it was
    // measured; otherwise the already-risen icon and the page are 20–30dp apart.
    const tAtGrow = clamp01(hubMorph.growStart / 0.42);
    const half = (anchor.width * hubMorph.scale) / 2;
    const cx = anchor.x + anchor.width / 2;
    const cy = anchor.y + anchor.height / 2;
    const min = hubMorph.margin + half;
    const max = boxW - hubMorph.margin - half;
    const wantCx = max < min ? boxW / 2 : Math.max(min, Math.min(max, cx));
    const inward = wantCx >= cx ? 1 : -1;
    const startCx = cx + (wantCx - cx) * tAtGrow
      + inward * hubMorph.bow * Math.sin(Math.PI * tAtGrow);
    const startCy = cy - hubMorph.lift * tAtGrow;
    // Measured rects are window-space; the host is at the same origin as the
    // overlay that publishes `hostX/hostY`.
    const localCx = startCx - hostX.value;
    const localCy = startCy - hostY.value;

    return {
      opacity: Math.min(1, q * 8),
      transform: [
        {
          translateX:
            (localCx - boxW / 2) * (1 - q)
            + hubMorph.pageBow * Math.sin(Math.PI * q),
        },
        {
          translateY:
            (localCy - boxH / 2) * (1 - q)
            - hubMorph.pageLift * Math.sin(Math.PI * q),
        },
        { scale: s0 + (1 - s0) * q },
      ],
      borderRadius: hubMorph.pageRadius * (1 - q),
    };
  });

  return (
    <Animated.View
      onLayout={onLayout}
      pointerEvents={pointerEvents}
      style={[styles.hubHost, style, pageStyle]}
    >
      {children}
    </Animated.View>
  );
}


export type MorphExitOptions = {  /** Progress at which this layer starts leaving. Use for stagger between layers. */
  start?: number;
  /** Progress at which it is fully gone. */
  end?: number;
  /** Vertical travel in dp; negative rises toward the sky. */
  rise?: number;
};

/**
 * Reusable exit style for content that dissolves while the morph runs.
 * Identity while idle, so a screen that never morphs is unaffected.
 */
export function useMorphExit({ start = 0, end = 0.5, rise = 0 }: MorphExitOptions = {}) {
  const { progress, active } = useMorph();
  return useAnimatedStyle(() => {
    if (!active.value) return { opacity: 1, transform: [{ translateY: 0 }] };
    const span = Math.max(0.001, end - start);
    const raw = (progress.value - start) / span;
    const t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    return {
      opacity: 1 - t,
      transform: [{ translateY: rise * t }],
    };
  });
}

/**
 * Shell for the destination screen while a morph runs: it fades in over the
 * receding source instead of covering it, then becomes a plain host at rest.
 * Other screen pairs can reuse it by wrapping their incoming screen in it.
 */
export function MorphChatHost({
  style,
  children,
  pointerEvents,
}: {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  pointerEvents?: ViewProps['pointerEvents'];
}) {
  const { active, progress } = useMorph();
  const fadeStyle = useAnimatedStyle(() => {
    if (!active.value) return { opacity: 1 };
    const raw = (progress.value - 0.3) / 0.36;
    const t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    return { opacity: t };
  });
  return <Animated.View pointerEvents={pointerEvents} style={[style, fadeStyle]}>{children}</Animated.View>;
}

const COMPOSER = {  /** The composer row inside its dock: [48][9][48][9][input][9][54]. */
  inset: 12,
  gap: 9,
  action: 48,
  send: 54,
  actionHeight: 48,
  actionBottom: 3,
  input: 56,
  inputRadius: 19,
  sendRadius: 27,
} as const;

type ComposerMorphBarProps = {
  controller?: MorphController;
  label?: string;
  placeholder?: string;
  /** Glyphs for the droplets, in split order: more / voice / send. */
  glyphs?: [string, string, string];
};

/**
 * Presentational overlay for the home-pill -> chat-composer hand-off.
 *
 * At progress 0 it sits exactly on the measured home button and reads as the
 * same pill; at progress 1 it sits exactly on the measured composer row, where
 * the three action droplets have separated out of its edges. It is mounted by
 * the app shell only while a morph is running, above both screens.
 */
export function ComposerMorphBar({
  controller,
  label = '来说说话吧',
  placeholder = '输入消息...',
  glyphs = ['+', '录', '➤'],
}: ComposerMorphBarProps) {
  const fallback = useMorph();
  const morphState = controller ?? fallback;
  const { progress, source, target, drops, hostX, hostY } = morphState;

  const barStyle = useAnimatedStyle(() => {
    const start = source.value;
    const end = target.value;
    if (!start || !end) return { opacity: 0 };
    const raw = progress.value;
    const q = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    // Measured window rects are translated into the overlay host's own space so
    // the bar lands exactly on the real pill/input regardless of insets.
    const x = start.x + (end.x - start.x) * q - hostX.value;
    const y = start.y + (end.y - start.y) * q - hostY.value;
    const width = start.width + (end.width - start.width) * q;
    const height = start.height + (end.height - start.height) * q;
    const fromRadius = start.height / 2;
    return {
      width,
      height,
      // The home pill is already gone by 6% (see HomeScreen chatExit), so the bar
      // fades in just after it: one pill becomes one bar, never two labels.
      opacity: q < 0.06 ? 0 : q < 0.12 ? (q - 0.06) / 0.06 : 1,
      transform: [{ translateX: x }, { translateY: y }],
      borderRadius: fromRadius + (COMPOSER.inputRadius - fromRadius) * q,
      backgroundColor: interpolateColor(q, [0, 1], [colors.cardSolid, colors.pageWarm]),
      borderColor: colors.outline,
    };
  });

  const labelStyle = useAnimatedStyle(() => {
    const q = progress.value;
    return { opacity: q < 0.18 ? 1 : q > 0.42 ? 0 : 1 - (q - 0.18) / 0.24 };
  });
  const hintStyle = useAnimatedStyle(() => {
    const q = progress.value;
    return { opacity: q < 0.55 ? 0 : q > 0.8 ? 1 : (q - 0.55) / 0.25 };
  });

  const actionA = useAnimatedStyle(() => dropletStyle(target.value, drops[0].value, 0, hostX.value, hostY.value));
  const actionB = useAnimatedStyle(() => dropletStyle(target.value, drops[1].value, 1, hostX.value, hostY.value));
  const actionC = useAnimatedStyle(() => dropletStyle(target.value, drops[2].value, 2, hostX.value, hostY.value));
  const actionStyles = [actionA, actionB, actionC];

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.overlay]}>
      <Animated.View style={[styles.bar, barStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.center, labelStyle]}>
          <BarText>{label}</BarText>
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, styles.center, hintStyle]}>
          <BarText muted>{placeholder}</BarText>
        </Animated.View>
      </Animated.View>
      {glyphs.map((glyph, index) => (
        <Animated.View key={glyph} style={[styles.droplet, dropletBox(index), index === 2 && styles.sendDroplet, actionStyles[index]]}>
          <BarText bold={index < 2} onCoral={index === 2}>{glyph}</BarText>
        </Animated.View>
      ))}
    </View>
  );
}

function dropletBox(index: number) {
  if (index === 2) return { width: COMPOSER.send, height: COMPOSER.send, borderRadius: COMPOSER.sendRadius };
  return { width: COMPOSER.action, height: COMPOSER.action, borderRadius: COMPOSER.action / 2 };
}

function BarText({ children, muted, bold, onCoral }: { children: ReactNode; muted?: boolean; bold?: boolean; onCoral?: boolean }) {
  return (
    <Animated.Text
      numberOfLines={1}
      style={[
        styles.text,
        muted && styles.textMuted,
        bold && styles.textBold,
        onCoral && styles.textOnCoral,
      ]}
    >
      {children}
    </Animated.Text>
  );
}

/**
 * Final window-space geometry of the three composer actions, derived from the
 * measured input-bar rect. The droplets travel out of the bar edges as `d` goes
 * 0 -> 1 and land exactly on the real buttons for a seamless hand-off.
 */
function dropletStyle(
  target: MorphRect | null,
  d: number,
  index: number,
  hostX: number,
  hostY: number,
) {
  'worklet';
  if (!target) return { opacity: 0 };
  const clamped = d < 0 ? 0 : d > 1 ? 1 : d;
  const rowBottom = target.y + target.height - hostY;
  const rowLeft = target.x - hostX;
  if (index === 2) {
    const finalLeft = rowLeft + target.width + COMPOSER.gap;
    const fromLeft = rowLeft + target.width - COMPOSER.send;
    const top = rowBottom - COMPOSER.send;
    return {
      opacity: clamped,
      transform: [
        { translateX: finalLeft + (fromLeft - finalLeft) * (1 - clamped) },
        { translateY: top },
        { scale: 0.3 + 0.7 * clamped },
      ],
    };
  }
  const finalLeft = index === 0
    ? rowLeft - COMPOSER.action - COMPOSER.gap - COMPOSER.action - COMPOSER.gap
    : rowLeft - COMPOSER.action - COMPOSER.gap;
  const fromLeft = index === 0 ? rowLeft + 8 : rowLeft + COMPOSER.action;
  const top = rowBottom - COMPOSER.actionBottom - COMPOSER.action;
  return {
    opacity: clamped,
    transform: [
      { translateX: finalLeft + (fromLeft - finalLeft) * (1 - clamped) },
      { translateY: top },
      { scale: 0.3 + 0.7 * clamped },
    ],
  };
}

// Exposed so the destination screen can reproduce the same boxes when it
// measures its dock (see ChatScreenView).
export const composerMorphMetrics = COMPOSER;

const styles = StyleSheet.create({
  hubHost: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'transparent',
    overflow: 'hidden',
  },
  overlay: {
    // Above the chat composer dock (zIndex/elevation 50) and the drawer layer.
    elevation: 100,
    zIndex: 100,
  },
  bar: {
    borderWidth: 1,
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    top: 0,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  droplet: {
    alignItems: 'center',
    backgroundColor: colors.pageWarm,
    borderColor: colors.outline,
    borderWidth: 1,
    justifyContent: 'center',
    left: 0,
    position: 'absolute',
    top: 0,
  },
  sendDroplet: {
    backgroundColor: colors.actionPrimary,
    borderColor: colors.actionPrimary,
  },
  text: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '600',
  },
  textMuted: {
    color: colors.placeholder,
    fontSize: 15,
    fontWeight: '500',
  },
  textBold: {
    fontSize: 20,
    fontWeight: '300',
  },
  textOnCoral: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
  },
});
