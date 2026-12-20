import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { InboxSettings } from '@/src/features/inbox/InboxSettings';
import { Inbox } from '@/src/features/inbox/native';
import { AppDialog } from '@/src/components/ui/AppDialog';
import { ScreenIntro } from '@/src/components/ui/ScreenIntro';
import { router, useFocusEffect } from 'expo-router';
import { AssistantButton, AssistantTextField, assistantStyles as s } from '@/src/components/AssistantUI';
import { SettingsActionRow, SettingsChoiceRow, SettingsGroup, SettingsNote, SettingsToggleRow } from '@/src/components/settings/SettingsUI';
import { uiSpacing } from '@/src/lib/designTokens';
import { useTheme } from '@/src/contexts/ThemeContext';
import { useAppSelector } from '@/src/store/store';
import { saveAssistantSettings } from '@/src/features/storage/nativeSettings';
import { requestNotificationPermission } from '@/src/features/notifications/permission';
import { reminderCapabilities } from '@/src/features/notifications/useNativeAssistant';
import { PushOfficeNative, type ReminderCapabilities, type NotificationSuggestion } from '@/modules/push-office-native';
import { showError } from '@/src/components/ui/toast';
import type { UserSettings } from '@/src/types';
export default function SettingsScreen() {
    const { colors } = useTheme();
    const settings = useAppSelector(x => x.settings);
    const [cap, setCap] = useState<ReminderCapabilities | null>(null);
    const [installedVersion, setInstalledVersion] = useState('');
    useEffect(() => {
      void PushOfficeNative.getInstalledVersion().then(setInstalledVersion).catch(() => setInstalledVersion(''));
    }, []);
    const [tileEnabled, setTileEnabled] = useState<boolean | null>(null);
    const [suggestions, setSuggestions] = useState<NotificationSuggestion[]>([]);
    const [choosingTheme, setChoosingTheme] = useState(false);
    const [editingTime, setEditingTime] = useState(false);
    const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);
    const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
    const [hour, setHour] = useState(String(settings.dailyBriefingTime.hour).padStart(2, '0'));
    const [minute, setMinute] = useState(String(settings.dailyBriefingTime.minute).padStart(2, '0'));
    useEffect(() => { setHour(String(settings.dailyBriefingTime.hour).padStart(2, '0')); setMinute(String(settings.dailyBriefingTime.minute).padStart(2, '0')); }, [settings.dailyBriefingTime.hour, settings.dailyBriefingTime.minute]);
    const refresh = useCallback(() => {
      reminderCapabilities().then(setCap).catch(() => setCap(null));
      PushOfficeNative.getQuickTileEnabled().then(setTileEnabled).catch(() => setTileEnabled(null));
      PushOfficeNative.getNotificationSuggestions().then(setSuggestions).catch(() => setSuggestions([]));
    }, []);
    useFocusEffect(useCallback(() => {
      refresh();
      const sub = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
      return () => sub.remove();
    }, [refresh]));
    const toggleTile = async (enabled: boolean) => {
      try {
        await PushOfficeNative.setQuickTileEnabled(enabled);
        setTileEnabled(enabled);
        if (enabled) setNotice({ title: '빠른 설정', message: '기능을 켰습니다. 아래 타일 추가에서 시스템 빠른 설정에 배치해 주세요.' });
      } catch (error) { showError(error, '빠른 설정 사용 여부를 변경하지 못했습니다.'); }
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
    const reviewSuggestion = async (id: string) => {
      try { await PushOfficeNative.openNotificationSuggestion(id); }
      catch (error) { showError(error, '일정 후보를 열지 못했습니다.'); refresh(); }
    };
    const dismissSuggestion = async (id: string) => {
      try { await PushOfficeNative.dismissNotificationSuggestion(id); refresh(); }
      catch (error) { showError(error, '일정 후보를 삭제하지 못했습니다.'); }
    };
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
          <ScreenIntro title="설정" compact />
          <SettingsGroup title="화면 및 접근성" icon="color-palette-outline">
            <SettingsActionRow icon="contrast-outline" title="테마 설정"
              status={settings.themeMode === 'system' ? '시스템 설정' : settings.themeMode === 'light' ? '밝게' : '어둡게'}
              expanded={choosingTheme} onPress={() => setChoosingTheme(value => !value)} />
            {choosingTheme && <View accessibilityRole="radiogroup">
                <SettingsChoiceRow icon="phone-portrait-outline" title="시스템 테마" selected={settings.themeMode === 'system'} onPress={() => { void save({ themeMode: 'system' }).then(ok => { if (ok) setChoosingTheme(false); }); }} />
                <SettingsChoiceRow icon="sunny-outline" title="밝은 테마" selected={settings.themeMode === 'light'} onPress={() => { void save({ themeMode: 'light' }).then(ok => { if (ok) setChoosingTheme(false); }); }} />
                <SettingsChoiceRow icon="moon-outline" title="어두운 테마" selected={settings.themeMode === 'dark'} onPress={() => { void save({ themeMode: 'dark' }).then(ok => { if (ok) setChoosingTheme(false); }); }} />
            </View>}
            <SettingsActionRow icon="text-outline" title="폰트 및 글자 크기"
              description="기기에서 설정한 글자 모양과 크기를 사용합니다."
              onPress={() => { void Linking.sendIntent('android.settings.DISPLAY_SETTINGS').catch(e => showError(e, '화면 설정을 열 수 없습니다.')); }} />
          </SettingsGroup>
          <InboxSettings />
          <SettingsGroup title="알림에서 만든 일정" icon="calendar-outline">
            <SettingsActionRow title="알림 일정 요약" icon="list-outline"
              description="오늘부터 최대 14일까지 · 앱 알림과 홈 위젯 설정"
              onPress={()=>router.push('/inbox-agenda')} />
          </SettingsGroup>
          {suggestions.length > 0 ? <SettingsGroup title="이전 일정 후보" icon="time-outline">
            <SettingsNote>업데이트 전에 수신한 후보는 수신 후 48시간까지 검토할 수 있어요.</SettingsNote>
            {suggestions.map(item => <View key={item.id}>
              <SettingsActionRow icon="calendar-outline" title={item.title || item.sourceApp}
                description={item.excerpt} onPress={() => { void reviewSuggestion(item.id); }} />
              <AssistantButton label="후보 삭제" secondary onPress={() => { void dismissSuggestion(item.id); }} />
            </View>)}
          </SettingsGroup> : null}
              <SettingsGroup
                title="일정 알림"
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
                  title="오늘의 일정 안내"
                  description="설정한 시각에 오늘 일정 안내"
                  value={settings.dailyBriefingEnabled}
                  onValueChange={v => { void save({ dailyBriefingEnabled: v }); }}
                />
                <SettingsActionRow
                  icon="time-outline"
                  title="아침 안내 시간"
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
                    <AssistantButton label="안내 시간 저장" icon="checkmark-outline" onPress={() => {
                      const h = Number(hour), m = Number(minute);
                      if (!/^\d{1,2}$/.test(hour) || !/^\d{1,2}$/.test(minute) || h > 23 || m > 59) {
                        setNotice({ title: '시간 확인', message: '0–23시, 0–59분으로 입력해 주세요.' });
                        return;
                      }
                      void save({ dailyBriefingTime: { hour: h, minute: m } }, '안내 시간을 저장했습니다.').then(ok => { if (ok) setEditingTime(false); });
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
                  title="일정 알림 권한"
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
                <SettingsActionRow icon="apps-outline" title="앱별 알림 위젯 추가" description="홈 화면에서 자주 쓰는 앱의 알림 모음 열기"
                  onPress={() => { void Inbox.openWidgetSettings(false).catch(e => showError(e, '위젯 추가 화면을 열 수 없어요.')); }} />
                <SettingsActionRow icon="options-outline" title="앱별 알림 위젯 관리" description="위젯별 앱 선택과 순서 변경"
                  onPress={() => { void Inbox.openWidgetSettings(true).catch(e => showError(e, '위젯 관리 화면을 열 수 없어요.')); }} />
                <SettingsActionRow icon="calendar-outline" title="다음 일정 위젯 추가" description="가까운 일정 표시" onPress={() => { void pin('small'); }} />
                <SettingsActionRow icon="list-outline" title="오늘 일정 위젯 추가" description="오늘 일정 목록 표시" onPress={() => { void pin('agenda'); }} />
                <SettingsNote>위젯은 Android 홈 화면에서 실제 추가 여부를 확인하세요.</SettingsNote>
              </SettingsGroup>
              <SettingsGroup title="개인정보와 지원" icon="shield-checkmark-outline">
                {installedVersion ? <SettingsNote>설치 버전 {installedVersion}</SettingsNote> : null}
                <SettingsActionRow icon="download-outline" title="업데이트 확인" description="Google Play에서 확인"
                  onPress={() => { void Linking.openURL('https://play.google.com/store/apps/details?id=com.hebi96.pushOffice_app').catch(e => showError(e,'Google Play를 열 수 없습니다.')); }} />
                <SettingsNote>앱 삭제 시 기기 기록도 삭제됩니다. 마이에서 필요한 자료를 백업하세요.</SettingsNote>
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
