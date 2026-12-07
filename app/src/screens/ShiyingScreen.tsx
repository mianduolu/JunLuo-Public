import type { BackgroundSettings } from '../backgrounds/BackgroundPreferences';
import { BackgroundSurface } from '../components/BackgroundSurface';
import { ShiyingFeature } from '../shiying/ShiyingFeature';
import type { ShiyingOpenRequest } from '../shiying/shiyingNotificationPolicy';
import type { HomeBackgroundReadability } from '../theme/homeReadability';
import type { Navigate } from '../types/navigation';
import type { SkyTheme } from '../utils/sky';

export type { ShiyingOpenRequest } from '../shiying/shiyingNotificationPolicy';

/** Shiying object: its readability palette still follows the live sky. */
export function ShiyingScreen({
  backgroundReadability,
  backgroundSettings,
  navigate,
  onOpenRequestConsumed,
  openRequest,
  skyTheme,
}: {
  backgroundReadability: HomeBackgroundReadability;
  backgroundSettings: BackgroundSettings;
  navigate: Navigate;
  onOpenRequestConsumed?(requestId: string): void;
  openRequest?: ShiyingOpenRequest | null;
  skyTheme: SkyTheme;
}) {
  return (
    <BackgroundSurface settings={backgroundSettings} skyTheme={skyTheme}>
      <ShiyingFeature
        active
        backgroundReadability={backgroundReadability}
        onOpenFeatureDrawer={() => navigate('period')}
        openRequest={openRequest}
        onOpenRequestConsumed={onOpenRequestConsumed}
      />
    </BackgroundSurface>
  );
}
