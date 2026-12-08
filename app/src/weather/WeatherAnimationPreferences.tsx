import { PropsWithChildren, createContext, useContext, useEffect, useMemo, useState } from 'react';

import { settingsRepo } from '../data';

type WeatherAnimationPreferencesValue = {
  enabled: boolean;
  isReady: boolean;
  setEnabled: (enabled: boolean) => void;
};

const WeatherAnimationPreferencesContext = createContext<WeatherAnimationPreferencesValue | undefined>(undefined);

export function WeatherAnimationPreferencesProvider({ children }: PropsWithChildren) {
  const [enabled, setEnabled] = useState(true);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const startedAt = __DEV__ ? Date.now() : 0;
    settingsRepo.readRaw('weatherAnimationEnabled').then((storedValue) => {
      if (storedValue !== null) {
        setEnabled(storedValue !== 'false');
      }

      setIsReady(true);
      if (__DEV__) console.info('[perf][weather-settings-ready]', { startedAt, ms: Date.now() - startedAt });
    });
  }, []);

  useEffect(() => {
    if (isReady) {
      void settingsRepo.writeString('weatherAnimationEnabled', String(enabled));
    }
  }, [enabled, isReady]);

  const value = useMemo(() => ({ enabled, isReady, setEnabled }), [enabled, isReady]);

  return (
    <WeatherAnimationPreferencesContext.Provider value={value}>
      {children}
    </WeatherAnimationPreferencesContext.Provider>
  );
}

export function useWeatherAnimationPreferences() {
  const context = useContext(WeatherAnimationPreferencesContext);

  if (!context) {
    throw new Error('useWeatherAnimationPreferences must be used inside WeatherAnimationPreferencesProvider.');
  }

  return context;
}
