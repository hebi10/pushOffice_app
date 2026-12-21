import { NativeModule, requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';
import type { Destination } from './ConversationNavigation';

export type InboxKind = 'schedule' | 'memo' | 'ignore';
export type InboxSettings = { enabled: boolean; packages: string[]; keywords: string[]; days: number; maxMB: number;
  images: boolean; conversations: boolean; optionsConfirmed?: boolean; preferredImages?: boolean; preferredConversations?: boolean };
export type InboxItem = {
  id: string; sourceApp: string; packageName: string; title: string; body: string;
  receivedAt: number; kind: InboxKind; startAt: number | null; state: 'pending' | InboxKind;
  roomKey?: string | null; roomName?: string | null; hasImage?: boolean;
  icon: string | null; suggestedTitle: string; suggestedDate: string | null;
};
export type InboxMemo = {
  id: string; sourceApp: string; packageName: string; title: string; body: string;
  createdAt: number; updatedAt: number; scheduleId: string | null;
};
export type InboxChoice = { id: string; kind: InboxKind; title: string; startAt?: number | null; expectedState?: 'pending' | 'ignore' };
export type InboxRequest = {
  fromDay?: string; throughDay?: string;
  anchorId?: string; direction?: 'older' | 'newer' | 'around';
  agendaDays?: 1|3|7|14;
  mode: 'settings' | 'home' | 'apps' | 'rooms' | 'items' | 'memos'; source?: string | null; room?: string | null;
  page?: number; size?: number; filter?: 'all' | 'schedule' | 'memo'; photos?: boolean; search?: string;
};
export type InboxSnapshot = {
  hasOlder?: boolean; hasNewer?: boolean; anchorMissing?: boolean;
  roomPending?: number;
  groups: { latest: InboxItem; count: number; pending: number; hasRooms: boolean }[];
  apps: InboxApp[]; total: number; page: number; itemCount: number; usedBytes: number; storageError: boolean;
  items: InboxItem[]; memos: InboxMemo[]; settings: InboxSettings; accessGranted: boolean;
  organized: number; sources: Record<string, string>;
};
export type InboxResult = {
  saved: string[]; failed: string[]; reminderFailed: boolean;
  // Older Android builds return notification IDs only. Never guess the schedule ID.
  scheduleIds?: Record<string,string>;
};
export type InboxApp = { packageName: string; name: string };

declare class InboxNativeModule extends NativeModule<{ inboxChanged: () => void; inboxWidget: () => void }> {
  takeWidgetTarget(): Promise<string | null>;
  openWidgetSettings(manage: boolean): Promise<void>;
  locate(packageName: string, itemId: string | null): Promise<Destination>;
  snapshot(query: InboxRequest | Record<string,never>): Promise<InboxSnapshot & { icons: Record<string, string> }>;
  preview(settings: InboxSettings): Promise<{count: number; pending: number; token: string}>;
  retained(ids: string[]): Promise<boolean>;
  photo(id: string, thumbnail: boolean): Promise<string | null>;
  savePhoto(id: string): Promise<boolean>;
  configure(settings: InboxSettings): Promise<void>;
  apps(): Promise<InboxApp[]>;
  confirm(rows: InboxChoice[]): Promise<InboxResult>;
  editMemo(id: string, updatedAt: number, title: string, body: string): Promise<void>;
  deleteMemo(id: string, updatedAt: number): Promise<void>;
  convertMemo(id: string, updatedAt: number, title: string, startAt: number): Promise<string>;
}

const moduleInstance = Platform.OS === 'android' ? requireOptionalNativeModule<InboxNativeModule>('PushOfficeInbox') : null;
function native() {
  if (!moduleInstance) throw new Error('알림 정리 기능은 Push Office Android 빌드에서 사용할 수 있어요.');
  return moduleInstance;
}

export const Inbox = {
  takeWidgetTarget: async () => moduleInstance?.takeWidgetTarget() ?? null,
  openWidgetSettings: async (manage: boolean) => native().openWidgetSettings(manage),
  subscribeWidget: (fn: () => void) => {
    const listener = moduleInstance?.addListener('inboxWidget', fn);
    return () => { listener?.remove(); };
  },
  locate: (packageName: string, itemId?: string) => native().locate(packageName, itemId ?? null),
  snapshot: async (query?: InboxRequest): Promise<InboxSnapshot> => {
    const data = await native().snapshot(query ?? {});
    // The bridge transports each icon only once, even in a long thread.
    const icons = data.icons;
    const withIcon = (row: InboxItem) => ({ ...row, icon: icons[row.packageName] ?? null });
    return { ...data, items: data.items.map(withIcon),
      groups: data.groups.map(group => ({ ...group, latest: withIcon(group.latest) })) };
  },
  subscribe: (fn: () => void) => {
    const listener = moduleInstance?.addListener('inboxChanged', fn);
    return () => { listener?.remove(); };
  },
  retained: async (ids: string[]) => native().retained(ids),
  photo: async (id: string, thumbnail: boolean) => native().photo(id, thumbnail),
  savePhoto: async (id: string) => native().savePhoto(id),
  preview: async (settings: InboxSettings) => native().preview(settings),
  configure: async (settings: InboxSettings & {previewToken?: string}) => native().configure(settings),
  apps: async () => native().apps(),
  confirm: async (rows: InboxChoice[]) => native().confirm(rows),
  editMemo: async (id: string, updatedAt: number, title: string, body: string) =>
    native().editMemo(id, updatedAt, title, body),
  deleteMemo: async (id: string, updatedAt: number) => native().deleteMemo(id, updatedAt),
  convertMemo: async (id: string, updatedAt: number, title: string, startAt: number) =>
    native().convertMemo(id, updatedAt, title, startAt),
};
