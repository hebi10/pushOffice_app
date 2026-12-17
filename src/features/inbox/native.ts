import { NativeModule, requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export type InboxKind = 'schedule' | 'memo' | 'ignore';
export type InboxSettings = { enabled: boolean; packages: string[]; keywords: string[]; days: 7 | 14 | 30 };
export type InboxItem = {
  id: string; sourceApp: string; packageName: string; title: string; body: string;
  receivedAt: number; kind: InboxKind; startAt: number | null; state: 'pending' | InboxKind;
  icon: string | null; suggestedTitle: string; suggestedDate: string | null;
};
export type InboxMemo = {
  id: string; sourceApp: string; packageName: string; title: string; body: string;
  createdAt: number; updatedAt: number; scheduleId: string | null;
};
export type InboxChoice = { id: string; kind: InboxKind; title: string; startAt?: number | null; expectedState?: 'pending' | 'ignore' };
export type InboxSnapshot = {
  items: InboxItem[]; memos: InboxMemo[]; settings: InboxSettings; accessGranted: boolean;
  organized: number; sources: Record<string, string>;
};
export type InboxResult = { saved: string[]; failed: string[]; reminderFailed: boolean };
export type InboxApp = { packageName: string; name: string };

declare class InboxNativeModule extends NativeModule<{ inboxChanged: () => void }> {
  snapshot(): Promise<InboxSnapshot & { icons: Record<string, string> }>;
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
  snapshot: async (): Promise<InboxSnapshot> => {
    const data = await native().snapshot();
    // The bridge transports each icon only once, even in a long thread.
    const icons = data.icons;
    return { ...data, items: data.items.map(row => ({ ...row, icon: icons[row.packageName] ?? null })) };
  },
  subscribe: (fn: () => void) => {
    const listener = moduleInstance?.addListener('inboxChanged', fn);
    return () => { listener?.remove(); };
  },
  configure: async (settings: InboxSettings) => native().configure(settings),
  apps: async () => native().apps(),
  confirm: async (rows: InboxChoice[]) => native().confirm(rows),
  editMemo: async (id: string, updatedAt: number, title: string, body: string) =>
    native().editMemo(id, updatedAt, title, body),
  deleteMemo: async (id: string, updatedAt: number) => native().deleteMemo(id, updatedAt),
  convertMemo: async (id: string, updatedAt: number, title: string, startAt: number) =>
    native().convertMemo(id, updatedAt, title, startAt),
};
