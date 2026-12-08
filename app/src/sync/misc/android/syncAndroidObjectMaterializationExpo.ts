import {
  materializeAppearanceBackgroundObject,
} from '../appearance/syncAppearanceBackgroundAsyncStoragePort';
import {
  materializeAppearanceFontObject,
} from '../appearance/syncAppearanceFontsApply';
import {
  AndroidSyncObjectMaterializationRuntime,
  createCompleteAndroidSyncObjectConsumerRegistry,
  type AndroidSyncObjectMaterializer,
} from './syncAndroidObjectMaterializationCore';
import {
  createAndroidSyncObjectTransferRuntime,
} from './syncAndroidObjectTransferExpo';
import {
  materializeSyncChatObject,
} from '../chat/syncChatCoreAsyncStoragePort';
import {
  listCurrentSyncObjectReferences,
  listVerifiedSyncObjectJobs,
  loadSyncObjectJob,
  loadSyncObjectMaterializationState,
  saveSyncObjectMaterializationState,
} from '../../objects/syncObjectJobStore';
import {
  materializePersonaStickerObject,
} from '../persona/syncPersonaExpressionObjectsAsyncStoragePort';
import {
  materializeReadingObject,
} from '../../reading/syncReadingObjectsAsyncStoragePort';
import {
  materializeResearchMaterialsObject,
} from '../research/syncResearchMaterialsObjectApply';
import {
  materializeTogetherWalkedObject,
} from '../../life/syncTogetherWalkedLifeAsyncStoragePort';
import {
  materializeToolsWorkspaceFileObject,
} from '../tools/syncToolsWorkspaceAsyncStoragePort';
import { materializeBaiyunPostImageObject } from '../baiyun/syncBaiyunPostImagesMaterialization';

const productionMaterializers:
readonly AndroidSyncObjectMaterializer[] = [
  { adapterId: 'gifts.life', materializeVerifiedObject: async input => {
    const { materializeAndroidGiftObject } = await import('../gifts/syncGiftsRuntime');
    return materializeAndroidGiftObject(input);
  } },
  {
    adapterId: 'chat.objects',
    materializeVerifiedObject: materializeSyncChatObject,
  },
  { adapterId: 'memory.records', materializeVerifiedObject: materializeBaiyunPostImageObject },
  {
    adapterId: 'persona.expression-objects',
    materializeVerifiedObject: (input) => (
      materializePersonaStickerObject(input)
    ),
  },
  {
    adapterId: 'reading.objects',
    materializeVerifiedObject: (input) => (
      materializeReadingObject(input)
    ),
  },
  {
    adapterId: 'together-walked.life',
    materializeVerifiedObject: (input) => (
      materializeTogetherWalkedObject(input)
    ),
  },
  {
    adapterId: 'tools.workspace',
    materializeVerifiedObject: (input) => (
      materializeToolsWorkspaceFileObject(input)
    ),
  },
  {
    adapterId: 'appearance.fonts',
    materializeVerifiedObject: (input) => (
      materializeAppearanceFontObject(input)
    ),
  },
  {
    adapterId: 'appearance.background',
    materializeVerifiedObject: (input) => (
      materializeAppearanceBackgroundObject(input)
    ),
  },
  {
    adapterId: 'research.materials',
    materializeVerifiedObject: (input) => (
      materializeResearchMaterialsObject(input)
    ),
  },
];

export async function createAndroidSyncObjectMaterializationRuntime(
  input: {
    baseUrl: string;
    timeoutMs?: number;
  },
) {
  const transfer = await createAndroidSyncObjectTransferRuntime(input);
  const consumers =
    createCompleteAndroidSyncObjectConsumerRegistry(
      productionMaterializers,
    );
  return new AndroidSyncObjectMaterializationRuntime(
    transfer,
    {
      loadJob: loadSyncObjectJob,
      listVerifiedJobs: listVerifiedSyncObjectJobs,
      listCurrentReferences: listCurrentSyncObjectReferences,
      loadState: loadSyncObjectMaterializationState,
      saveState: saveSyncObjectMaterializationState,
    },
    consumers,
  );
}
