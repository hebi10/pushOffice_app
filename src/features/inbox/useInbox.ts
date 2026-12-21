import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Inbox, type InboxItem, type InboxRequest, type InboxSnapshot } from './native';
import { edgeRequest, joinRoomPage, queueRoomEdge, roomPosition, roomRefresh, trimmedRoomAnchor, type PendingEdge, type RoomEdge } from './conversationPresentation';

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
  const [result, setData] = useState<{query?: InboxRequest; data: InboxSnapshot; restoreId?:string|null; checkId?:string; trimmedId?:string}>();
  const resume = useRef<{query?:InboxRequest; id:string|null} | null>(null);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [archiveAllowed, setArchiveAllowed] = useState(false);
  const [edge, setEdge] = useState<{loading?: RoomEdge; failed?: RoomEdge}>({});
  const position = useRef<{id:string|null; atBottom:boolean}>({id:null, atBottom:true});
  const extend = useRef<(side:RoomEdge,retry:boolean)=>void>(()=>{});
  // A new search keeps focus. Leaving the screen requires a fresh permission check.
  useFocusEffect(useCallback(() => () => setArchiveAllowed(false), []));
  const refresh = useRef<() => void>(() => {});
  useFocusEffect(useCallback(() => {
    let revision = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const room = query?.mode === 'items' && query.room != null;
    const first: InboxRequest = {...query, mode:'items', page:1};
    delete first.anchorId;
    delete first.direction;
    let roomData: InboxSnapshot | undefined;
    let busy = false;
    let needsRefresh = false;
    let waitingEdge: PendingEdge | undefined;
    let failed: RoomEdge | undefined;
    if (resume.current?.query !== query) resume.current = null;
    position.current = {id:null, atBottom:!query?.anchorId};
    setEdge({});
    const read = async (side?: RoomEdge, retry = false) => {
      if (AppState.currentState !== 'active') return;
      if (room && busy) {
        if (!side) needsRefresh = true;
        else if (roomData && edgeRequest(roomData,side)) waitingEdge = queueRoomEdge(waitingEdge,side,retry);
        return;
      }
      const previous = roomData;
      const boundary = side && previous && edgeRequest(previous, side);
      if (side && (!boundary || (side === failed && !retry))) return;
      const restoreId = room && !previous ? resume.current?.id : undefined;
      const request: InboxRequest | undefined = boundary ? {...first, ...boundary}
        : room && previous ? {...first, ...roomRefresh(previous, position.current.id, position.current.atBottom)}
        : restoreId !== undefined ? (restoreId ? {...first,anchorId:restoreId,direction:'around'} : first)
        : query;
      busy = true;
      const current = ++revision;
      if (side) setEdge({loading:side});
      else setRefreshing(true);
      try {
        let snapshot = await (request ? Inbox.snapshot(request) : Inbox.snapshot());
        if (revision !== current) return;
        let checkId: string | undefined;
        let trimmedId: string | undefined;
        // An expired edge cannot be merged. Re-read around the still visible message, or restart.
        if (room && snapshot.anchorMissing) {
          const visible = position.current.id;
          if (side && visible && visible !== request?.anchorId) {
            snapshot = await Inbox.snapshot({...first,anchorId:visible,direction:'around'});
            if (revision !== current) return;
          }
          if (snapshot.anchorMissing) snapshot = await Inbox.snapshot(first);
          if (revision !== current) return;
        } else if (side && previous) {
          if (previous.total !== snapshot.total || previous.roomPending !== snapshot.roomPending) needsRefresh = true;
          snapshot = joinRoomPage(previous,snapshot,side);
          if (side === 'older') trimmedId = trimmedRoomAnchor(previous,snapshot,position.current.id);
        }
        if (room) {
          resume.current = null;
          // React Native may skip retaining cells when a bounded window shifts without changing length.
          if (previous && previous.items[0]?.id !== snapshot.items[0]?.id && position.current.id &&
            (!position.current.atBottom || previous.hasNewer) &&
            snapshot.items.some(row=>row.id === position.current.id)) checkId = position.current.id;
          if (!side && previous && checkId && request?.direction === 'around') {
            trimmedId = trimmedRoomAnchor(previous,snapshot,checkId);
          }
          roomData = snapshot;
          if (side === failed || (failed && !edgeRequest(snapshot,failed))) failed = undefined;
        }
        setError(false);
        setArchiveAllowed(snapshot.accessGranted && snapshot.settings.enabled);
        setData({query, data: snapshot, restoreId, checkId, trimmedId});
      } catch {
        if (revision !== current) return;
        if (side) {
          failed = side;
          return;
        }
        roomData = undefined;
        setData(undefined);
        setArchiveAllowed(false);
        setError(true);
      } finally {
        if (revision === current) {
          busy = false;
          if (room) setEdge({failed});
          setRefreshing(false);
          if (needsRefresh) {
            needsRefresh = false;
            void read();
          } else if (waitingEdge) {
            const next = waitingEdge;
            waitingEdge = undefined;
            if (next.side !== side || next.retry) void read(next.side,next.retry);
          }
        }
      }
    };
    refresh.current = () => { void read(); };
    extend.current = (side,retry) => { if (room) void read(side,retry); };
    const suspend = () => {
      ++revision;
      clearTimeout(timer);
      if (roomData && roomData.accessGranted && roomData.settings.enabled) {
        resume.current = {query,id:roomPosition(roomData,position.current.id,position.current.atBottom)};
      }
      roomData = undefined;
      waitingEdge = undefined;
      failed = undefined;
      busy = needsRefresh = false;
      setEdge({});
      setData(undefined);
      setRefreshing(false);
    };
    void read();
    const unsubscribe = Inbox.subscribe(() => {
      clearTimeout(timer);
      timer = setTimeout(() => { void read(); }, 100);
    });
    const state = AppState.addEventListener('change', value => {
      if (value === 'active') void read();
      else { setArchiveAllowed(false); suspend(); }
    });
    const poll = setInterval(() => { void read(); }, 30000);
    return () => {
      refresh.current = () => {};
      extend.current = () => {};
      clearInterval(poll);
      unsubscribe();
      state.remove();
      suspend();
    };
  }, [query]));
  return { data: result?.query === query ? result?.data : undefined, archiveAllowed, error, refreshing,
    restoreId:result?.query === query ? result?.restoreId : undefined,
    checkId:result?.query === query ? result?.checkId : undefined,
    trimmedId:result?.query === query ? result?.trimmedId : undefined,
    edge, position, loadEdge:useCallback((side:RoomEdge,retry=false)=>extend.current(side,retry),[]),
    refresh: useCallback(() => refresh.current(), []) };
}
