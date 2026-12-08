import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, Animated, BackHandler, Easing } from 'react-native';

import { curve, transition } from '../theme/motion';
import type { Navigate, ScreenName } from '../types/navigation';

type BackEntry = { id: string; handler: () => boolean; priority: number; active: boolean };
export type TransitionDirection = 'forward' | 'back' | 'root';

export type NavigationValue = {
  screen: ScreenName;
  navigate: Navigate;
  goBack: () => boolean;
  registerBackHandler: (id: string, handler: () => boolean, priority?: number, active?: boolean) => () => void;
  transitionStyle: ReturnType<typeof useScreenTransition>;
};

export const NavigationContext = createContext<NavigationValue | null>(null);

export function useNavigation() {
  const value = useContext(NavigationContext);
  if (!value) throw new Error('NavigationContext is missing');
  return value;
}

export function useGoBack() {
  return useNavigation().goBack;
}

/** Screen-local back handling (modals, drawers, in-progress voice) with a stack fallback. */
export function useNavigationBack(handler: () => boolean, active = true, priority = 10) {
  const { registerBackHandler } = useNavigation();
  const id = useRef(`back-${Math.random().toString(36).slice(2)}`).current;
  useEffect(() => registerBackHandler(id, handler, priority, active));
}

/**
 * Direction-aware nonlinear screen transition.
 * Forward enters from the right with a soft-settle curve; back enters from the left
 * faster; returning home only breathes in place. Reduced motion skips the animation.
 * `skip` lets a screen pair run its own morph instead (it lands on the terminal
 * progress immediately and never starts a route animation).
 */
export function useScreenTransition(
  screen: ScreenName,
  direction: TransitionDirection,
  options?: { skip?: boolean },
) {
  const progress = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  // Read at transition time only: a morph hand-off supplies its own choreography,
  // and toggling `skip` afterwards must not re-run the route animation.
  const skipRef = useRef(false);
  skipRef.current = options?.skip ?? false;

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return undefined;
    }
    if (skipRef.current) {
      progress.stopAnimation();
      progress.setValue(1);
      return undefined;
    }
    let cancelled = false;
    let animation: Animated.CompositeAnimation | undefined;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduceMotion) => {
      if (cancelled) return;
      if (reduceMotion) {
        progress.setValue(1);
        return;
      }
      progress.setValue(0);
      const isBack = direction === 'back';
      const points = isBack ? curve.soft : curve.enter;
      animation = Animated.timing(progress, {
        toValue: 1,
        duration: isBack ? transition.back : direction === 'root' ? transition.root : transition.forward,
        easing: Easing.bezier(points[0], points[1], points[2], points[3]),
        useNativeDriver: true,
      });
      animation.start();
    });
    return () => { cancelled = true; animation?.stop(); };
  }, [screen, direction, progress]);

  const isBack = direction === 'back';
  const slide = direction === 'root' ? 0 : isBack ? -transition.slideBack : transition.slideForward;
  return {
    opacity: progress.interpolate({
      inputRange: [0, 0.45, 1],
      outputRange: [transition.opacityFrom, 0.75, 1],
    }),
    transform: [
      { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [slide, 0] }) },
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [transition.lift, 0] }) },
      {
        scale: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [direction === 'root' ? 0.98 : transition.scaleFrom, 1],
        }),
      },
    ],
  };
}

export function createBackRegistry() {
  const entries = new Map<string, BackEntry>();
  return {
    register(id: string, handler: () => boolean, priority = 10, active = true) {
      entries.set(id, { id, handler, priority, active });
      return () => entries.delete(id);
    },
    run() {
      const ordered = [...entries.values()].filter((entry) => entry.active).sort((a, b) => b.priority - a.priority);
      for (const entry of ordered) if (entry.handler()) return true;
      return false;
    },
  };
}

export function installRootBackHandler(run: () => boolean, fallback: () => boolean) {
  const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
    if (run()) return true;
    return fallback();
  });
  return () => subscription.remove();
}

export function useNavigationProviderValue(value: NavigationValue) {
  return useMemo(() => value, [value]);
}

// Re-exported here so the app shell keeps a single navigation import; the morph
// is a transition concern and shares the same hand-off point as the route hooks.
export {
  ComposerMorphBar,
  MorphChatHost,
  MorphHubHost,
  MorphProvider,
  useMorphController,
} from '../components/motion/MorphTransition';
