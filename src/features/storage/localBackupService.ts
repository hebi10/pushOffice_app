import { Inbox } from '../inbox/native';
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PushOfficeNative, isPushOfficeNativeAvailable } from '../../../modules/push-office-native';
import { store } from '../../store/store';
import { localGetSettings, withSettingsLock } from './localStore';
import { withBackupSettingsRestore } from './nativeSettings';
import { planBackupMerge, createLocalBackup, parseLocalBackup, type LocalBackupPayload } from './localBackupCodec.mjs';
import { isEncryptedBackup, validateBackupPassword, recordSuccessfulBackup, readBackupHistory,
  type BackupMode, type BackupHistory } from './backupFlow';

const checksum = (text: string) =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text);
const HISTORY_KEY = '@pushoffice/last-local-backup-v1';

function requireAndroidBackup() {
  if (!isPushOfficeNativeAvailable) {
    throw new Error('백업·복원은 Push Office Android 앱에서 사용할 수 있습니다.');
  }
}

export interface LocalBackupPreview {
  payload: LocalBackupPayload;
  newCount: number;
  existingCount: number;
  changes: ReturnType<typeof planBackupMerge>['changes'];
  mode: BackupMode;
}
export type ChosenBackup = { kind: 'encrypted'; text: string } | { kind: 'preview'; preview: LocalBackupPreview };

export async function getLastLocalBackup(): Promise<BackupHistory | null> {
  return readBackupHistory(await AsyncStorage.getItem(HISTORY_KEY));
}

export async function exportLocalBackup(password?: string, schedulesOnly = false, includeMemos = false) {
  requireAndroidBackup();
  const mode: BackupMode = password === undefined ? 'plain' : 'encrypted';
  if (password !== undefined) validateBackupPassword(password);
  const schedules = await PushOfficeNative.getSchedules();
  const settings = schedulesOnly ? null : await withSettingsLock(async () => ({
    ...store.getState().settings,
    ...await localGetSettings(),
  }));
  const snapshot = includeMemos && !schedulesOnly ? await Inbox.snapshot() : null;
  const extras = snapshot ? {
    memos: snapshot.memos,
    sources: Object.fromEntries(schedules.filter(item => Object.hasOwn(snapshot.sources, item.id))
      .map(item => [item.id, snapshot.sources[item.id]])),
  } : undefined;
  const plain = await createLocalBackup(schedules, settings, checksum, new Date(), extras);
  const text = password === undefined ? plain : await PushOfficeNative.encryptLocalBackup(plain, password);
  const saved = await PushOfficeNative.createLocalBackupDocument(text);
  const history = await recordSuccessfulBackup(saved, mode,
    value => AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(value)));
  return { saved, count: schedules.length, mode, ...history };
}

async function previewLocalBackup(text: string, mode: BackupMode): Promise<LocalBackupPreview> {
  const payload = await parseLocalBackup(text, checksum);
  const plan = planBackupMerge(await PushOfficeNative.getSchedules(), payload.schedules);
  return {payload, mode, ...plan};
}

export async function chooseLocalBackup(): Promise<ChosenBackup | null> {
  requireAndroidBackup();
  const text = await PushOfficeNative.pickLocalBackupDocument();
  if (text === null) return null;
  if (isEncryptedBackup(text)) return {kind: 'encrypted', text};
  return {kind: 'preview', preview: await previewLocalBackup(text, 'plain')};
}

export async function unlockLocalBackup(text: string, password: string): Promise<LocalBackupPreview> {
  requireAndroidBackup();
  if (!isEncryptedBackup(text)) throw new Error('암호화 백업 파일을 선택해 주세요.');
  validateBackupPassword(password);
  const plain = await PushOfficeNative.decryptLocalBackup(text, password);
  return previewLocalBackup(plain, 'encrypted');
}

export async function restoreLocalBackup(
  preview: LocalBackupPreview,
  selection: { schedules: boolean; settings: boolean; memos?: boolean; mergeExclusions?: boolean },
): Promise<{ imported: number; skipped: number; alarmsReady: boolean; widgetsReady: boolean; merged: number; settingsRestored: boolean }> {
  requireAndroidBackup();
  if (selection.schedules && preview.changes.length && !selection.mergeExclusions) {
    throw new Error('반복 일정의 제외 회차 적용 여부를 먼저 확인해 주세요.');
  }
  if (!selection.schedules && !selection.settings && !selection.memos) {
    throw new Error('복원할 항목을 선택해 주세요.');
  }

  const restore = async () => {
    let imported = 0;
    let alarmsReady = true;
    let widgetsReady = true;
    let merged = 0;
    if (selection.schedules || selection.memos) {
      const incoming = selection.schedules ? preview.payload.schedules : [];
      const plan = planBackupMerge(await PushOfficeNative.getSchedules(), incoming);
      if (selection.schedules && (plan.newCount !== preview.newCount || JSON.stringify(plan.changes) !== JSON.stringify(preview.changes))) {
        throw new Error('일정이 변경되었습니다. 백업 파일을 다시 선택해 주세요.');
      }
      if (plan.changes.length && !selection.mergeExclusions) {
        throw new Error('반복 일정의 제외 회차 적용 여부를 먼저 확인해 주세요.');
      }
      const result = await PushOfficeNative.importBackupSchedules(incoming,
        plan.changes.map(({id,version}) => ({id,version})),
        selection.memos ? preview.payload.memos ?? [] : [],
        selection.schedules && selection.memos ? preview.payload.sources ?? {} : {});
      imported = result.imported;
      alarmsReady = result.alarmsReady;
      widgetsReady = result.widgetsReady;
      merged = plan.changes.length;
    }
    return {
      imported,
      skipped: selection.schedules ? preview.payload.schedules.length - imported : 0,
      alarmsReady, widgetsReady, merged,
      settingsRestored: selection.settings,
    };
  };
  if (!selection.settings) return restore();
  if (!preview.payload.settings) throw new Error('일정 전용 백업에는 설정이 없습니다.');
  return withBackupSettingsRestore(preview.payload.settings, restore);
}
