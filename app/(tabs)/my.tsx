import React, { useCallback, useRef, useState } from 'react';
import { AppState, ScrollView, Text, View } from 'react-native';
import { AppDialog } from '@/src/components/ui/AppDialog';
import { ScreenIntro } from '@/src/components/ui/ScreenIntro';
import { useFocusEffect } from 'expo-router';
import { AssistantButton, AssistantTextField, assistantStyles as s } from '@/src/components/AssistantUI';
import { SettingsActionRow, SettingsGroup, SettingsNote, SettingsToggleRow } from '@/src/components/settings/SettingsUI';
import { uiSpacing } from '@/src/lib/designTokens';
import { useTheme } from '@/src/contexts/ThemeContext';
import { chooseLocalBackup, exportLocalBackup, getLastLocalBackup, restoreLocalBackup, unlockLocalBackup, type LocalBackupPreview } from '@/src/features/storage/localBackupService';
import { validateBackupPassword, type BackupHistory } from '@/src/features/storage/backupFlow';
import { getLegacyCloudState } from '@/src/features/storage/storageMode';
import { retryLegacyRecovery } from '@/src/features/storage/legacyRecovery';
import { recoveryNotice, type LegacyCloudState } from '@/src/features/storage/recoveryPolicy';
import { GoogleAccountPanel } from '@/src/features/google';
import { Inbox } from '@/src/features/inbox/native';
import { archiveRequests } from '@/src/features/inbox/ConversationNavigation';
import { useSchedules } from '@/src/features/schedules';

export default function MyScreen() {
    const { colors } = useTheme();
    const schedules = useSchedules();
    const [includeMemos, setIncludeMemos] = useState(false);
    const [restoreMemos, setRestoreMemos] = useState(false);
    const [stats, setStats] = useState<{ organized:number; memos:number }>();
    const refresh = useCallback(() => {
      void getLegacyCloudState().then(setLegacy).catch(() => setLegacy(null));
      void Inbox.snapshot().then(({ organized, memos }) => setStats({ organized, memos: memos.length }))
        .catch(() => setStats(undefined));
    }, []);
    useFocusEffect(useCallback(() => {
      refresh();
      const unsubscribe = Inbox.subscribe(refresh);
      const state = AppState.addEventListener('change', next => { if (next === 'active') refresh(); });
      return () => { unsubscribe(); state.remove(); };
    }, [refresh]));
    const [legacy, setLegacy] = useState<LegacyCloudState | null>(null);
    const [recovering, setRecovering] = useState(false);
    const [backupBusy, setBackupBusy] = useState(false);
    const backupInFlight = useRef(false);
    const backupSession = useRef(0);
    const [backupMode, setBackupMode] = useState<'encrypt' | 'decrypt' | null>(null);
    const [backupPassword, setBackupPassword] = useState('');
    const [backupConfirmation, setBackupConfirmation] = useState('');
    const [encryptedBackup, setEncryptedBackup] = useState<string | null>(null);
    const [lastBackup, setLastBackup] = useState<BackupHistory | null>(null);
    const [backupPreview, setBackupPreview] = useState<LocalBackupPreview | null>(null);
    const working = backupBusy || !!backupMode || !!backupPreview || recovering;
    useFocusEffect(useCallback(() => working ? archiveRequests.hold() : undefined, [working]));
    const [restoreSchedules, setRestoreSchedules] = useState(true);
    const [restoreSettings, setRestoreSettings] = useState(false);
    const [changePage, setChangePage] = useState(0);
    const [mergeExclusions, setMergeExclusions] = useState(false);
    const [schedulesOnly, setSchedulesOnly] = useState(false);
    const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);
    useFocusEffect(useCallback(() => {
      let active = true;
      void getLastLocalBackup().then(value => { if (active) setLastBackup(value); }).catch(() => {});
      return () => {
        active = false;
        backupSession.current++;
        setIncludeMemos(false); setRestoreMemos(false);
        setBackupPassword(''); setBackupConfirmation(''); setBackupMode(null);
        setEncryptedBackup(null); setBackupPreview(null);
      };
    }, []));
    const retryImport = async () => { setRecovering(true); try { setLegacy(await retryLegacyRecovery()); } catch { setNotice({title:'이전 일정 가져오기',message:'원본과 기존 알림은 그대로 남아 있어요. 다시 시도해 주세요.'}); } finally { setRecovering(false); } };
    const backupFailure = (error: unknown) => {
      setNotice({ title: '백업·복원 오류', message: error instanceof Error ? error.message : '파일을 처리하지 못했습니다. 다시 확인해 주세요.' });
    };
    const clearBackupInput = () => {
      setBackupPassword(''); setBackupConfirmation(''); setBackupMode(null); setEncryptedBackup(null);
    };
    const beginBackup = () => {
      if (backupInFlight.current) return null;
      backupInFlight.current = true;
      setBackupBusy(true);
      return backupSession.current;
    };
    const finishBackup = () => { backupInFlight.current = false; setBackupBusy(false); };
    const showBackupPreview = (preview: LocalBackupPreview) => {
      clearBackupInput();
      setBackupPreview(preview);
      setRestoreMemos(false);
      setRestoreSchedules(true);
      setRestoreSettings(false);
      setMergeExclusions(false);
      setChangePage(0);
    };
    const saveBackupFile = async (password?: string) => {
      const session = beginBackup();
      if (session === null) return;
      clearBackupInput();
      setBackupPreview(null);
      try {
        const result = await exportLocalBackup(password, schedulesOnly, includeMemos);
        if (session !== backupSession.current) return;
        if (result.saved) {
          setLastBackup(result.history);
          setNotice({ title: '백업 저장 완료', message: '일정 ' + result.count + (schedulesOnly ? '건을 저장했습니다. ' : '건과 사용자 설정을 저장했습니다. ') +
            (result.mode === 'encrypted' ? '암호화 백업 비밀번호는 복구할 수 없으므로 안전하게 보관해 주세요.' :
              '일반 JSON 파일은 암호화되지 않으므로 안전한 위치에 보관해 주세요.') +
            (result.historyRecorded ? '' : '\n최근 백업 기록을 저장하지 못했습니다. 파일 저장은 완료되었습니다.') });
        }
      } catch (error) { if (session === backupSession.current) backupFailure(error); }
      finally { finishBackup(); }
    };
    const chooseBackupFile = async () => {
      const session = beginBackup();
      if (session === null) return;
      clearBackupInput();
      setBackupPreview(null);
      try {
        const chosen = await chooseLocalBackup();
        if (session !== backupSession.current || !chosen) return;
        if (chosen.kind === 'encrypted') {
          setEncryptedBackup(chosen.text); setBackupMode('decrypt');
        } else showBackupPreview(chosen.preview);
      } catch (error) { if (session === backupSession.current) backupFailure(error); }
      finally { finishBackup(); }
    };
    const unlockBackupFile = async () => {
      if (encryptedBackup === null) return;
      const password = backupPassword;
      try { validateBackupPassword(password); } catch (error) { backupFailure(error); return; }
      const session = beginBackup();
      if (session === null) return;
      setBackupPassword('');
      try {
        const preview = await unlockLocalBackup(encryptedBackup, password);
        if (session === backupSession.current) showBackupPreview(preview);
      } catch (error) { if (session === backupSession.current) backupFailure(error); }
      finally { finishBackup(); }
    };
    const applyBackupFile = async () => {
      if (!backupPreview) return;
      const session = beginBackup();
      if (session === null) return;
      try {
        const result = await restoreLocalBackup(backupPreview, { schedules: restoreSchedules, settings: restoreSettings, memos: restoreMemos, mergeExclusions });
        if (session !== backupSession.current) return;
        setBackupPreview(null);
        refresh();
        const details = (restoreMemos ? '메모를 복원했습니다. 중복 메모는 유지했습니다.\n' : '') + '새 일정 ' + result.imported + '건 복원 · 기존 ID ' + result.skipped +
          '건 유지 · 반복 일정 ' + result.merged + '건에 제외 회차 추가 · 설정 ' + (result.settingsRestored ? '적용' : '유지');
        setNotice({ title: '백업 복원 결과', message: details +
          (result.alarmsReady ? '' : '\n알림 재예약을 확인하지 못했습니다. 알림 권한과 예약 상태를 다시 확인해 주세요.') +
          (result.widgetsReady ? '' : '\n위젯 갱신을 확인하지 못했습니다. 설정에서 다시 시도해 주세요.') });
      } catch (error) { if (session === backupSession.current) backupFailure(error); }
      finally { finishBackup(); }
    };
    return (
      <>
        <ScrollView
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
        >
          <ScreenIntro title="마이페이지" compact />
          <GoogleAccountPanel />
          <View style={{flexDirection:'row',flexWrap:'wrap',gap:8,borderRadius:10,borderWidth:1,borderColor:colors.surfaceBorder,backgroundColor:colors.surface,padding:16}}>
            {[
              ['정리한 알림',stats?.organized],
              ['등록 일정',schedules.data?.length],
              ['저장 메모',stats?.memos],
            ].map(([label,count]) => <View key={label} accessible style={{flex:1,minWidth:80,alignItems:'center',gap:4}}>
              <Text style={{color:colors.textSecondary,fontSize:13}}>{label}</Text>
              <Text style={{color:colors.text,fontSize:24,fontWeight:'700'}}>{count ?? '—'}</Text>
            </View>)}
          </View>
              <SettingsGroup title="로컬 백업과 복원" icon="save-outline" description="일정·설정 파일 직접 관리">
                <SettingsNote>{lastBackup ? '최근 백업: ' + new Date(lastBackup.savedAt).toLocaleString('ko-KR') + (lastBackup.mode === 'encrypted' ? ' · 암호화' : ' · 일반 JSON') : '최근 백업 기록 없음'}</SettingsNote>
                <SettingsToggleRow icon="calendar-outline" title="일정만 백업"
                  description="파일에서 앱 설정을 제외합니다. 이 기능을 지원하는 버전에서 복원하세요."
                  value={schedulesOnly} disabled={backupBusy || backupMode !== null} onValueChange={setSchedulesOnly} />
                {!schedulesOnly ? <SettingsToggleRow icon="document-text-outline" title="저장 메모와 일정 출처 포함"
                  description="저장한 메모 내용과 앱 이름을 파일로 내보냅니다. 내 기기 밖에 저장할 때는 암호화를 권장합니다."
                  value={includeMemos} disabled={backupBusy || backupMode !== null} onValueChange={setIncludeMemos} /> : null}
                <SettingsActionRow
                  icon="lock-closed-outline"
                  title="암호화 백업 (권장)"
                  description="비밀번호로 보호된 .pobak 파일 저장"
                  busy={backupBusy}
                  onPress={() => { clearBackupInput(); setBackupPreview(null); setBackupMode('encrypt'); }}
                />
                <SettingsActionRow
                  icon="download-outline"
                  title="일반 JSON 백업"
                  description="암호화되지 않는 기존 형식"
                  busy={backupBusy}
                  onPress={() => { void saveBackupFile(); }}
                />
                <SettingsActionRow
                  icon="folder-open-outline"
                  title="백업 파일 선택 및 복원"
                  description="내용과 중복 일정 확인 후 복원"
                  busy={backupBusy}
                  onPress={() => { void chooseBackupFile(); }}
                />
                <SettingsNote>일정 제목·시각·설정과 승인한 일정의 원본 입력 문장이 포함됩니다. 로그인 정보·일반 알림·백업 비밀번호는 저장하지 않습니다. 일반 JSON은 암호화되지 않습니다.</SettingsNote>
                {backupMode ? (
                  <View style={{ gap: uiSpacing.xs, paddingHorizontal: uiSpacing.xs, paddingVertical: uiSpacing.sm }}>
                    <SettingsNote>{backupMode === 'encrypt' ? '12자 이상의 고유 비밀번호를 사용해 주세요. 잊어버리면 암호화 백업을 복구할 수 없습니다.' : '암호화 백업의 비밀번호를 입력해야 내용을 확인할 수 있습니다.'}</SettingsNote>
                    <AssistantTextField label="백업 비밀번호" value={backupPassword} onChangeText={setBackupPassword}
                      secureTextEntry autoCapitalize="none" maxLength={128} editable={!backupBusy} />
                    {backupMode === 'encrypt' ? <AssistantTextField label="비밀번호 확인" value={backupConfirmation}
                      onChangeText={setBackupConfirmation} secureTextEntry autoCapitalize="none" maxLength={128} editable={!backupBusy} /> : null}
                    <AssistantButton label={backupMode === 'encrypt' ? '암호화하여 저장' : '잠금 해제 및 내용 확인'}
                      icon="lock-open-outline" busy={backupBusy} onPress={() => {
                        if (backupMode === 'decrypt') { void unlockBackupFile(); return; }
                        try { validateBackupPassword(backupPassword, backupConfirmation); }
                        catch (error) { backupFailure(error); return; }
                        void saveBackupFile(backupPassword);
                      }} />
                    <AssistantButton label="취소" icon="close-outline" secondary disabled={backupBusy} onPress={clearBackupInput} />
                  </View>
                ) : null}
                {backupPreview ? (
                  <View style={{ gap: uiSpacing.xs, paddingHorizontal: uiSpacing.xs, paddingVertical: uiSpacing.sm }}>
                    <SettingsNote>백업 날짜: {new Date(backupPreview.payload.exportedAt).toLocaleString('ko-KR')} · {backupPreview.mode === 'encrypted' ? '암호화 검증 완료' : '일반 JSON 체크섬 확인'}</SettingsNote>
                    <SettingsNote>파일 일정 {backupPreview.payload.schedules.length}건 · 신규 {backupPreview.newCount}건 · 기존 ID 중복 {backupPreview.existingCount}건</SettingsNote>
                    <SettingsToggleRow
                      icon="calendar-outline"
                      title="일정 복원"
                      description="기존 일정은 유지하고 신규 일정을 추가합니다."
                      value={restoreSchedules}
                      disabled={backupBusy}
                      onValueChange={setRestoreSchedules}
                    />
                    {backupPreview.payload.version === 2 ? <SettingsToggleRow icon="document-text-outline"
                      title={'저장 메모 ' + backupPreview.payload.memos!.length + '건과 일정 출처 복원'}
                      description="이미 저장한 메모는 덮어쓰지 않습니다. 출처는 일정 복원 시 적용합니다."
                      value={restoreMemos} disabled={backupBusy} onValueChange={setRestoreMemos} /> : null}
                    {restoreSchedules && backupPreview.changes.length > 0 ? <>
                      <SettingsNote>백업에서 변경·삭제한 반복 회차가 있습니다. 아래 원래 시각을 건너뛰고 기존 일정의 다른 내용은 유지합니다.</SettingsNote>
                      {backupPreview.changes.slice(changePage * 5,changePage * 5 + 5).map(row => <SettingsNote key={row.id}>
                        {row.title + ' · ' + row.added.length + '회 · ' + row.added.slice(0,3).map(at => new Date(at).toLocaleString('ko-KR')).join(', ') + (row.added.length > 3 ? ' 외' : '')}
                      </SettingsNote>)}
                      {backupPreview.changes.length > 5 ? <>
                        <SettingsNote>{(changePage+1) + ' / ' + Math.ceil(backupPreview.changes.length/5) + '쪽'}</SettingsNote>
                        <AssistantButton label="이전 변경 목록" secondary disabled={changePage === 0} onPress={() => setChangePage(page => page-1)}/>
                        <AssistantButton label="다음 변경 목록" secondary disabled={(changePage+1)*5 >= backupPreview.changes.length} onPress={() => setChangePage(page => page+1)}/>
                      </> : null}
                      <SettingsToggleRow icon="repeat-outline" title={'반복 일정 ' + backupPreview.changes.length + '건의 제외 회차 추가'}
                        description="확인해야 일정 복원을 진행합니다. 취소하면 기존 일정은 바뀌지 않습니다."
                        value={mergeExclusions} disabled={backupBusy} onValueChange={setMergeExclusions}/>
                    </> : null}
                    {backupPreview.payload.settings ? <SettingsToggleRow
                      icon="options-outline"
                      title="설정 적용"
                      description="현재 일정 알림·테마 설정을 변경합니다."
                      value={restoreSettings}
                      disabled={backupBusy}
                      onValueChange={setRestoreSettings}
                    /> : <SettingsNote>앱 설정이 포함되지 않은 일정 전용 백업입니다.</SettingsNote>}
                    <AssistantButton
                      label="선택한 항목 복원"
                      icon="checkmark-outline"
                      busy={backupBusy}
                      disabled={(!restoreSchedules && !restoreSettings && !restoreMemos) || (restoreSchedules && backupPreview.changes.length > 0 && !mergeExclusions)}
                      onPress={() => { void applyBackupFile(); }}
                    />
                    <AssistantButton label="복원 취소" icon="close-outline" secondary disabled={backupBusy} onPress={() => setBackupPreview(null)} />
                  </View>
                ) : null}
              </SettingsGroup>
              {legacy?.pending ? <SettingsGroup title="이전 일정 가져오기" icon="cloud-download-outline">
                <SettingsNote>{recoveryNotice(legacy)}</SettingsNote>
                <SettingsActionRow
                  icon="refresh-outline"
                  title="이전 일정 가져오기 다시 시도"
                  description="원본 보존"
                  busy={recovering}
                  onPress={() => { void retryImport(); }}
                />
              </SettingsGroup> : null}
        </ScrollView>
        <AppDialog
          visible={notice !== null}
          title={notice?.title ?? ''}
          message={notice?.message ?? ''}
          showCancel={false}
          onDismiss={() => setNotice(null)}
          onConfirm={() => setNotice(null)}
        />
      </>
    );
}
