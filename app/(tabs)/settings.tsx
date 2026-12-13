import { selectedAiStatus } from '@/src/features/ai/modelPresentation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppDialog } from '@/src/components/ui/AppDialog';
import { ScreenIntro } from '@/src/components/ui/ScreenIntro';
import { useFocusEffect, useRouter } from 'expo-router';
import { AssistantButton, AssistantTextField, assistantStyles as s } from '@/src/components/AssistantUI';
import { SettingsActionRow, SettingsChoiceRow, SettingsGroup, SettingsNote, SettingsStatusRow, SettingsToggleRow } from '@/src/components/settings/SettingsUI';
import { uiRadii, uiSizes, uiSpacing } from '@/src/lib/designTokens';
import { ENV } from '@/src/lib/env';
import { isFirebaseConfigured } from '@/src/lib/firebase';
import { BRIEFING_CITIES, isTrustedBriefingEndpoint } from '@/src/features/digest/externalBriefingRequest';
import { useTheme } from '@/src/contexts/ThemeContext';
import { useAppSelector } from '@/src/store/store';
import { saveAssistantSettings } from '@/src/features/storage/nativeSettings';
import { chooseLocalBackup, exportLocalBackup, getLastLocalBackup, restoreLocalBackup, unlockLocalBackup, type LocalBackupPreview } from '@/src/features/storage/localBackupService';
import { validateBackupPassword, type BackupHistory } from '@/src/features/storage/backupFlow';
import { requestNotificationPermission } from '@/src/features/notifications/permission';
import { reminderCapabilities } from '@/src/features/notifications/useNativeAssistant';
import { PushOfficeNative, type AiStatus, type AiDownloadProgress, type ReminderCapabilities, type NotificationSuggestion, type NotificationSuggestionStatus } from '@/modules/push-office-native';
import { showError } from '@/src/components/ui/toast';
import { getLegacyCloudState } from '@/src/features/storage/storageMode';
import { retryLegacyRecovery } from '@/src/features/storage/legacyRecovery';
import { subscribeOnActive, type LegacyCloudState } from '@/src/features/storage/recoveryPolicy';
import type { UserSettings } from '@/src/types';
export default function SettingsScreen() {
    const { colors } = useTheme();
    const router = useRouter();
    const settings = useAppSelector(x => x.settings);
    const [cap, setCap] = useState<ReminderCapabilities | null>(null);
    const [installedVersion, setInstalledVersion] = useState('');
    useEffect(() => {
      void PushOfficeNative.getInstalledVersion().then(setInstalledVersion).catch(() => setInstalledVersion(''));
    }, []);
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
    const [restoreSchedules, setRestoreSchedules] = useState(true);
    const [restoreSettings, setRestoreSettings] = useState(false);
    const [changePage, setChangePage] = useState(0);
    const [mergeExclusions, setMergeExclusions] = useState(false);
    const [schedulesOnly, setSchedulesOnly] = useState(false);
    const [selectedAi, setSelectedAi] = useState(() => selectedAiStatus(null));
    const [ai, setAi] = useState<AiStatus>({ status: 'error', message: '기기 지원 상태를 확인하고 있습니다.' });
    const [aiDownloading, setAiDownloading] = useState(false);
    const [aiChecking, setAiChecking] = useState(false);
    const [aiProgress, setAiProgress] = useState<AiDownloadProgress | null>(null);
    const aiDownloadInFlight = useRef(false);
    const aiStatusSequence = useRef(0);
    const [tileEnabled, setTileEnabled] = useState<boolean | null>(null);
    const [notificationStatus, setNotificationStatus] = useState<NotificationSuggestionStatus | null>(null);
    const [notificationDisclosure, setNotificationDisclosure] = useState<'enable' | 'access' | null>(null);
    const [refiningSuggestionId, setRefiningSuggestionId] = useState<string | null>(null);
    const [suggestions, setSuggestions] = useState<NotificationSuggestion[]>([]);
    const [suggestionsExpanded, setSuggestionsExpanded] = useState(false);
    const [notificationHelpExpanded, setNotificationHelpExpanded] = useState(false);
    const [section, setSection] = useState<'basic' | 'advanced'>('basic');
    const [editingTime, setEditingTime] = useState(false);
    const [editingExternal, setEditingExternal] = useState(false);
    const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);
    const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
    const [hour, setHour] = useState(String(settings.dailyBriefingTime.hour).padStart(2, '0'));
    const [minute, setMinute] = useState(String(settings.dailyBriefingTime.minute).padStart(2, '0'));
    const [city, setCity] = useState(settings.digestCity);
    const [keywords, setKeywords] = useState(settings.newsKeywords.join(', '));
    const [tickers, setTickers] = useState(settings.stockTickers.join(', '));
    const [language, setLanguage] = useState(settings.newsLanguage === 'en' ? 'en' : 'ko');
    useEffect(() => { setHour(String(settings.dailyBriefingTime.hour).padStart(2, '0')); setMinute(String(settings.dailyBriefingTime.minute).padStart(2, '0')); }, [settings.dailyBriefingTime.hour, settings.dailyBriefingTime.minute]);
    useEffect(() => setCity(settings.digestCity), [settings.digestCity]);
    useEffect(() => setKeywords(settings.newsKeywords.join(', ')), [settings.newsKeywords]);
    useEffect(() => setTickers(settings.stockTickers.join(', ')), [settings.stockTickers]);
    useEffect(() => setLanguage(settings.newsLanguage === 'en' ? 'en' : 'ko'), [settings.newsLanguage]);
    const checkAiStatus = useCallback(async () => {
      if (aiDownloadInFlight.current) return;
      const requestId = ++aiStatusSequence.current;
      setAiChecking(true);
      setSelectedAi(selectedAiStatus(null));
      void PushOfficeNative.getSelectedAiModel().then(selectedAiStatus).then(value => {
        if (requestId === aiStatusSequence.current) setSelectedAi(value);
      }).catch(() => { /* AICore download support is checked independently. */ });
      try {
        const result = await PushOfficeNative.getAiStatus();
        if (requestId === aiStatusSequence.current && !aiDownloadInFlight.current) {
          setAi(result);
          setAiProgress(null);
        }
      } catch {
        if (requestId === aiStatusSequence.current && !aiDownloadInFlight.current)
          setAi({ status: 'error', message: '기기 AI 상태를 확인하지 못했습니다. Android 빌드 또는 AICore 상태를 확인해 주세요.', errorCode: 'AI_STATUS_UNAVAILABLE', retryable: false });
      } finally {
        if (requestId === aiStatusSequence.current) setAiChecking(false);
      }
    }, []);
    const refresh = useCallback(() => { void getLegacyCloudState().then(setLegacy).catch(console.warn); reminderCapabilities().then(setCap).catch(() => setCap(null)); void checkAiStatus(); PushOfficeNative.getQuickTileEnabled().then(setTileEnabled).catch(() => setTileEnabled(null)); PushOfficeNative.getNotificationSuggestionStatus().then(setNotificationStatus).catch(() => setNotificationStatus(null)); PushOfficeNative.getNotificationSuggestions().then(setSuggestions).catch(() => setSuggestions([])); }, [checkAiStatus]);
    useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
    useFocusEffect(useCallback(() => {
      let active = true;
      void getLastLocalBackup().then(value => { if (active) setLastBackup(value); }).catch(() => {});
      return () => {
        active = false;
        backupSession.current++;
        setBackupPassword(''); setBackupConfirmation(''); setBackupMode(null);
        setEncryptedBackup(null); setBackupPreview(null);
      };
    }, []));
    useEffect(() => {
      if (section !== 'advanced') {
        backupSession.current++;
        setBackupPassword(''); setBackupConfirmation(''); setBackupMode(null);
        setEncryptedBackup(null); setBackupPreview(null);
      }
    }, [section]);
    useEffect(() => subscribeOnActive(AppState, refresh), [refresh]);
    useEffect(() => {
      const sub = PushOfficeNative.addListener('schedulesChanged', refresh);
      return () => sub.remove();
    }, [refresh]);
    useEffect(() => {
        const listener = PushOfficeNative.addListener('aiDownloadProgress', setAiProgress);
        return () => listener.remove();
    }, []);
    const downloadAi = async () => {
      if (aiDownloadInFlight.current) return;
      aiDownloadInFlight.current = true;
      aiStatusSequence.current += 1;
      setAiDownloading(true);
      setAiChecking(false);
      setAiProgress(null);
      try {
        const result = await PushOfficeNative.downloadAiModel();
        setAi(result);
        if (result.status === 'available') {
          const revision = aiStatusSequence.current;
          void PushOfficeNative.getSelectedAiModel().then(selectedAiStatus).then(value => {
            if (revision === aiStatusSequence.current) setSelectedAi(value);
          }).catch(() => {});
        }
        if (result.status === 'error') setNotice({ title: '기기 AI 다운로드', message: result.message });
      } catch {
        const failure: AiStatus = {
          status: 'error',
          message: '다운로드를 실행하지 못했습니다. Push Office를 열어 둔 상태에서 다시 시도해 주세요.',
          errorCode: 'AI_DOWNLOAD_REQUEST_FAILED',
          retryable: true,
        };
        setAi(failure);
        setNotice({ title: '기기 AI 다운로드', message: failure.message });
      } finally {
        aiDownloadInFlight.current = false;
        setAiDownloading(false);
      }
    };
    const toggleTile = async (enabled: boolean) => {
      try {
        await PushOfficeNative.setQuickTileEnabled(enabled);
        setTileEnabled(enabled);
        if (enabled) setNotice({ title: '빠른 설정', message: '기능을 켰습니다. 아래 타일 추가에서 시스템 빠른 설정에 배치해 주세요.' });
      } catch (error) { showError(error, '빠른 설정 사용 여부를 변경하지 못했습니다.'); }
    };
    const retryImport = async () => { setRecovering(true); try { setLegacy(await retryLegacyRecovery()); } catch (error) { showError(error, '이전 일정 원본을 보존하고 있어요. 다시 시도해 주세요.'); } finally { setRecovering(false); } };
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
        const result = await exportLocalBackup(password, schedulesOnly);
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
        const result = await restoreLocalBackup(backupPreview, { schedules: restoreSchedules, settings: restoreSettings, mergeExclusions });
        if (session !== backupSession.current) return;
        setBackupPreview(null);
        refresh();
        const details = '새 일정 ' + result.imported + '건 복원 · 기존 ID ' + result.skipped +
          '건 유지 · 반복 일정 ' + result.merged + '건에 제외 회차 추가 · 설정 ' + (result.settingsRestored ? '적용' : '유지');
        setNotice({ title: '백업 복원 결과', message: details +
          (result.alarmsReady ? '' : '\n알림 재예약을 확인하지 못했습니다. 알림 권한과 예약 상태를 다시 확인해 주세요.') +
          (result.widgetsReady ? '' : '\n위젯 갱신을 확인하지 못했습니다. 기본 설정에서 다시 시도해 주세요.') });
      } catch (error) { if (session === backupSession.current) backupFailure(error); }
      finally { finishBackup(); }
    };
    const save = async (patch: Partial<UserSettings>, success?: string): Promise<boolean> => {
        setSaveFeedback(null);
        try {
            await saveAssistantSettings(patch);
            if (success) setSaveFeedback(success);
            return true;
        } catch {
            setNotice({ title: '설정 저장 실패', message: '설정을 저장하지 못했습니다. 현재 값을 확인한 뒤 다시 시도해 주세요.' });
            return false;
        }
    };
    const input = (
        label: string,
        value: string,
        onChangeText: (next: string) => void,
        keyboardType: 'default' | 'number-pad' = 'default',
    ) => (
        <AssistantTextField
            label={label}
            value={value}
            onChangeText={onChangeText}
            keyboardType={keyboardType}
        />
    );
    const permission = async () => {
        try {
            const granted = await requestNotificationPermission();
            const next = await reminderCapabilities();
            setCap(next);
            if (granted && next && !next.notificationsAllowed) {
                setNotice({title:'기기 알림 차단', message:'시스템 앱 설정에서 알림과 일정 알림 카테고리를 모두 켜 주세요.'});
            }
        }
        catch { setNotice({ title: '알림 권한 확인', message: '권한 요청을 열지 못했습니다. 시스템 앱 설정에서 확인해 주세요.' }); }
    };
    const addTile = async () => { try {
        const status = await PushOfficeNative.requestAddTile();
        const labels: Record<string, string> = { added: '빠른 설정에 타일을 추가했어요.', already_added: '이미 빠른 설정에 추가되어 있어요.', not_added: '추가하지 않았어요. 빠른 설정 편집에서도 직접 배치할 수 있어요.', unsupported_manual: '이 Android 버전에서는 빠른 설정 편집에서 Push Office를 직접 추가해 주세요.' };
        setNotice({ title: '빠른 설정 타일', message: labels[status] ?? `시스템 응답: ${status}` });
    }
    catch (e) {
        showError(e, '타일 추가 요청을 열 수 없습니다.');
    } };
    const toggleCapture = async (enabled: boolean) => {
      if (enabled) {
        setNotificationDisclosure(notificationStatus?.accessGranted ? 'enable' : 'access');
        return;
      }
      try {
        await PushOfficeNative.setNotificationCaptureEnabled(false);
        refresh();
      } catch (error) { showError(error, '알림 분석 설정을 저장하지 못했습니다.'); }
    };
    const confirmDisclosure = () => {
      const intent = notificationDisclosure;
      setNotificationDisclosure(null);
      if (intent === 'access') {
        void PushOfficeNative.openNotificationAccessSettings().catch(e => showError(e, '알림 접근 설정을 열지 못했습니다.'));
      } else if (intent === 'enable') {
        void PushOfficeNative.setNotificationCaptureEnabled(true).then(refresh)
          .catch(e => showError(e, '알림 분석 사용 여부를 저장하지 못했습니다.'));
      }
    };
    const refineSuggestion = async (id: string) => {
      setRefiningSuggestionId(id);
      try {
        await PushOfficeNative.refineNotificationSuggestion(id);
        refresh();
      } catch (error) { showError(error, '기기 AI 분석에 실패했습니다. 기존 규칙 분석 결과는 유지됩니다.'); }
      finally { setRefiningSuggestionId(null); }
    };
    const reviewSuggestion = async (id: string) => {
      try { await PushOfficeNative.openNotificationSuggestion(id); }
      catch (error) { showError(error, '일정 후보를 열지 못했습니다.'); refresh(); }
    };
    const dismissSuggestion = async (id: string) => {
      try { await PushOfficeNative.dismissNotificationSuggestion(id); refresh(); }
      catch (error) { showError(error, '일정 후보를 삭제하지 못했습니다.'); }
    };
    const externalServiceConfigured = Boolean(ENV.FUNCTIONS_BASE_URL.trim()) && isFirebaseConfigured && isTrustedBriefingEndpoint(ENV.FUNCTIONS_BASE_URL.trim());
    const externalTypesSelected = [settings.digestTypes.weather, settings.digestTypes.news, settings.digestTypes.stocks]
      .filter(Boolean).length;
    const pin = async (kind: 'small' | 'agenda') => { try {
        const accepted = await PushOfficeNative.requestPinWidget(kind);
        setNotice({ title: '홈 화면 위젯', message: accepted ? '런처에 추가 요청을 전달했습니다. 표시된 확인 창에서 추가를 완료해 주세요.' : '이 런처는 위젯 추가 요청을 지원하지 않습니다. 홈 화면을 길게 누른 뒤 위젯에서 Push Office를 선택해 주세요.' });
    }
    catch (e) {
        showError(e, '위젯 추가 요청을 열 수 없습니다.');
    } };
    return (
      <>
        <ScrollView
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
        >
          <ScreenIntro
            title="설정"
            compact
          />
          <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: uiSpacing.xs }}>
            {([['basic', '기본 설정'], ['advanced', '고급 설정']] as const).map(([value, label]) => {
              const active = section === value;
              return (
                <TouchableOpacity
                  key={value}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={label}
                  onPress={() => { setSaveFeedback(null); setSection(value); }}
                  style={{
                    flex: 1,
                    minHeight: uiSizes.touchMinHeight,
                    borderRadius: uiRadii.field,
                    borderWidth: uiSizes.borderWidth,
                    borderColor: active ? colors.inputBorder : colors.surfaceBorder,
                    backgroundColor: active ? colors.primaryLight : colors.surface,
                    justifyContent: 'center',
                    alignItems: 'center',
                    flexDirection: 'row',
                    gap: uiSpacing.xs,
                    paddingHorizontal: uiSpacing.sm,
                  }}
                >
                  <Ionicons
                    name={value === 'basic' ? 'settings-outline' : 'options-outline'}
                    size={18}
                    color={active ? colors.primary : colors.textSecondary}
                  />
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14, flexShrink: 1 }}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {section === 'basic' ? (
            <>
              <SettingsGroup
                title="알림과 아침 브리핑"
                icon="notifications-outline"
              >
                <SettingsToggleRow
                  icon="notifications-outline"
                  title="전체 일정 알림"
                  description={settings.pushEnabled && cap && !cap.notificationsAllowed
                    ? '기기 알림이 차단됐습니다. 아래에서 알림 권한을 확인해 주세요.' : '일정 시작 알림'}
                  value={settings.pushEnabled}
                  onValueChange={v => { void save({ pushEnabled: v }); }}
                />
                <SettingsToggleRow
                  icon="sunny-outline"
                  title="매일 아침 브리핑"
                  description="설정한 시각에 오늘 일정 안내"
                  value={settings.dailyBriefingEnabled}
                  onValueChange={v => { void save({ dailyBriefingEnabled: v }); }}
                />
                <SettingsActionRow
                  icon="time-outline"
                  title="아침 브리핑 알림 시간"
                  description="알림 시각 선택"
                  status={String(settings.dailyBriefingTime.hour).padStart(2, '0') + ':' + String(settings.dailyBriefingTime.minute).padStart(2, '0')}
                  expanded={editingTime}
                  onPress={() => { setSaveFeedback(null); setEditingTime(value => !value); }}
                />
                {editingTime ? (
                  <View style={{ paddingHorizontal: uiSpacing.xs, paddingVertical: uiSpacing.sm, gap: uiSpacing.sm }}>
                    <View style={{ flexDirection: 'row', gap: uiSpacing.sm }}>
                      <View style={{ flex: 1, minWidth: 0 }}>{input('시 (0–23)', hour, setHour, 'number-pad')}</View>
                      <View style={{ flex: 1, minWidth: 0 }}>{input('분 (0–59)', minute, setMinute, 'number-pad')}</View>
                    </View>
                    <AssistantButton label="브리핑 시간 저장" icon="checkmark-outline" onPress={() => {
                      const h = Number(hour), m = Number(minute);
                      if (!/^\d{1,2}$/.test(hour) || !/^\d{1,2}$/.test(minute) || h > 23 || m > 59) {
                        setNotice({ title: '시간 확인', message: '0–23시, 0–59분으로 입력해 주세요.' });
                        return;
                      }
                      void save({ dailyBriefingTime: { hour: h, minute: m } }, '브리핑 시간을 저장했습니다.').then(ok => { if (ok) setEditingTime(false); });
                    }} />
                  </View>
                ) : null}
                {saveFeedback && !editingTime ? (
                  <View accessibilityRole="alert" style={{ backgroundColor: colors.inputBackground, paddingHorizontal: uiSpacing.sm, paddingVertical: uiSpacing.xs, flexDirection: 'row', alignItems: 'center', gap: uiSpacing.xs }}>
                    <Ionicons name="checkmark-circle-outline" size={18} color={colors.textSecondary} />
                    <Text style={{ color: colors.text, flex: 1 }}>{saveFeedback}</Text>
                  </View>
                ) : null}
                <SettingsActionRow
                  icon="shield-checkmark-outline"
                  title="알림 권한 확인 및 요청"
                  description={cap ? (cap.timing === 'exact' ? '정확한 알람 사용 가능' : '일반 알람 · 절전 시 지연될 수 있음') : '기기 권한을 확인하고 있습니다.'}
                  status={cap ? (cap.notificationsAllowed ? '허용됨' : '허용 필요') : '확인 중'}
                  onPress={() => { void permission(); }}
                />
                <SettingsActionRow
                  icon="refresh-outline"
                  title="알림 예약 및 위젯 다시 확인"
                  description="저장된 일정은 유지하고 예약과 위젯을 다시 갱신합니다."
                  onPress={() => { void PushOfficeNative.retryScheduleSync().then(result => {
                    setNotice({ title: '예약 상태 확인', message: result.alarmsReady && result.widgetsReady
                      ? '예약과 위젯 갱신을 완료했습니다. 알림 권한과 절전 설정도 확인해 주세요.'
                      : '일정은 보존되어 있습니다. 갱신하지 못한 항목을 다시 시도해 주세요.' });
                    refresh();
                  }).catch(error => showError(error, '예약 상태를 확인하지 못했습니다.')); }}
                />
                <SettingsActionRow
                  icon="settings-outline"
                  title="시스템 앱 설정 열기"
                  description="알림·권한 설정"
                  onPress={() => { void Linking.openSettings().catch(e => showError(e, '앱 설정을 열지 못했습니다.')); }}
                />
              </SettingsGroup>
              <SettingsGroup
                title="빠른 설정과 홈 위젯"
                icon="grid-outline"
              >
                <SettingsToggleRow
                  icon="grid-outline"
                  title="빠른 설정 사용"
                  description={tileEnabled === null ? '사용 상태를 확인하고 있습니다.' : '끄면 빠른 설정 타일이 중단됩니다.'}
                  value={tileEnabled === true}
                  disabled={tileEnabled === null}
                  onValueChange={v => { void toggleTile(v); }}
                />
                <SettingsActionRow
                  icon="add-circle-outline"
                  title="빠른 설정 타일 추가"
                  description="Android 빠른 설정에 배치"
                  status={tileEnabled === null ? '확인 중' : tileEnabled ? undefined : '꺼짐'}
                  busy={tileEnabled === null}
                  onPress={() => {
                    if (tileEnabled === true) void addTile();
                    else setNotice({ title: '빠른 설정', message: '먼저 빠른 설정 사용을 켜 주세요.' });
                  }}
                />
                <SettingsActionRow icon="calendar-outline" title="다음 일정 위젯 추가" description="가까운 일정 표시" onPress={() => { void pin('small'); }} />
                <SettingsActionRow icon="list-outline" title="오늘 일정 위젯 추가" description="오늘 일정 목록 표시" onPress={() => { void pin('agenda'); }} />
                <SettingsNote>위젯은 Android 홈 화면에서 실제 추가 여부를 확인하세요.</SettingsNote>
              </SettingsGroup>
              <SettingsGroup title="알림에서 일정 추천" icon="calendar-outline" description="사용자가 승인한 일정만 저장합니다.">
                <SettingsToggleRow
                  icon="sparkles-outline"
                  title="백그라운드 일정 후보 분석"
                  description="기기 내 알림 분석 · 기본값 꺼짐"
                  value={notificationStatus?.enabled ?? false}
                  disabled={!notificationStatus}
                  onValueChange={v => { void toggleCapture(v); }}
                />
                <SettingsActionRow
                  icon="shield-checkmark-outline"
                  title="다른 앱 알림 접근 권한"
                  description="이 권한은 다른 앱 알림 내용을 볼 수 있는 민감한 권한입니다."
                  status={notificationStatus === null ? '확인 중' : notificationStatus.accessGranted ? '허용됨' : '허용 필요'}
                  onPress={() => { setNotificationDisclosure('access'); }}
                />
                <SettingsActionRow
                  icon="calendar-outline"
                  title="추천 일정 후보"
                  description="제목·시각·원문 확인 후 승인"
                  status={notificationStatus ? `${suggestions.length}건` : '확인 중'}
                  expanded={suggestionsExpanded}
                  onPress={() => { refresh(); setSuggestionsExpanded(value => !value); }}
                />
                {suggestionsExpanded ? (
                  <View style={{ gap: uiSpacing.sm, padding: uiSpacing.sm }}>
                    {suggestions.length === 0 ? <SettingsNote>검토할 일정 후보가 없습니다. 알림 접근 허용과 분석 사용 여부를 확인해 주세요.</SettingsNote> : null}
                    {suggestions.map(item => (
                      <View key={item.id} style={{ backgroundColor: colors.inputBackground, borderWidth: uiSizes.borderWidth, borderColor: colors.inputBorder, borderRadius: uiRadii.field, padding: uiSpacing.sm, gap: uiSpacing.xs }}>
                        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>{item.title}</Text>
                        <Text style={{ color: colors.textSecondary }}>
                          {item.triage === 'needs_confirmation' || item.startAt === null
                            ? '날짜·시간 확인 필요 · 임의의 시각을 저장하지 않습니다.'
                            : `예정 시각: ${new Date(item.startAt).toLocaleString('ko-KR')}`}
                        </Text>
                        <Text style={{ color: colors.textSecondary }}>{item.sourceApp} · {item.analysis === 'on_device_ai' ? '기기 AI 분석' : '기본 규칙 분석'}</Text>
                        <Text style={{ color: colors.text }}>{item.excerpt}</Text>
                        <View style={{ gap: uiSpacing.xs }}>
                          {item.triage === 'confirmed_candidate' && item.startAt !== null && item.analysis === 'local_rules' && selectedAi.status === 'available' ? (
                            <AssistantButton label="기기 AI로 다시 분석" icon="sparkles-outline" secondary busy={refiningSuggestionId === item.id} onPress={() => { void refineSuggestion(item.id); }} />
                          ) : null}
                          <AssistantButton label={item.triage === 'needs_confirmation' ? '날짜·시간 확인' : '검토 후 저장'} icon="checkmark-outline" onPress={() => { void reviewSuggestion(item.id); }} />
                          <AssistantButton label="거절 · 삭제" icon="trash-outline" secondary onPress={() => { void dismissSuggestion(item.id); }} />
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}
                <SettingsNote>후보는 최대 24건·48시간 보관하며, 사용자가 승인한 일정만 저장합니다.</SettingsNote>
                <SettingsNote>날짜·시간 확인이 필요한 후보는 사용자가 직접 시각을 선택해야 하며, 임의로 시간을 지정하지 않습니다.</SettingsNote>
                <SettingsActionRow
                  icon="information-circle-outline"
                  title="알림 분석 방식·기기 제한 안내"
                  description="로컬 처리, AI 재분석, 절전·권한 제한"
                  expanded={notificationHelpExpanded}
                  onPress={() => setNotificationHelpExpanded(value => !value)}
                />
                {notificationHelpExpanded ? (
                  <>
                    <SettingsNote>새 알림은 백그라운드에서 로컬 규칙으로 선별합니다. 기기 AI를 지원하면 앱을 연 상태에서 후보별로 AI 재분석할 수 있습니다. 알림 원문은 AI 서버로 전송하지 않습니다. 날짜·시간이 명확한 일정과 사용자 확인이 필요한 약속 알림만 후보로 보관합니다. 불확실한 시각은 자동 입력하지 않습니다. 후보는 최대 24건·48시간이며, 기능을 끄면 후보를 삭제합니다. 모든 알림을 정확히 분석한다고 보장할 수는 없습니다.</SettingsNote>
                    <SettingsNote>앱을 종료해도 Android가 알림 접근 서비스를 실행할 때 새 알림을 분석합니다. 강제 종료·절전 제한·미지원 기기에서는 수집이나 AI 분석이 지연 또는 중단될 수 있습니다.</SettingsNote>
                  </>
                ) : null}
              </SettingsGroup>
              <SettingsGroup title="기기 내 음성과 AI" icon="mic-outline">
                <SettingsActionRow icon="layers-outline" title="기기 AI 모델 관리"
                  description={aiChecking ? '기본 모델 확인 중' : ['5종 모델 설치·테스트·선택', selectedAi.title, selectedAi.message].filter(Boolean).join(' · ')}
                  onPress={() => router.push('/ai-models')} />
                <SettingsStatusRow
                  icon="sparkles-outline"
                  title="Gemini Nano"
                  description={ai.message}
                />
                {(ai.status === 'downloadable' || (ai.status === 'error' && ai.retryable)) ? (
                  <SettingsActionRow
                    icon="cloud-download-outline"
                    title={ai.status === 'error' ? '기기 AI 다운로드 다시 시도' : '기기 AI 모델 다운로드'}
                    description="사용자 요청 시 다운로드"
                    busy={aiDownloading || aiChecking}
                    onPress={() => { void downloadAi(); }}
                  />
                ) : null}
                {ai.status !== 'available' || selectedAi.status !== 'available' ? (
                  <SettingsActionRow
                    icon="refresh-outline"
                    title="기기 AI 상태 다시 확인"
                    description="기기 AI 지원·설치 상태 재조회"
                    busy={aiChecking || aiDownloading}
                    onPress={() => { void checkAiStatus(); }}
                  />
                ) : null}
                {ai.errorCode ? <SettingsNote>진단 코드: {ai.errorCode} · 오류 원문이나 알림 내용은 전송하지 않습니다.</SettingsNote> : null}
                {aiDownloading || aiProgress ? (
                  <SettingsNote>{aiDownloading ? '다운로드 처리 중 · ' : ''}{aiProgress?.status === 'progress' && aiProgress.totalBytes > 0 ? `${Math.min(100, Math.round(aiProgress.bytesDownloaded / aiProgress.totalBytes * 100))}%` : aiProgress?.status === 'completed' ? '다운로드 완료' : aiProgress?.status === 'failed' ? `다운로드 실패${aiProgress.errorCode ? ` (${aiProgress.errorCode})` : ''}` : '진행 상태 확인 중'}</SettingsNote>
                ) : null}
                <SettingsActionRow
                  icon="mic-outline"
                  title="텍스트 · 음성 입력 열기"
                  description="녹음은 음성 시작 버튼을 누를 때만 실행됩니다."
                  onPress={() => { void PushOfficeNative.openQuickEntry().catch(e => showError(e, '입력 창을 열 수 없습니다.')); }}
                />
              </SettingsGroup>
            </>
          ) : (
            <>
              <SettingsGroup title="로컬 백업과 복원" icon="save-outline" description="일정·설정 파일 직접 관리">
                <SettingsNote>{lastBackup ? '최근 백업: ' + new Date(lastBackup.savedAt).toLocaleString('ko-KR') + (lastBackup.mode === 'encrypted' ? ' · 암호화' : ' · 일반 JSON') : '최근 백업 기록 없음'}</SettingsNote>
                <SettingsToggleRow icon="calendar-outline" title="일정만 백업"
                  description="파일에서 앱 설정을 제외합니다. 이 기능을 지원하는 버전에서 복원하세요."
                  value={schedulesOnly} disabled={backupBusy || backupMode !== null} onValueChange={setSchedulesOnly} />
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
                <SettingsNote>일정 제목·시각·설정과 승인한 일정의 원본 입력 문장이 포함됩니다. 로그인 정보·미승인 알림 후보·AI 모델·백업 비밀번호는 저장하지 않습니다. 일반 JSON은 암호화되지 않습니다.</SettingsNote>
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
                      description="현재 알림·테마·외부 정보 설정을 변경합니다."
                      value={restoreSettings}
                      disabled={backupBusy}
                      onValueChange={setRestoreSettings}
                    /> : <SettingsNote>앱 설정이 포함되지 않은 일정 전용 백업입니다.</SettingsNote>}
                    <AssistantButton
                      label="선택한 항목 복원"
                      icon="checkmark-outline"
                      busy={backupBusy}
                      disabled={(!restoreSchedules && !restoreSettings) || (restoreSchedules && backupPreview.changes.length > 0 && !mergeExclusions)}
                      onPress={() => { void applyBackupFile(); }}
                    />
                    <AssistantButton label="복원 취소" icon="close-outline" secondary disabled={backupBusy} onPress={() => setBackupPreview(null)} />
                  </View>
                ) : null}
              </SettingsGroup>
              <SettingsGroup
                title="선택한 외부 정보"
                icon="cloud-outline"
                description={externalServiceConfigured
                  ? `요청할 때만 조회 · 선택 ${externalTypesSelected}종 · 일정 내용 전송 없음`
                  : `외부 서비스 미연결 · 선택 ${externalTypesSelected}종 · 설정값만 저장`}
              >
                {externalServiceConfigured || editingExternal ? <>
                <SettingsToggleRow
                  icon="cloudy-outline"
                  title="날씨"
                  description="선택한 도시의 날씨를 조회합니다."
                  value={settings.digestTypes.weather}
                  onValueChange={v => { void save({ digestTypes: { ...settings.digestTypes, weather: v } }); }}
                />
                <SettingsToggleRow
                  icon="newspaper-outline"
                  title="뉴스"
                  description="선택한 뉴스 지역의 주요 뉴스를 조회합니다. 키워드는 로컬에만 보관합니다."
                  value={settings.digestTypes.news}
                  onValueChange={v => { void save({ digestTypes: { ...settings.digestTypes, news: v } }); }}
                />
                <SettingsToggleRow
                  icon="trending-up-outline"
                  title="주식"
                  description="관심 종목의 정보를 조회합니다."
                  value={settings.digestTypes.stocks}
                  onValueChange={v => { void save({ digestTypes: { ...settings.digestTypes, stocks: v } }); }}
                />
                </> : null}
                <SettingsActionRow
                  icon="options-outline"
                  title="외부 정보 상세 설정"
                  description="도시·뉴스 지역·종목"
                  expanded={editingExternal}
                  onPress={() => { setSaveFeedback(null); setEditingExternal(value => !value); }}
                />
                {editingExternal ? (
                  <View style={{ paddingHorizontal: uiSpacing.xs, paddingVertical: uiSpacing.sm, gap: uiSpacing.sm }}>
                    {input('날씨 도시', city, setCity)}
                    <Text style={[s.caption, { color: colors.textSecondary }]}>지원 도시: {BRIEFING_CITIES.map(([ko]) => ko).join(', ')}</Text>
                    {input('뉴스 키워드 (로컬 보관 · 서버 미전송)', keywords, setKeywords)}
                    <SettingsNote>뉴스 지역</SettingsNote>
                    <SettingsChoiceRow icon="globe-outline" title="한국" selected={language === 'ko'} onPress={() => setLanguage('ko')} />
                    <SettingsChoiceRow icon="globe-outline" title="미국" selected={language === 'en'} onPress={() => setLanguage('en')} />
                    {input('주식 종목 (쉼표 구분, 최대 5개)', tickers, setTickers)}
                    <AssistantButton label="외부 정보 설정 저장" icon="checkmark-outline" onPress={() => {
                      const news = keywords.split(',').map(x => x.trim()).filter(Boolean);
                      const symbols = tickers.split(',').map(x => x.trim()).filter(Boolean);
                      if (city.trim().length > 200 || news.length > 50 || news.some(x => x.length > 150) ||
                          symbols.length > 5 || symbols.some(x => x.length > 80)) {
                        setNotice({title:'외부 정보 설정 확인',message:'도시는 200자, 뉴스 키워드는 50개·각 150자, 종목은 5개·각 80자까지 입력해 주세요.'});
                        return;
                      }
                      void save({
                        digestCity: city.trim(),
                        newsKeywords: keywords.split(',').map(x => x.trim()).filter(Boolean),
                        newsLanguage: language.trim(),
                        stockTickers: tickers.split(',').map(x => x.trim()).filter(Boolean).slice(0, 5),
                      }, '외부 정보 설정을 저장했습니다.').then(ok => { if (ok) setEditingExternal(false); });
                    }} />
                  </View>
                ) : null}
                {saveFeedback && !editingExternal ? (
                  <View accessibilityRole="alert" style={{ backgroundColor: colors.inputBackground, paddingHorizontal: uiSpacing.sm, paddingVertical: uiSpacing.xs, flexDirection: 'row', alignItems: 'center', gap: uiSpacing.xs }}>
                    <Ionicons name="checkmark-circle-outline" size={18} color={colors.textSecondary} />
                    <Text style={{ color: colors.text, flex: 1 }}>{saveFeedback}</Text>
                  </View>
                ) : null}
              </SettingsGroup>
              {legacy?.pending ? <SettingsGroup title="이전 일정 가져오기" icon="cloud-download-outline">
                <SettingsNote>{legacy.message}</SettingsNote>
                <SettingsActionRow
                  icon="refresh-outline"
                  title="Firebase 일정 가져오기 다시 시도"
                  description="원본 보존"
                  busy={recovering}
                  onPress={() => { void retryImport(); }}
                />
              </SettingsGroup> : null}
              <SettingsGroup title="화면과 보관" icon="color-palette-outline">
                <SettingsChoiceRow icon="phone-portrait-outline" title="시스템 테마" selected={settings.themeMode === 'system'} onPress={() => { void save({ themeMode: 'system' }); }} />
                <SettingsChoiceRow icon="sunny-outline" title="밝은 테마" selected={settings.themeMode === 'light'} onPress={() => { void save({ themeMode: 'light' }); }} />
                <SettingsChoiceRow icon="moon-outline" title="어두운 테마" selected={settings.themeMode === 'dark'} onPress={() => { void save({ themeMode: 'dark' }); }} />
                <SettingsNote>일정은 기기에 저장됩니다. 앱 삭제 시 로컬 일정도 삭제되며 Android 자동 백업은 사용하지 않습니다.</SettingsNote>
                <SettingsNote>앱 삭제 전 고급 설정에서 일정·설정을 파일로 백업해 주세요.</SettingsNote>
              </SettingsGroup>
              <SettingsGroup title="개인정보와 지원" icon="shield-checkmark-outline">
                {installedVersion ? <SettingsNote>설치 버전 {installedVersion}</SettingsNote> : null}
                <SettingsNote>기기 AI 상태 확인 시 ML Kit가 식별자와 진단 정보를 처리할 수 있습니다.</SettingsNote>
                <SettingsActionRow
                  icon="document-text-outline"
                  title="개인정보처리방침"
                  description="데이터 처리·보관 정책"
                  onPress={() => { void Linking.openURL('https://hebi10.github.io/pushOffice_app/privacy/').catch(e => showError(e, '개인정보처리방침을 열 수 없습니다.')); }}
                />
                <SettingsActionRow
                  icon="mail-outline"
                  title="지원 문의"
                  description="메일 앱으로 문의"
                  onPress={() => { void Linking.openURL('mailto:asdlkj0104@gmail.com').catch(e => showError(e, '메일 앱을 열 수 없습니다.')); }}
                />
              </SettingsGroup>
            </>
          )}
        </ScrollView>
        <AppDialog
          visible={notificationDisclosure !== null}
          title="다른 앱 알림 접근 및 일정 분석 동의"
          message={"Push Office가 다른 앱의 알림 제목과 본문을 읽습니다. 인증번호·금융 알림처럼 민감한 내용도 권한 범위에 포함될 수 있습니다.\n\n날짜·시각이 명확한 일정뿐 아니라 날짜·시각 확인이 필요한 약속 알림도 기기 내에서 선별하고, 후보 제목·확인된 시각(없을 수 있음)·앱 이름·원문 일부를 최대 24건, 48시간 동안 보관합니다. 사용자가 승인하기 전에는 일정으로 저장하지 않습니다.\n\n앱 외부 서버로 알림 본문을 전송하지 않습니다. 기기 AI는 앱을 연 상태에서 별도 분석을 요청할 때만 사용하며, ML Kit는 별도 진단 정보를 처리할 수 있습니다.\n\n기능은 선택 사항이며 언제든 해제할 수 있습니다. 기능을 끄면 후보 기록을 삭제하고, Android 알림 접근 권한은 시스템 설정에서 철회할 수 있습니다.\n\n계속 진행하시겠습니까?"}
          confirmLabel={notificationDisclosure === 'access' ? '내용 확인 및 권한 설정' : '동의하고 기능 켜기'}
          cancelLabel="동의하지 않음"
          onDismiss={() => setNotificationDisclosure(null)}
          onConfirm={confirmDisclosure}
        />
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
