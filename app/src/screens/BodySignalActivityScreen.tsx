import { useCallback, useEffect, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BodySignalActivityView } from '../bodySignal/BodySignalActivityView';
import { useBodySignalActivitySnapshot } from '../bodySignal/useBodySignalActivitySnapshot';
import { useNavigationBack } from '../navigation/navigation';
import type { Navigate } from '../types/navigation';
import type { BodyDataDestination } from '../bodySignal/BodyDataFeature';

export function BodySignalActivityScreen({ navigate, onOpenBodyData }: { navigate: Navigate; onOpenBodyData?(destination: BodyDataDestination): void }) {
  const [device, setDevice] = useState<string>();
  const snapshot = useBodySignalActivitySnapshot(device, { readOnly: true });
  const goBack = useCallback(() => onOpenBodyData ? onOpenBodyData({ section: 'activity', deviceProfileId: snapshot.data?.deviceProfileId }) : navigate('period'), [navigate, onOpenBodyData, snapshot.data?.deviceProfileId]);
  useNavigationBack(() => { goBack(); return true; });
  return <SafeAreaView style={{ flex: 1, backgroundColor: '#F7FAF5' }}>
    <BodySignalActivityView {...snapshot} navigate={navigate} selectDevice={setDevice} goBack={goBack} />
  </SafeAreaView>;
}
