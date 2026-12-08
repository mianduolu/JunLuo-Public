import RawAsyncStorage from '@react-native-async-storage/async-storage';

import {
  runMemoryExperienceBootstrap,
  type MemoryExperienceBootstrapResult,
} from './syncMemoryExperienceBootstrap';
import {
  MEMORY_EXPERIENCE_BATCH_CAPTURE_POLICY,
} from './syncMemoryExperienceApply';
import {
  runMemoryExperienceCaptureExclusive,
} from './syncMemoryExperienceCaptureQueue';
import {
  syncBootstrapStatePort,
} from '../syncBootstrapState';
import {
  loadCurrentSyncDevice,
} from '../syncCurrentDevice';
import {
  captureSyncMutationBatch,
} from '../syncMutationBatchCapture';
import {
  createSyncMutationEnvelope,
} from '../syncMutationEnvelope';
import {
  enqueueSyncMutationAndAdvanceHeads,
  syncMutationStatePort,
} from '../syncMutationStateStore';
import {
  advanceSyncDurableIntent,
  prepareSyncDurableIntent,
} from '../objects/syncStore';

const durableCapture = {
  prepareSyncDurableIntent,
  advanceSyncDurableIntent,
  enqueueSyncMutation: enqueueSyncMutationAndAdvanceHeads,
};

export type MemoryExperienceBootstrapRuntimeResult =
  | MemoryExperienceBootstrapResult
  | {
      status: 'no-current-device';
      operationId: null;
      mutationCount: 0;
    };

export async function runMemoryExperienceBootstrapRuntime():
Promise<MemoryExperienceBootstrapRuntimeResult> {
  const currentDevice = await loadCurrentSyncDevice();
  if (!currentDevice) {
    return {
      status: 'no-current-device',
      operationId: null,
      mutationCount: 0,
    };
  }
  return runMemoryExperienceCaptureExclusive(async () => {
    const {
      expoSyncRandomUuidV1,
    } = await import('../syncCryptoExpo');
    const now = Date.now();
    return runMemoryExperienceBootstrap({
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
            policy: MEMORY_EXPERIENCE_BATCH_CAPTURE_POLICY,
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
