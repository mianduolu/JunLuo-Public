import AsyncStorage from '@react-native-async-storage/async-storage';

import type { ScreenName } from '../types/navigation';

// Device-local navigation preference, outside the ordinary backup namespace.
const STORAGE_KEY = '@junluo/navigation/resume-screen:v1';
const STARTUP_READ_TIMEOUT_MS = 1000;

export type ResumableScreen = Extract<ScreenName, 'chat' | 'co-reading'>;

export function getResumableScreen(screen: string | null): ResumableScreen | null {
  return screen === 'chat' || screen === 'co-reading' ? screen : null;
}

export function resolveInitialScreen(openChat: boolean, savedScreen: ResumableScreen | null): ScreenName {
  return openChat ? 'chat' : savedScreen ?? 'home';
}

export async function loadResumeScreen(): Promise<ResumableScreen | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<null>(resolve => {
      timer = setTimeout(() => resolve(null), STARTUP_READ_TIMEOUT_MS);
    });
    return getResumableScreen(await Promise.race([AsyncStorage.getItem(STORAGE_KEY), deadline]));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function saveResumeScreen(screen: ResumableScreen | null): Promise<void> {
  try {
    if (screen === null) await AsyncStorage.removeItem(STORAGE_KEY);
    else await AsyncStorage.setItem(STORAGE_KEY, screen);
  } catch {
    // The preference may be saved on a later navigation event.
  }
}
