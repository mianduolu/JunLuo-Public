import { useEffect } from 'react';

import type { BackgroundSettings } from '../backgrounds/BackgroundPreferences';
import { BodyDataFeature, type BodyDataDestination } from '../bodySignal/BodyDataFeature';
import { BackgroundSurface } from '../components/BackgroundSurface';
import type { Navigate } from '../types/navigation';
import type { SkyTheme } from '../utils/sky';

export type { BodyDataDestination } from '../bodySignal/BodyDataFeature';

/** Body hub: the body-data object, now independent of the period diary route. */
export function BodyScreen({
  backgroundSettings,
  initialDestination,
  navigate,
  onBodyNightChange,
  skyTheme,
}: {
  backgroundSettings: BackgroundSettings;
  initialDestination?: BodyDataDestination;
  navigate: Navigate;
  onBodyNightChange?(active: boolean): void;
  skyTheme: SkyTheme;
}) {
  // Body data is a registered night surface (D8); the host switches the status
  // bar to light icons while this route is mounted, as the period host did.
  useEffect(() => {
    onBodyNightChange?.(true);
    return () => onBodyNightChange?.(false);
  }, [onBodyNightChange]);

  return (
    <BackgroundSurface settings={backgroundSettings} skyTheme={skyTheme}>
      <BodyDataFeature
        navigate={navigate}
        initialDestination={initialDestination}
        onOpenFeatureDrawer={() => navigate('period')}
      />
    </BackgroundSurface>
  );
}
