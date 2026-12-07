import type { BackgroundSettings } from '../backgrounds/BackgroundPreferences';
import { BackgroundSurface } from '../components/BackgroundSurface';
import { TheaterFeature } from '../theater/TheaterFeature';
import type { TheaterFeatureController } from '../theater/useTheaterFeature';
import type { Navigate } from '../types/navigation';
import type { SkyTheme } from '../utils/sky';

export { useTheaterFeature } from '../theater/useTheaterFeature';

/** Theater object: the controller still lives in App, the route only mounts it. */
export function TheaterScreen({
  backgroundSettings,
  navigate,
  skyTheme,
  theater,
}: {
  backgroundSettings: BackgroundSettings;
  navigate: Navigate;
  skyTheme: SkyTheme;
  theater: TheaterFeatureController;
}) {
  return (
    <BackgroundSurface settings={backgroundSettings} skyTheme={skyTheme}>
      <TheaterFeature
        controller={theater}
        active
        onOpenFeatureDrawer={() => navigate('period')}
      />
    </BackgroundSurface>
  );
}
