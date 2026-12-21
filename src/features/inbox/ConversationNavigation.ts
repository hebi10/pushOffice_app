import type { InboxItem } from './native';
import type { RoomDates } from './roomDates';

export type Archive = {
  view: 'apps' | 'memos' | 'rooms' | 'items';
  page: number;
  search: string | null;
  photos: boolean;
  dates?: RoomDates;
  anchorId?: string;
  beforeSearch?: {id:string; photos:boolean};
  app?: { packageName: string; name: string; canGroup: boolean; groupingEnabled: boolean };
  room?: { key: string; name: string };
  parent?: Archive;
};

export function archiveRoot(memos: boolean): Archive {
  return { view: memos ? 'memos' : 'apps', page: 1, search: null, photos: false };
}

export function archiveRequest(screen: Archive) {
  const search = screen.search?.trim() ?? '';
  return {
    mode: screen.view === 'apps' && search ? 'items' as const : screen.view,
    source: screen.app?.packageName ?? null,
    room: screen.room?.key ?? null,
    search, photos: screen.photos, page: screen.page, size: 30,
    ...(screen.room && screen.search !== null && screen.dates ? screen.dates : {}),
    ...(screen.room && screen.anchorId ? {anchorId:screen.anchorId, direction:'around' as const} : {}),
  };
}

export function changeArchive(screen: Archive, filter: Partial<Pick<Archive, 'search' | 'photos' | 'view' | 'dates'>>): Archive {
  const next = { ...screen, ...filter, page: 1 };
  delete next.anchorId;
  if (!next.room || next.search === null) delete next.dates;
  return next;
}

export function beginArchiveSearch(screen: Archive, visibleId?: string | null): Archive {
  const next = changeArchive(screen, {search:''});
  if (screen.room && visibleId) {
    next.beforeSearch = {id:visibleId, photos:screen.photos};
    next.anchorId = visibleId;
  }
  return next;
}

type GroupLabel = Pick<InboxItem, 'packageName' | 'sourceApp' | 'roomKey' | 'roomName'>;

export function roomLabel(item: GroupLabel) {
  return item.roomKey ? item.roomName?.trim() || '이름 없는 채팅방' : '기타 알림';
}

export function openArchiveGroup(parent: Archive, latest: GroupLabel, hasRooms: boolean, groupingEnabled: boolean): Archive {
  const next = { ...archiveRoot(false), parent };
  if (parent.view === 'rooms') {
    // Empty string selects only unclassified notifications. Null would show the entire app.
    const room = { key: latest.roomKey ?? '', name: roomLabel(latest) };
    return { ...next, view: 'items', app: parent.app, room };
  }
  const { packageName, sourceApp } = latest;
  const canGroup = hasRooms || packageName === 'com.kakao.talk' || packageName === 'com.instagram.android';
  return { ...next, view: canGroup && groupingEnabled ? 'rooms' : 'items',
    app: { packageName, name: sourceApp, canGroup, groupingEnabled } };
}

export function syncGroupingPreference(screen: Archive, groupingEnabled: boolean): Archive {
  if (!screen.app?.canGroup || screen.app.groupingEnabled === groupingEnabled) return screen;
  // Room details are one level deeper. Drop room-only filters but preserve the app list page.
  const parent = screen.room ? screen.parent?.parent : screen.parent;
  return { ...archiveRoot(false), parent, view: groupingEnabled ? 'rooms' : 'items',
    app: { ...screen.app, groupingEnabled } };
}

export function archiveBack(screen: Archive): Archive | undefined {
  if (screen.search !== null) {
    const next = changeArchive(screen, {search:null});
    const saved = screen.beforeSearch;
    delete next.beforeSearch;
    if (saved && screen.photos === saved.photos) next.anchorId = saved.id;
    return next;
  }
  if (screen.photos) return changeArchive(screen, { photos: false });
  return screen.parent;
}

export type Destination = {
  status: 'ready' | 'missing' | 'inactive' | 'unavailable';
  packageName: string; name: string; canGroup: boolean; groupingEnabled: boolean;
  page: number; itemId?: string | null; roomKey?: string | null; roomName?: string | null;
};

export function archiveDestination(target: Destination): Archive | null {
  if (target.status === 'inactive' || target.status === 'unavailable') return null;
  const base = openArchiveGroup(archiveRoot(false), {
    packageName: target.packageName, sourceApp: target.name,
  }, target.canGroup, target.groupingEnabled);
  if (target.status !== 'ready' || !target.itemId) return base;
  // A name-derived group can contain several people. Locate the exact ID in All instead.
  const room = target.roomKey;
  const list = base.view === 'rooms' && room && !room.startsWith('name:')
    ? openArchiveGroup(base, {...target, sourceApp: target.name}, true, true)
    : changeArchive(base, {view: 'items'});
  return {...list, page: target.page, ...(list.room ? {anchorId:target.itemId} : {})};
}

/** Undefined is first entry, null is an explicit return to the live end. */
export function archiveScrollTarget(rows: Pick<InboxItem,'id'>[], initialId?: string,
  restoreId?: string | null, checkId?: string) {
  const id = checkId ?? (restoreId === undefined ? initialId : restoreId);
  const index = id ? rows.findIndex(row => row.id === id) : -1;
  if (index >= 0) return {kind:checkId ? 'preserve' : 'jump', index} as const;
  return {kind:id && !checkId && restoreId === undefined ? 'missing' : 'settled', index} as const;
}

export type ArchiveRequest = { packageName: string; itemId?: string };

/** Keep home IDs in memory. A new tap supersedes even a slow, already running lookup. */
export function createArchiveRequests() {
  let pending: ArchiveRequest | null = null;
  let holds = 0;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(callback => callback());
  return {
    current: () => holds ? null : pending,
    subscribe(callback: () => void) {
      listeners.add(callback);
      return () => { listeners.delete(callback); };
    },
    open(packageName: string, itemId?: string) {
      pending = {packageName, itemId};
      if (!holds) notify();
    },
    consume(request: ArchiveRequest) {
      if (pending === request) { pending = null; notify(); }
    },
    hold() {
      if (++holds === 1 && pending) notify();
      return () => { if (--holds === 0 && pending) notify(); };
    },
  };
}

export const archiveRequests = createArchiveRequests();
