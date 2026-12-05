import { useEffect } from 'react';

import { startBodySignalCompanionRuntime } from '../bodySignal/bodySignalCompanionRuntime';
import { startBodySignalCareRuntime } from '../bodySignal/bodySignalCareRuntime';
import { startBodySignalGuardianRuntime } from '../bodySignal/bodySignalGuardianRuntime';
import { startMiBand6ActivityRuntime } from '../bodySignal/miBand6ActivityRuntime';
import { startMiBand6BatteryRuntime } from '../bodySignal/miBand6BatteryRuntime';
import { startMiBand6SleepRuntime } from '../bodySignal/miBand6SleepRuntime';

/**
 * Owns the body-signal / Mi Band runtime subscriptions so App.tsx only wires a
 * single hook. The runtimes stay eager: this is a lifecycle consolidation, not
 * a sampling-policy change.
 */
export function useCompanionBodyRuntimes(disabled: boolean) {
  useEffect(() => {
    if (disabled) return undefined;
    return startBodySignalCompanionRuntime();
  }, [disabled]);

  useEffect(() => {
    if (disabled) return undefined;
    return startBodySignalCareRuntime();
  }, [disabled]);

  useEffect(() => {
    if (disabled) return undefined;
    const stopGuardian = startBodySignalGuardianRuntime();
    const stopBattery = startMiBand6BatteryRuntime();
    const stopActivity = startMiBand6ActivityRuntime();
    const stopSleep = startMiBand6SleepRuntime();
    return () => {
      stopSleep();
      stopActivity();
      stopBattery();
      stopGuardian();
    };
  }, [disabled]);
}
