import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SchedulePickerDialog } from '@/src/components/schedule/SchedulePickerDialog';
import { archiveRequests } from '@/src/features/inbox/ConversationNavigation';
import { GoogleScheduleTransfer, useGoogleTransferLabel } from '@/src/features/google';
import { singleDraft } from '@/src/features/google/calendar';
import { SchedulePickerField } from '@/src/components/schedule/SchedulePickerField';
import { EmptyState } from '@/src/components/EmptyState';
import { ScreenIntro } from '@/src/components/ui/ScreenIntro';
import { uiRadii, uiSizes, uiSpacing, uiTypography } from '@/src/lib/designTokens';
import { AppDialog } from '@/src/components/ui/AppDialog';
import { Calendar, LocaleConfig } from 'react-native-calendars';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { Timestamp } from 'firebase/firestore';
import { AssistantButton, AssistantCard, AssistantTextField, SettingRow, assistantStyles as s } from '@/src/components/AssistantUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { useScheduleDetail, useUpdateSchedule, useDeleteSchedule, useSetScheduleCompleted } from '@/src/features/schedules';
import { PushOfficeNative, isPushOfficeNativeAvailable } from '@/modules/push-office-native';
import { refreshDraft, toNativeSchedule } from '@/src/features/schedules/scheduleCodec';
import { describeScheduleConflicts } from '@/src/features/schedules/scheduleConflictPresentation';
import { dayjs } from '@/src/lib/time';
import { showError, showToast, showNotice, confirmAction } from '@/src/components/ui/toast';
import type { RepeatType, ScheduleDoc } from '@/src/types';
import { isSafeMeetingUrl, normalizeScheduleExtras } from '@/src/features/schedules/scheduleExtras';
import { normalizeScheduleCategory, scheduleCategoryLabel, type ScheduleCategory } from '@/src/features/schedules/scheduleCategories.mjs';
import { ScheduleCategoryOptions } from '@/src/components/schedule/ScheduleCategoryOptions';
import { MAX_REMINDER_OFFSETS, REMINDER_OFFSETS, normalizeReminderOffsets, reminderOffsetLabel, toggleReminderOffset } from '@/src/features/schedules/scheduleReminders.mjs';

LocaleConfig.locales.ko = {
  monthNames: Array.from({ length: 12 }, (_, i) => `${i + 1}월`),
  monthNamesShort: Array.from({ length: 12 }, (_, i) => `${i + 1}월`),
  dayNames: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'],
  dayNamesShort: ['일', '월', '화', '수', '목', '금', '토'],
  today: '오늘',
};
LocaleConfig.defaultLocale = 'ko';

function editableValues(row: ScheduleDoc) {
  return JSON.stringify([row.title, dayjs(row.startAt.toDate()).format('YYYY-MM-DD'),
    dayjs(row.startAt.toDate()).format('HH:mm'), row.endAt ? dayjs(row.endAt.toDate()).format('YYYY-MM-DD HH:mm') : '',
    row.location ?? '', row.meetingUrl ?? '', row.notes ?? '', row.category ?? null,
    !!row.isAllDay, row.notificationEnabled, normalizeReminderOffsets(row.reminderOffsets), row.repeatType]);
}

export default function ScheduleDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const detail = useScheduleDetail(id);
  const update = useUpdateSchedule();
  const remove = useDeleteSchedule();
  const complete = useSetScheduleCompleted();
  const checkingConflict = useRef(false);
  const [checking, setChecking] = useState(false);
  const completed = detail.data?.completedAt != null;
  const isSeries = !!detail.data && detail.data.repeatType !== 'none';
  const { colors, isDark } = useTheme();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [end, setEnd] = useState('');
  const [location, setLocation] = useState('');
  const [meetingUrl, setMeetingUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [category, setCategory] = useState<ScheduleCategory | null>(null);
  const [allDay, setAllDay] = useState(false);
  const [notification, setNotification] = useState(true);
  const [reminderOffsets, setReminderOffsets] = useState<number[]>([0]);
  const [repeat, setRepeat] = useState<RepeatType>('none');
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [hour, setHour] = useState('00');
  const [minute, setMinute] = useState('00');
  const [pendingDialog, setPendingDialog] = useState<'repeat' | 'delete' | 'invalid-time' | 'completion' | null>(null);
  const [transferId, setTransferId] = useState<string | null>(null);
  const transferLabel = useGoogleTransferLabel();
  const [pickerTarget, setPickerTarget] = useState<'start' | 'end'>('start');

  const [base, setBase] = useState<ScheduleDoc | null>(null);
  const dirty = !!base && editableValues(base) !== JSON.stringify([title, date, time, end, location,
    meetingUrl, notes, category, allDay, notification, reminderOffsets, repeat]);
  const conflict = !!base && !!detail.data && base.id === id && base.updatedAt.toMillis() !== detail.data.updatedAt.toMillis() && dirty;
  const editing = dirty || checking || dateOpen || timeOpen || pendingDialog !== null;
  useEffect(() => editing ? archiveRequests.hold() : undefined, [editing]);

  useEffect(() => {
    const record = detail.data;
    if (!record || record.id !== id) return;
    if (!refreshDraft(base?.id === id, base?.updatedAt.toMillis() === record.updatedAt.toMillis(), dirty)) return;
    setBase(record);
    setTitle(record.title);
    setDate(dayjs(record.startAt.toDate()).format('YYYY-MM-DD'));
    setTime(dayjs(record.startAt.toDate()).format('HH:mm'));
    setEnd(record.endAt ? dayjs(record.endAt.toDate()).format('YYYY-MM-DD HH:mm') : '');
    setLocation(record.location ?? '');
    setMeetingUrl(record.meetingUrl ?? '');
    setNotes(record.notes ?? '');
    setCategory(record.category ?? null);
    setAllDay(!!record.isAllDay);
    setNotification(record.notificationEnabled);
    setReminderOffsets(normalizeReminderOffsets(record.reminderOffsets));
    setRepeat(record.repeatType);
  }, [detail.data, base, id, dirty]);

  const parse = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value)) {
      throw new Error('날짜는 YYYY-MM-DD, 시간은 HH:mm 형식으로 입력해 주세요.');
    }
    const result = new Date(value.replace(' ', 'T') + ':00');
    if (!Number.isFinite(result.getTime()) || dayjs(result).format('YYYY-MM-DD HH:mm') !== value) {
      throw new Error('실제 존재하는 날짜와 시간을 입력해 주세요.');
    }
    return result;
  };

  const save = async () => {
    if (checkingConflict.current || update.isPending || !detail.data) return;
    if (!base || base.id !== id || conflict) {
      showNotice('일정 변경 확인', '다른 화면에서 변경된 일정입니다. 수정 내용을 확인하고 최신 일정을 다시 불러와 주세요.');
      return;
    }
    checkingConflict.current = true;
    setChecking(true);
    try {
      const start = parse(`${date} ${allDay ? '00:00' : time}`);
      const finish = end.trim() ? parse(end.trim()) : null;
      const extras = normalizeScheduleExtras({ location, meetingUrl, notes });
      const data = {
        updatedAt: base.updatedAt, title, startAt: Timestamp.fromDate(start),
        endAt: finish ? Timestamp.fromDate(finish) : null,
        isAllDay: allDay, repeatType: repeat, notificationEnabled: notification,
        ...extras, category: normalizeScheduleCategory(category),
        reminderOffsets: normalizeReminderOffsets(reminderOffsets),
      };
      const commit = async () => {
        try {
          const result = await update.mutateAsync({ id, data });
          setBase(previous => previous?.id === id ? { ...previous, ...data, updatedAt: Timestamp.fromMillis(result.savedAt) } : previous);
          if (!result.alarmsReady || !result.widgetsReady) {
            showNotice('일정 수정 완료', '일정은 수정했습니다. 설정에서 알림 예약 및 위젯을 다시 확인해 주세요.');
          } else showToast('일정을 수정했습니다.');
        } catch (error) { showError(error, '저장하지 못했습니다.'); }
      };
      if (isPushOfficeNativeAvailable) {
        const overlaps = await PushOfficeNative.checkScheduleConflicts(toNativeSchedule({...detail.data,...data}), null);
        if (overlaps.length) {
          confirmAction('겹치는 일정 확인', describeScheduleConflicts(overlaps, repeat !== 'none') + '\n\n확인하면 현재 입력값을 그대로 저장합니다.', () => { void commit(); });
          return;
        }
      }
      await commit();
    } catch (error) { showError(error, '저장하지 못했습니다.'); }
    finally { checkingConflict.current = false; setChecking(false); }
  };

  const changeCompletion = async () => {
    if (!detail.data || complete.isPending || update.isPending || remove.isPending) return;
    try {
      const result = await complete.mutateAsync({ id, completed: !completed });
      if (!result.alarmsReady || !result.widgetsReady) {
        showNotice('상태 변경 완료', '완료 상태는 저장했습니다. 설정에서 알림 예약 및 위젯을 다시 확인해 주세요.');
      } else showToast(completed ? '완료를 되돌렸습니다.' : '일정을 완료했습니다.');
    } catch (error) { showError(error, '완료 상태를 변경하지 못했습니다.'); }
  };
  const openSavedMeetingUrl = () => {
    const url = detail.data?.meetingUrl;
    if (!url || !isSafeMeetingUrl(url)) {
      showError(new Error('회의 링크 주소를 확인해 주세요.'), '회의 링크를 열지 못했습니다.');
      return;
    }
    void Linking.openURL(url).catch(error => showError(error, '회의 링크를 열지 못했습니다.'));
  };

  const confirmSave = () => {
    if (detail.data?.repeatType !== 'none' || repeat !== 'none') {
      setPendingDialog('repeat');
    } else {
      void save();
    }
  };

  const openDatePicker = (target: 'start' | 'end') => {
    setPickerTarget(target);
    setDateOpen(true);
  };

  const openTimePicker = (target: 'start' | 'end') => {
    setPickerTarget(target);
    const source = target === 'start' ? time : (end.trim().split(' ')[1] || time);
    const [h = '00', m = '00'] = source.split(':');
    setHour(h);
    setMinute(m);
    setTimeOpen(true);
  };

  const field = (label: string, value: string, onChangeText: (next: string) => void, placeholder?: string) => (
    <AssistantTextField
      label={label}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
    />
  );

  const overviewEndDate = end.trim() ? dayjs(end.replace(' ', 'T')) : null;
  const overviewEnd = overviewEndDate?.isValid()
    ? overviewEndDate.format(allDay ? 'YYYY년 M월 D일 (ddd)' : 'YYYY년 M월 D일 (ddd) HH:mm')
    : end;

  if (!detail.data) {
    return (
      <View style={[s.content, styles.missingScreen, { backgroundColor: colors.background }]}>
        <ScreenIntro
          eyebrow="PUSH OFFICE · 일정"
          title="일정 상세"
          description="기기에 저장된 일정의 상세 정보를 확인합니다."
        />
        {detail.isLoading ? (
          <View style={styles.missingContent}>
            <ActivityIndicator accessibilityLabel="일정 불러오는 중" size="large" color={colors.primary} />
            <Text style={[s.body, { color: colors.textSecondary }]}>일정을 불러오는 중입니다.</Text>
          </View>
        ) : (
          <EmptyState message={detail.isError
            ? '일정을 불러오지 못했습니다. 다시 확인해 주세요.'
            : '일정을 찾을 수 없습니다. 삭제되었을 수 있습니다.'}
          />
        )}
        <AssistantButton label="일정 목록으로 돌아가기" icon="arrow-back-outline" secondary onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenIntro title="일정 관리" compact />
        {conflict ? <>
          <Text accessibilityRole="alert" style={[s.body, {color:colors.text}]}>저장된 일정이 변경되었습니다. 작성 중인 내용은 유지했습니다.</Text>
          <AssistantButton label="수정 내용 버리고 최신 일정 불러오기" secondary onPress={() => setBase(null)} />
        </> : null}
        {!!detail.data.excludedStarts?.length ? (
          <Text style={[s.caption, { color: colors.textSecondary }]}>
            {'개별 변경·삭제된 회차 ' + detail.data.excludedStarts.length + '건. 기존 제외 회차를 보존하기 위해 반복 기준일과 주기 변경은 제한됩니다. 분리된 독립 일정은 별도로 관리합니다.'}
          </Text>
        ) : null}
        <View accessibilityRole="summary" style={[styles.scheduleOverview, { backgroundColor: colors.surface, borderColor: colors.surfaceBorder }]}>
          <Text style={[styles.overviewTitle, { color: colors.text }]} numberOfLines={2}>{title || '제목 없는 일정'}</Text>
          <Text style={[styles.overviewTime, { color: colors.textSecondary }]}>
            {date ? dayjs(date).format('YYYY년 M월 D일 (ddd)') : '날짜 미지정'}
            {' · '}{allDay ? '종일' : time}
          </Text>
          {end ? (
            <Text style={[styles.overviewTime, { color: colors.textSecondary }]}>종료 {overviewEnd}</Text>
          ) : null}
          <View style={styles.overviewStatusRow}>
            <Text style={[styles.overviewMeta, { color: colors.textSecondary }]}>
              {repeat === 'daily' ? '매일 반복' : repeat === 'weekly' ? '매주 반복' : repeat === 'monthly' ? '매월 반복' : repeat === 'yearly' ? '매년 반복' : '반복 없음'}
            </Text>
            <Text style={[styles.overviewMeta, { color: colors.textSecondary }]}>
              {completed ? '완료 · 알림 중지' : notification ? '알림 사용' : '알림 끔'}
            </Text>
            <Text style={[styles.overviewMeta, { color: colors.textSecondary }]}>{scheduleCategoryLabel(category)}</Text>
          </View>
        </View>
        {singleDraft(id, detail.data) && <>
          <AssistantButton label={transferLabel(id)} icon="cloud-upload-outline" secondary
            disabled={editing || detail.isFetching || update.isPending || remove.isPending || complete.isPending}
            onPress={() => setTransferId(id)} />
          {dirty && <Text style={[s.caption, { color: colors.textSecondary }]}>Google에 보내려면 먼저 변경 사항을 저장해 주세요.</Text>}
        </>}
        <AssistantCard title="일정 제목 수정" icon="create-outline">
          {field('제목', title, setTitle)}
          <Text style={[styles.groupCaption, { color: colors.textSecondary }]}>일정 카테고리</Text>
          <ScheduleCategoryOptions value={category} onChange={value => { if (value !== 'all') setCategory(value); }} />
        </AssistantCard>

        <AssistantCard title="날짜와 시간" icon="calendar-outline">
          <SchedulePickerField
            label="시작 날짜"
            accessibilityLabel="일정 날짜 선택"
            value={date ? dayjs(date).format('YYYY년 M월 D일') : '날짜 선택'}
            icon="calendar-outline"
            onPress={() => openDatePicker('start')}
          />
          <SettingRow title="하루 종일" description="시간 없이 하루 전체를 표시합니다." value={allDay} onValueChange={setAllDay} />
          {!allDay ? (
            <SchedulePickerField
              label="시작 시간"
              accessibilityLabel="시작 시간 선택"
              value={time}
              icon="time-outline"
              onPress={() => openTimePicker('start')}
            />
          ) : null}
          <Text style={[styles.groupCaption, { color: colors.textSecondary }]}>종료 (선택)</Text>
          <View style={styles.endRow}>
            <View style={styles.endField}>
              <SchedulePickerField
                label="종료 날짜"
                accessibilityLabel="종료 날짜 선택"
                value={end ? dayjs(end.split(' ')[0]).format('YYYY년 M월 D일') : '날짜 선택'}
                icon="calendar-outline"
                onPress={() => openDatePicker('end')}
              />
            </View>
            <View style={styles.endField}>
              <SchedulePickerField
                label="종료 시간"
                accessibilityLabel="종료 시간 선택"
                value={end ? end.split(' ')[1] : '시간 선택'}
                icon="time-outline"
                onPress={() => openTimePicker('end')}
              />
            </View>
          </View>
          {end ? (
            <AssistantButton label="종료 시간 제거" icon="close-circle-outline" secondary onPress={() => setEnd('')} />
          ) : null}
        </AssistantCard>

        <AssistantCard title="장소·회의 링크·메모" icon="location-outline" subtitle="선택 사항 · 일정과 함께 기기에 보관합니다.">
          <AssistantTextField label="장소" value={location} onChangeText={setLocation}
            placeholder="예: 3층 회의실" maxLength={160} />
          <AssistantTextField label="회의 링크 (HTTPS)" value={meetingUrl} onChangeText={setMeetingUrl}
            placeholder="https://…" keyboardType="url" autoCapitalize="none" maxLength={2048} />
          <AssistantTextField label="메모" value={notes} onChangeText={setNotes}
            placeholder="추가 내용을 입력하세요." multiline maxLength={2000} />
          {detail.data.meetingUrl && isSafeMeetingUrl(detail.data.meetingUrl) ? (
            <AssistantButton label="저장된 회의 링크 열기" icon="open-outline" secondary onPress={openSavedMeetingUrl} />
          ) : null}
        </AssistantCard>

        <AssistantCard title="반복과 알림" icon="repeat-outline" subtitle={detail.data.repeatType !== 'none' || repeat !== 'none' ? '반복 일정은 전체 회차에 적용됩니다.' : undefined}>
          <Text style={[styles.groupCaption, { color: colors.textSecondary }]}>반복 주기</Text>
          <View style={styles.repeatOptions}>
            {([['none', '반복 안 함'], ['daily', '매일 반복'], ['weekly', '매주 반복'], ['monthly', '매월 반복'], ['yearly', '매년 반복']] as const).map(([key, label]) => (
              <TouchableOpacity
                key={key}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ checked: repeat === key }}
                onPress={() => setRepeat(key)}
                style={[
                  styles.repeatChoice,
                  {
                    borderColor: repeat === key ? colors.primary : colors.inputBorder,
                    backgroundColor: repeat === key ? colors.primaryLight : colors.surface,
                  },
                ]}
              >
                <Text style={[styles.repeatLabel, { color: colors.text }]}>{label}</Text>
                <Ionicons
                  name={repeat === key ? 'radio-button-on' : 'radio-button-off'}
                  color={repeat === key ? colors.primary : colors.textTertiary}
                  size={20}
                />
              </TouchableOpacity>
            ))}
          </View>
          <SettingRow
            title="일정 알림"
            description="알림 권한·전체 설정에 따라 전송"
            value={notification}
            onValueChange={setNotification}
          />
          {notification ? (
            <>
              <Text style={[styles.groupCaption, { color: colors.textSecondary }]}>알림 시점 (1~4개 선택)</Text>
              <View style={styles.repeatOptions}>
                {REMINDER_OFFSETS.map(offset => {
                  const checked = reminderOffsets.includes(offset);
                  const disabled = !checked && reminderOffsets.length >= MAX_REMINDER_OFFSETS || checked && reminderOffsets.length === 1;
                  return (
                    <TouchableOpacity key={offset} accessibilityRole="checkbox"
                      accessibilityLabel={reminderOffsetLabel(offset)}
                      accessibilityState={{ checked, disabled }}
                      disabled={disabled}
                      onPress={() => setReminderOffsets(old => toggleReminderOffset(old, offset))}
                      style={[styles.repeatChoice, {
                        borderColor: checked ? colors.primary : colors.inputBorder,
                        backgroundColor: checked ? colors.primaryLight : colors.surface,
                      }]}
                    >
                      <Text style={[styles.repeatLabel, { color: colors.text }]}>{reminderOffsetLabel(offset)}</Text>
                      <Ionicons name={checked ? 'checkbox-outline' : 'square-outline'} size={20}
                        color={checked ? colors.primary : colors.textTertiary} />
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={[styles.groupCaption, { color: colors.textSecondary }]}>
                {completed ? '완료된 일정은 알림 설정을 보존하되 알림을 보내지 않습니다.' : '이미 지난 알림 시점은 새로 예약하지 않습니다.'}
              </Text>
            </>
          ) : null}
        </AssistantCard>
        <AssistantButton
          label="변경 사항 저장"
          icon="checkmark-outline"
          busy={update.isPending || checking}
          disabled={remove.isPending || complete.isPending}
          onPress={confirmSave}
        />

        <AssistantCard title="완료 상태" icon="checkmark-circle-outline"
          subtitle={completed ? '완료 · 알림과 다음 일정 표시가 중지되었습니다.' : '완료하면 일정은 보존하고 알림을 중지합니다.'}>
          {isSeries ? <Text style={[styles.groupCaption, { color: colors.textSecondary }]}>이 작업은 반복 일정 전체에 적용됩니다.</Text> : null}
          <AssistantButton label={completed ? '완료 취소' : isSeries ? '반복 일정 전체 완료' : '일정 완료'}
            icon={completed ? 'refresh-outline' : 'checkmark-circle-outline'} secondary
            busy={complete.isPending} disabled={checking || update.isPending || remove.isPending || detail.isFetching}
            onPress={() => setPendingDialog('completion')} />
        </AssistantCard>
        <AssistantCard title="재알림" icon="alarm-outline" subtitle="일정 데이터는 유지하고 알림만 다시 예약합니다.">
          <AssistantButton label="10분 뒤 다시 알림" icon="alarm-outline" secondary disabled={completed || complete.isPending} onPress={() =>
            PushOfficeNative.snoozeSchedule(id, 10).then(() => showToast('10분 뒤 재알림을 예약했습니다.')).catch(e => showError(e, '예약하지 못했습니다.'))
          } />
          <AssistantButton label="재알림 취소" icon="close-outline" secondary disabled={completed || complete.isPending} onPress={() =>
            PushOfficeNative.cancelSnooze(id).then(() => showToast('재알림을 취소했습니다.')).catch(e => showError(e, '취소하지 못했습니다.'))
          } />
        </AssistantCard>
        <View style={styles.dangerSection}>
          <AssistantCard title="일정 삭제" icon="trash-outline" subtitle="연결된 알림도 삭제되며 되돌릴 수 없습니다.">
            <AssistantButton
              label={detail.data.repeatType === 'none' ? '일정 삭제' : '전체 반복 일정 삭제'}
              icon="trash-outline"
              variant="destructive"
              busy={remove.isPending}
              disabled={checking || update.isPending || complete.isPending}
              onPress={() => setPendingDialog('delete')}
            />
          </AssistantCard>
        </View>
      </ScrollView>

      {transferId === id && <GoogleScheduleTransfer scheduleId={id} close={() => setTransferId(null)} />}
      <SchedulePickerDialog
        visible={dateOpen}
        title={pickerTarget === 'start' ? '시작 날짜 선택' : '종료 날짜 선택'}
        description="날짜를 선택하면 수정 화면으로 돌아갑니다."
        onDismiss={() => setDateOpen(false)}
      >
        <Calendar
          key={isDark ? 'dark' : 'light'}
          current={(pickerTarget === 'start' ? date : end.split(' ')[0] || date) || undefined}
          onDayPress={day => {
            if (pickerTarget === 'start') {
              setDate(day.dateString);
            } else {
              setEnd(day.dateString + ' ' + (end.trim().split(' ')[1] || time));
            }
            setDateOpen(false);
          }}
          markedDates={(pickerTarget === 'start' ? date : end.split(' ')[0])
            ? { [(pickerTarget === 'start' ? date : end.split(' ')[0])]: { selected: true, selectedColor: colors.primary } }
            : {}}
          theme={{
            calendarBackground: colors.surface,
            dayTextColor: colors.text,
            monthTextColor: colors.text,
            arrowColor: colors.primary,
            todayTextColor: colors.primary,
            textDisabledColor: colors.textTertiary,
            selectedDayTextColor: colors.onPrimary,
          }}
        />
        <AssistantButton label="닫기" secondary icon="close-outline" onPress={() => setDateOpen(false)} />
      </SchedulePickerDialog>

      <SchedulePickerDialog
        visible={timeOpen}
        title={pickerTarget === 'start' ? '시작 시간 선택' : '종료 시간 선택'}
        description="시간은 0–23시, 분은 0–59분으로 입력해 주세요."
        onDismiss={() => setTimeOpen(false)}
      >
        <View style={styles.timeRow}>
          <View style={styles.timeField}>
            <Text style={[styles.groupCaption, { color: colors.textSecondary }]}>시</Text>
            <TextInput
              accessibilityLabel="시"
              keyboardType="number-pad"
              maxLength={2}
              value={hour}
              onChangeText={setHour}
              style={[s.input, styles.timeInput, { color: colors.text, borderColor: colors.inputBorder, backgroundColor: colors.inputBackground }]}
            />
          </View>
          <Text style={[styles.timeSeparator, { color: colors.textSecondary }]}>:</Text>
          <View style={styles.timeField}>
            <Text style={[styles.groupCaption, { color: colors.textSecondary }]}>분</Text>
            <TextInput
              accessibilityLabel="분"
              keyboardType="number-pad"
              maxLength={2}
              value={minute}
              onChangeText={setMinute}
              style={[s.input, styles.timeInput, { color: colors.text, borderColor: colors.inputBorder, backgroundColor: colors.inputBackground }]}
            />
          </View>
        </View>
        <AssistantButton label="시간 적용" icon="checkmark-outline" onPress={() => {
          const h = Number(hour), m = Number(minute);
          if (!/^\d{1,2}$/.test(hour) || !/^\d{1,2}$/.test(minute) || h > 23 || m > 59) {
            setPendingDialog('invalid-time');
            return;
          }
          const formatted = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
          if (pickerTarget === 'start') {
            setTime(formatted);
          } else {
            setEnd((end.split(' ')[0] || date) + ' ' + formatted);
          }
          setTimeOpen(false);
        }} />
        <AssistantButton label="취소" icon="close-outline" secondary onPress={() => setTimeOpen(false)} />
      </SchedulePickerDialog>

      <AppDialog
        visible={pendingDialog === 'completion'}
        title={completed ? '완료 취소' : isSeries ? '반복 일정 전체 완료' : '일정 완료'}
        message={(completed ? '완료를 되돌리고 미래 알림 시점을 다시 예약합니다.' : isSeries ? '반복 일정 전체를 완료 처리하고 이후 회차의 알림을 중지합니다.' : '이 일정의 알림과 재알림을 중지합니다.') + '\n저장된 일정에만 적용하며, 편집 중인 내용은 먼저 저장해 주세요.'}
        confirmLabel={completed ? '되돌리기' : '완료 처리'}
        onDismiss={() => setPendingDialog(null)}
        onConfirm={() => { setPendingDialog(null); void changeCompletion(); }}
      />
      <AppDialog
        visible={pendingDialog === 'repeat'}
        title="반복 일정 전체 수정"
        message={detail.data.excludedStarts?.length ? '변경 사항은 남아 있는 반복 회차에 적용합니다. 개별 변경 이력을 보존하기 위해 기준일·주기는 변경할 수 없습니다. 분리된 독립 일정은 바뀌지 않습니다.' : '변경 사항이 이 일정의 모든 반복에 적용됩니다. 날짜를 바꾸면 반복 기준일도 변경됩니다.'}
        confirmLabel="전체 수정"
        onDismiss={() => setPendingDialog(null)}
        onConfirm={() => { setPendingDialog(null); void save(); }}
      />
      <AppDialog
        visible={pendingDialog === 'delete'}
        title={detail.data.repeatType === 'none' ? '일정 삭제' : '전체 반복 일정 삭제'}
        message={detail.data.repeatType === 'none' ? '일정과 알림을 삭제합니다. 이 작업은 되돌릴 수 없습니다.' : '전체 반복 일정과 모든 알림을 삭제합니다. 개별 수정·완료로 분리한 독립 일정은 남습니다. 이 작업은 되돌릴 수 없습니다.'}
        confirmLabel="삭제"
        destructive
        onDismiss={() => setPendingDialog(null)}
        onConfirm={() => {
          setPendingDialog(null);
          void remove.mutateAsync(id).then(result => {
            router.back();
            if (!result.alarmsReady || !result.widgetsReady) showNotice('일정 삭제 완료', '일정은 삭제했습니다. 설정에서 알림 예약 및 위젯을 다시 확인해 주세요.');
          }).catch(e => showError(e, '삭제하지 못했습니다.'));
        }}
      />
      <AppDialog
        visible={pendingDialog === 'invalid-time'}
        title="시간 확인"
        message="시는 0–23, 분은 0–59 범위로 입력해 주세요."
        showCancel={false}
        onDismiss={() => setPendingDialog(null)}
        onConfirm={() => setPendingDialog(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  scheduleOverview: { padding: uiSpacing.xs, gap: uiSpacing.xxs, borderRadius: uiRadii.card, borderWidth: uiSizes.borderWidth },
  overviewTitle: { ...uiTypography.sectionTitle, fontSize: 18, lineHeight: 25 },
  overviewTime: { ...uiTypography.body, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
  overviewStatusRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: uiSpacing.sm },
  overviewMeta: { ...uiTypography.caption },
  missingScreen: { flex: 1 },
  missingContent: {
    paddingVertical: uiSpacing.xxl,
    gap: uiSpacing.sm,
    alignItems: 'center',
  },
  groupCaption: uiTypography.caption,
  endRow: { flexDirection: 'row', flexWrap: 'wrap', gap: uiSpacing.xs },
  endField: { flexGrow: 1, flexBasis: 138, minWidth: 0 },
  repeatOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: uiSpacing.xs },
  repeatChoice: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexGrow: 1,
    flexBasis: 94,
    minWidth: 94,
    gap: uiSpacing.xxs,
    minHeight: uiSizes.controlMinHeight,
    paddingHorizontal: uiSpacing.xs,
    paddingVertical: uiSpacing.xs,
    borderWidth: uiSizes.borderWidth,
    borderRadius: uiRadii.field,
  },
  repeatLabel: { ...uiTypography.body, fontSize: 14, lineHeight: 21, flex: 1, minWidth: 0 },
  dangerSection: { marginTop: uiSpacing.sm },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: uiSpacing.sm },
  timeField: { flex: 1, minWidth: 0, gap: uiSpacing.xxs },
  timeSeparator: { ...uiTypography.sectionTitle, paddingTop: uiSpacing.md },
  timeInput: { minWidth: 0, textAlign: 'center' },
});
