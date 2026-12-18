import type { InboxItem } from './native';

type Archive = {
  view: 'apps' | 'memos' | 'rooms' | 'items';
  page: number;
  search: string | null;
  photos: boolean;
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
  };
}

export function changeArchive(screen: Archive, filter: Partial<Pick<Archive, 'search' | 'photos' | 'view'>>): Archive {
  return { ...screen, ...filter, page: 1 };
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
  if (screen.search !== null) return changeArchive(screen, { search: null });
  if (screen.photos) return changeArchive(screen, { photos: false });
  return screen.parent;
}
