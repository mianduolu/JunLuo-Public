import RawAsyncStorage from '@react-native-async-storage/async-storage';

import {
  PROACTIVE_LEDGER_BATCH_CAPTURE_POLICY,
} from './syncProactiveLedgerApply';
import {
  runProactiveLedgerBootstrap,
  type ProactiveLedgerBootstrapResult,
} from './syncProactiveLedgerBootstrap';
import {
  runProactiveLedgerCaptureExclusive,
} from './syncProactiveLedgerCaptureQueue';
import {
  syncBootstrapStatePort,
} from '../bootstrap/syncBootstrapState';
import {
  loadCurrentSyncDevice,
} from '../current/syncCurrentDevice';
import {
  captureSyncMutationBatch,
} from '../mutation/syncMutationBatchCapture';
import {
  createSyncMutationEnvelope,
} from '../mutation/syncMutationEnvelope';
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

export type ProactiveLedgerBootstrapRuntimeResult =
  | ProactiveLedgerBootstrapResult
  | {
      status: 'no-current-device';
      operationId: null;
      mutationCount: 0;
    };

export async function runProactiveLedgerBootstrapRuntime():
Promise<ProactiveLedgerBootstrapRuntimeResult> {
  const currentDevice = await loadCurrentSyncDevice();
  if (!currentDevice) {
    return {
      status: 'no-current-device',
      operationId: null,
      mutationCount: 0,
    };
  }
  return runProactiveLedgerCaptureExclusive(async () => {
    const {
      expoSyncRandomUuidV1,
    } = await import('../crypto/syncCryptoExpo');
    const now = Date.now();
    return runProactiveLedgerBootstrap({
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
            policy: PROACTIVE_LEDGER_BATCH_CAPTURE_POLICY,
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
