import type { InboxMemo } from '../inbox/native';
import type { NativeSchedule } from '../../../modules/push-office-native';
import type { UserSettings } from '../../types';

export declare const MAX_LOCAL_BACKUP_LENGTH: number;
export interface LocalBackupPayload {
  packageName: 'com.hebi96.pushOffice_app';
  version: 1 | 2;
  memos?: InboxMemo[];
  sources?: Record<string,string>;
  exportedAt: string;
  schedules: NativeSchedule[];
  settings: UserSettings | null;
}
export declare function createLocalBackup(
  schedules: NativeSchedule[],
  settings: UserSettings | null,
  hash: (value: string) => Promise<string>,
  now?: Date,
  extras?: { memos: InboxMemo[]; sources: Record<string,string> }
): Promise<string>;
export declare function parseLocalBackup(
  text: string,
  hash: (value: string) => Promise<string>
): Promise<LocalBackupPayload>;

export declare function planBackupMerge(current: NativeSchedule[], incoming: NativeSchedule[]): {
  newCount: number; existingCount: number;
  changes: Array<{id:string; title:string; version:number; added:number[]}>;
};
