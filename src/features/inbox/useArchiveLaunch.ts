import { router } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { showToast } from '@/src/components/ui/toast';
import { archiveRequests } from './ConversationNavigation';
import { Inbox } from './native';

export function usePendingArchive() {
  return useSyncExternalStore(archiveRequests.subscribe, archiveRequests.current, () => null);
}

export function useArchiveLaunch(ready: boolean) {
  const pending = usePendingArchive();
  useEffect(() => {
    // The native side validates the widget and consumes each intent once. Subscribe before
    // reading it so an onNewIntent during startup is handled as well.
    const read = () => {
      void Inbox.takeWidgetTarget().then(pkg => {
        if (pkg) archiveRequests.open(pkg);
      }).catch(() => showToast('위젯을 열지 못했어요. 설정에서 위젯을 확인해 주세요.'));
    };
    const unsubscribe = Inbox.subscribeWidget(read);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') read(); });
    read();
    return () => { listener.remove(); unsubscribe(); };
  }, []);
  useEffect(() => {
    if (ready && pending && archiveRequests.current() === pending) router.navigate('/(tabs)/apps');
  }, [pending, ready]);
}
