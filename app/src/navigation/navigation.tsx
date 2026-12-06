import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, BackHandler, Easing } from 'react-native';

import { motion } from '../theme/tokens';
import type { Navigate, ScreenName } from '../types/navigation';

type BackEntry = { id: string; handler: () => boolean; priority: number; active: boolean };

export type NavigationValue = {
  screen: ScreenName;
  navigate: Navigate;
  goBack: () => boolean;
  registerBackHandler: (id: string, handler: () => boolean, priority?: number, active?: boolean) => () => void;
  transitionStyle: { opacity: Animated.AnimatedInterpolation<number>; transform: { translateY: Animated.AnimatedInterpolation<number> }[] };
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

export function useScreenTransition(screen: ScreenName) {
  const progress = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return undefined;
    }
    let cancelled = false;
    let animation: Animated.CompositeAnimation | undefined;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduceMotion) => {
      if (cancelled) return;
      if (reduceMotion) { progress.setValue(1); return; }
      progress.setValue(0);
      animation = Animated.timing(progress, {
        toValue: 1,
        duration: motion.normal,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      animation.start();
    });
    return () => { cancelled = true; animation?.stop(); };
  }, [screen, progress]);
  return {
    opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1] }),
    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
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
