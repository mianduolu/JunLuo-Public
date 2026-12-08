import RawAsyncStorage from '@react-native-async-storage/async-storage';

import {
  CAMERA_PREFERENCES_BATCH_CAPTURE_POLICY,
} from './syncCameraPreferencesApply';
import {
  runCameraPreferencesBootstrap,
  type CameraPreferencesBootstrapResult,
} from './syncCameraPreferencesBootstrap';
import {
  runCameraPreferencesCaptureExclusive,
} from './syncCameraPreferencesCaptureQueue';
import { syncBootstrapStatePort } from '../bootstrap/syncBootstrapState';
import { loadCurrentSyncDevice } from '../current/syncCurrentDevice';
import {
  captureSyncMutationBatch,
} from '../mutation/syncMutationBatchCapture';
import { createSyncMutationEnvelope } from '../mutation/syncMutationEnvelope';
import {
  enqueueSyncMutationAndAdvanceHeads,
  syncMutationStatePort,
} from '../mutation/syncMutationStateStore';
import {
  advanceSyncDurableIntent,
  prepareSyncDurableIntent,
} from '../../objects/syncStore';

const durableCapture = {
  prepareSyncDurableIntent,
  advanceSyncDurableIntent,
  enqueueSyncMutation: enqueueSyncMutationAndAdvanceHeads,
};

export type CameraPreferencesBootstrapRuntimeResult =
  | CameraPreferencesBootstrapResult
  | {
      status: 'no-current-device';
      operationId: null;
      mutationCount: 0;
    };

export async function runCameraPreferencesBootstrapRuntime():
Promise<CameraPreferencesBootstrapRuntimeResult> {
  const currentDevice = await loadCurrentSyncDevice();
  if (!currentDevice) {
    return {
      status: 'no-current-device',
      operationId: null,
      mutationCount: 0,
    };
  }
  return runCameraPreferencesCaptureExclusive(async () => {
    const { expoSyncRandomUuidV1 } =
      await import('../crypto/syncCryptoExpo');
    const now = Date.now();
    return runCameraPreferencesBootstrap({
      identity: currentDevice.identity,
      state: syncBootstrapStatePort,
      storage: RawAsyncStorage,
      envelopeFactory: (entity) => createSyncMutationEnvelope({
        identity: currentDevice.identity,
        entity,
        state: syncMutationStatePort,
        randomUuid: expoSyncRandomUuidV1,
        now: () => now,
      }),
      capture: {
        capture: async ({ operationId, mutations }) => {
          await captureSyncMutationBatch({
            operationId,
            policy: CAMERA_PREFERENCES_BATCH_CAPTURE_POLICY,
            durableCapture,
            mutations,
            performBusinessWrite: async () => undefined,
            now: () => now,
          });
        },
      },
      now: () => now,
    });
  });
}
