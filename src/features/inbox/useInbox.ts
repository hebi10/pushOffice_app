import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Inbox, type InboxSnapshot } from './native';

export function useInbox() {
  const [data, setData] = useState<InboxSnapshot>();
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useRef<() => void>(() => {});
  useFocusEffect(useCallback(() => {
    let revision = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      if (AppState.currentState !== 'active') return;
      const current = ++revision;
      setRefreshing(true);
      void Inbox.snapshot().then(snapshot => {
        if (revision !== current) return;
        setError(false);
        setData(snapshot);
      }).catch(() => {
        if (revision !== current) return;
        setData(undefined);
        setError(true);
      }).finally(() => {
        if (revision === current) setRefreshing(false);
      });
    };
    refresh.current = read;
    const suspend = () => {
      ++revision;
      clearTimeout(timer);
      setData(undefined);
      setRefreshing(false);
    };
    read();
    const unsubscribe = Inbox.subscribe(() => {
      clearTimeout(timer);
      timer = setTimeout(read, 100);
    });
    const state = AppState.addEventListener('change', value => value === 'active' ? read() : suspend());
    const poll = setInterval(read, 30000);
    return () => {
      refresh.current = () => {};
      clearInterval(poll);
      unsubscribe();
      state.remove();
      suspend();
    };
  }, []));
  return { data, error, refreshing, refresh: useCallback(() => refresh.current(), []) };
}
