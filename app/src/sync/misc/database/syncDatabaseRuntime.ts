import { closeAndroidSyncLedgerForTests } from '../android/syncAndroidMutationLedger';
import { closeSyncBootstrapStateDatabaseForTests } from '../bootstrap/syncBootstrapState';
import { closeCurrentSyncDeviceDatabaseForTests } from '../current/syncCurrentDevice';
import { closeAndroidCurrentStateRefreshDatabase } from '../current/syncCurrentStateRefreshAndroid';
import { closeAndroidFiniteDeletionDatabase } from '../finite/syncFiniteDeletionMaintenance';
import { closeSyncMutationStateDatabaseForTests } from '../mutation/syncMutationStateStore';
import { closeExpoSyncWorldV2Database } from '../newWorld/syncNewWorldBaselineExpoStore';
import { closeSyncObjectJobDatabaseForTests } from '../../objects/syncObjectJobStore';
import { closeAndroidSyncReceiveDatabaseForTests } from '../core/syncReceiveStore';
import { closeSyncDatabaseForTests } from '../../objects/syncStore';

export async function closeAllActiveSyncWorldDatabases() {
  const closers = [
    closeAndroidSyncLedgerForTests,
    closeSyncBootstrapStateDatabaseForTests,
    closeCurrentSyncDeviceDatabaseForTests,
    closeAndroidCurrentStateRefreshDatabase,
    closeAndroidFiniteDeletionDatabase,
    closeSyncMutationStateDatabaseForTests,
    closeExpoSyncWorldV2Database,
    closeSyncObjectJobDatabaseForTests,
    closeAndroidSyncReceiveDatabaseForTests,
    closeSyncDatabaseForTests,
  ];
  const errors: unknown[] = [];
  for (const close of closers) {
    try {
      await close();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) {
    throw new Error(
      `无法关闭全部同步数据库连接（${errors.length} 个连接失败）。`,
      { cause: errors[0] },
    );
  }
}
