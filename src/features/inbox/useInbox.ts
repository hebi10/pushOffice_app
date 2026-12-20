import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Inbox, type InboxItem, type InboxRequest, type InboxSnapshot } from './native';

export function useRetainedReview(
  data: InboxSnapshot | undefined, items: InboxItem[] | null, setItems: (value:null)=>void,
) {
  useEffect(()=>{
    if (!data || !items?.length || !data.accessGranted || !data.settings.enabled) return;
    const visible = new Set(data.items.map(row=>row.id));
    const missing = items.filter(item=>!visible.has(item.id)).map(row=>row.id);
    if (!missing.length) return;
    let active = true;
    void Inbox.retained(missing).catch(()=>false).then(kept=>{
      if (active && !kept) setItems(null);
    });
    return ()=>{active=false;};
  },[data,items,setItems]);
}

export function useInbox(query?: InboxRequest) {
  const [result, setData] = useState<{query?: InboxRequest; data: InboxSnapshot}>();
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [archiveAllowed, setArchiveAllowed] = useState(false);
  // A new search keeps focus. Leaving the screen requires a fresh permission check.
  useFocusEffect(useCallback(() => () => setArchiveAllowed(false), []));
  const refresh = useRef<() => void>(() => {});
  useFocusEffect(useCallback(() => {
    let revision = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      if (AppState.currentState !== 'active') return;
      const current = ++revision;
      setRefreshing(true);
      void (query ? Inbox.snapshot(query) : Inbox.snapshot()).then(snapshot => {
        if (revision !== current) return;
        setError(false);
        setArchiveAllowed(snapshot.accessGranted && snapshot.settings.enabled);
        setData({query, data: snapshot});
      }).catch(() => {
        if (revision !== current) return;
        setData(undefined);
        setArchiveAllowed(false);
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
    const state = AppState.addEventListener('change', value => {
      if (value === 'active') read();
      else { setArchiveAllowed(false); suspend(); }
    });
    const poll = setInterval(read, 30000);
    return () => {
      refresh.current = () => {};
      clearInterval(poll);
      unsubscribe();
      state.remove();
      suspend();
    };
  }, [query]));
  return { data: result?.query === query ? result?.data : undefined, archiveAllowed, error, refreshing, refresh: useCallback(() => refresh.current(), []) };
}
