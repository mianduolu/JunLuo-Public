import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

function subscribe(onChange: () => void) {
  const subscription = AppState.addEventListener('change', onChange);
  return () => subscription.remove();
}

function subscribeInactive() {
  return () => undefined;
}

export function useAppInForeground(pageActive: boolean) {
  return useSyncExternalStore(
    pageActive ? subscribe : subscribeInactive,
    () => pageActive && AppState.currentState === 'active',
  );
}
