import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

function subscribe(onChange: () => void) {
  const subscription = AppState.addEventListener('change', onChange);
  return () => subscription.remove();
}

export function useAppInForeground(pageActive: boolean) {
  return useSyncExternalStore(subscribe, () => pageActive && AppState.currentState === 'active');
}
