import {
  SCHEDULE_SEMANTIC_ADAPTER_ID,
} from './syncScheduleSemantic';
import {
  deriveScheduleSemanticMutationsForStorageChanges,
  SCHEDULE_SEMANTIC_GLOBAL_STORAGE_KEYS,
  type ScheduleSemanticEnvelopeFactory,
} from './syncScheduleSemanticStorageDerivation';
import { syncBootstrapOperationId } from '../misc/bootstrap/syncBootstrapContract';
import type { SyncDevicePublicIdentityV1 } from '../misc/device/syncDeviceContract';
import type { SyncDurableIntentState } from '../misc/recovery/syncRecoveryIntent';
import type { PlainMutationV1 } from '../misc/core/syncProtocol';

export const SCHEDULE_SEMANTIC_STORAGE_BOOTSTRAP_VERSION = 1 as const;

export type ScheduleSemanticBootstrapStatePort = {
  load(input: {
    adapterId: string;
    version: number;
    sourceDeviceId: string;
  }): Promise<{
    completed: boolean;
    durableIntentState: SyncDurableIntentState | null;
  }>;
  markCompleted(input: {
    adapterId: string;
    version: number;
    sourceDeviceId: string;
    updatedAt: number;
  }): Promise<void>;
};

export type ScheduleSemanticBootstrapStoragePort = {
  multiGet(
    keys: readonly string[],
  ): Promise<readonly (readonly [string, string | null])[]>;
};

export type ScheduleSemanticBootstrapCapturePort = {
  capture(input: {
    operationId: string;
    mutations: PlainMutationV1[];
  }): Promise<void>;
};

export type ScheduleSemanticStorageBootstrapResult = {
  status: 'already-complete' | 'completed' | 'pending-recovery';
  operationId: string;
  mutationCount: number;
};

const emptyStorageReader = {
  getItem: async () => null,
};

export async function runScheduleSemanticStorageBootstrap(input: {
  identity: SyncDevicePublicIdentityV1;
  state: ScheduleSemanticBootstrapStatePort;
  storage: ScheduleSemanticBootstrapStoragePort;
  capture: ScheduleSemanticBootstrapCapturePort;
  envelopeFactory: ScheduleSemanticEnvelopeFactory;
  now?: () => number;
}): Promise<ScheduleSemanticStorageBootstrapResult> {
  const adapterId = SCHEDULE_SEMANTIC_ADAPTER_ID;
  const version = SCHEDULE_SEMANTIC_STORAGE_BOOTSTRAP_VERSION;
  const sourceDeviceId = input.identity.deviceId;
  const operationId = syncBootstrapOperationId({
    adapterId,
    version,
    sourceDeviceId,
  });
  const stateInput = { adapterId, version, sourceDeviceId };
  const state = await input.state.load(stateInput);
  if (state.completed) {
    return {
      status: 'already-complete',
      operationId,
      mutationCount: 0,
    };
  }
  if (state.durableIntentState === 'captured') {
    await input.state.markCompleted({
      ...stateInput,
      updatedAt: (input.now ?? Date.now)(),
    });
    return {
      status: 'completed',
      operationId,
      mutationCount: 0,
    };
  }
  if (state.durableIntentState !== null) {
    return {
      status: 'pending-recovery',
      operationId,
      mutationCount: 0,
    };
  }
  const entries = await input.storage.multiGet(
    SCHEDULE_SEMANTIC_GLOBAL_STORAGE_KEYS,
  );
  const allowed = new Set<string>(SCHEDULE_SEMANTIC_GLOBAL_STORAGE_KEYS);
  const seen = new Set<string>();
  const changes = entries.flatMap(([key, value]) => {
    if (!allowed.has(key)) {
      throw new Error(
        `schedule.semantic bootstrap 返回未登记 key：${key}。`,
      );
    }
    if (seen.has(key)) {
      throw new Error(
        `schedule.semantic bootstrap 重复返回 key：${key}。`,
      );
    }
    seen.add(key);
    return value === null
      ? []
      : [{ kind: 'set' as const, key, value }];
  });
  const capturedAt = (input.now ?? Date.now)();
  const mutations =
    await deriveScheduleSemanticMutationsForStorageChanges({
      changes,
      reader: emptyStorageReader,
      capturedAt,
      envelopeFactory: input.envelopeFactory,
    });
  if (mutations.length) {
    await input.capture.capture({ operationId, mutations });
  }
  await input.state.markCompleted({
    ...stateInput,
    updatedAt: capturedAt,
  });
  return {
    status: 'completed',
    operationId,
    mutationCount: mutations.length,
  };
}
