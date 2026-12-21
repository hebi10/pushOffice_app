import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Keyboard, Pressable, Text, View } from 'react-native';
import { Calendar, LocaleConfig, type CalendarProps } from 'react-native-calendars';
import { AssistantButton } from '@/src/components/AssistantUI';
import { SchedulePickerDialog } from '@/src/components/schedule/SchedulePickerDialog';
import { useTheme } from '@/src/contexts/ThemeContext';
import { uiRadii, uiSpacing, uiTypography } from '@/src/lib/designTokens';
import { dayjs } from '@/src/lib/time';
import { useAdaptiveLayout } from '@/src/lib/useAdaptiveLayout';
import { archiveRequests } from './ConversationNavigation';
import { styles } from './InboxUI';
import { chooseRoomDay, dateDraft, selectedRoomDates, type RoomDates } from './roomDates';

// The user may open a room before the calendar tab has been loaded.
LocaleConfig.locales.ko ??= {
  monthNames: Array.from({length:12}, (_, i) => (i + 1) + '월'),
  monthNamesShort: Array.from({length:12}, (_, i) => (i + 1) + '월'),
  dayNames: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'],
  dayNamesShort: ['일', '월', '화', '수', '목', '금', '토'],
  today: '오늘',
};
LocaleConfig.defaultLocale = 'ko';

function dateLabel({fromDay, throughDay}: RoomDates) {
  const first = dayjs(fromDay).format('YYYY년 M월 D일');
  if (fromDay === throughDay) return first;
  const endFormat = fromDay.slice(0, 4) === throughDay.slice(0, 4) ? 'M월 D일' : 'YYYY년 M월 D일';
  return first + ' ~ ' + dayjs(throughDay).format(endFormat);
}

function DatePicker({value, close, apply}: {
  value?: RoomDates; close: () => void; apply: (value: RoomDates) => void;
}) {
  const {colors, isDark} = useTheme();
  const {stackDialogActions} = useAdaptiveLayout();
  const [draft, setDraft] = useState(() => dateDraft(value));
  const [month, setMonth] = useState(() => value?.fromDay ?? dayjs().format('YYYY-MM-DD'));
  useEffect(() => archiveRequests.hold(), []);
  const selection = selectedRoomDates(draft);
  const {fromDay, mode} = draft;
  const end = draft.throughDay ?? fromDay;
  const marks: NonNullable<CalendarProps['markedDates']> = {};
  // Only paint the displayed month, even for multi-year searches.
  if (fromDay && end) {
    const days = dayjs(month).daysInMonth();
    for (let i = 1; i <= days; i++) {
      const key = month.slice(0, 8) + String(i).padStart(2, '0');
      if (key < fromDay || key > end) continue;
      marks[key] = {
        startingDay: key === fromDay, endingDay: key === end,
        color: colors.primary, textColor: colors.onPrimary,
        accessibilityLabel: mode === 'day' ? '선택한 날짜' : key === fromDay ? '시작일' : key === end ? '종료일' : '선택한 기간',
      };
    }
  }
  const prompt = selection ? dateLabel(selection) : mode === 'day' ? '알림을 받은 날짜를 선택하세요.'
    : fromDay ? dayjs(fromDay).format('YYYY년 M월 D일') + '부터 종료일을 선택하세요.' : '시작일을 선택하세요.';
  return (
    <SchedulePickerDialog visible title="알림 수신일" onDismiss={close}>
      <View style={[styles.row, {backgroundColor:colors.inputBackground, borderRadius:uiRadii.card, padding:uiSpacing.xxs}]}>
        {(['day', 'period'] as const).map(option => (
          <Pressable key={option} accessibilityRole="tab" accessibilityState={{selected:mode === option}}
            onPress={() => { if (mode !== option) setDraft({mode:option}); }}
            style={[styles.flex, styles.touch, {backgroundColor:mode === option ? colors.surface : 'transparent', borderRadius:uiRadii.button}]}>
            <Text style={[uiTypography.button, {color:mode === option ? colors.text : colors.textSecondary}]}>
              {option === 'day' ? '하루' : '기간'}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text accessibilityLiveRegion="polite" style={[uiTypography.body, {color:colors.text}]}>{prompt}</Text>
      <Calendar key={isDark ? 'dark' : 'light'} current={month} monthFormat="yyyy년 M월" hideExtraDays
        onMonthChange={day => setMonth(day.dateString)}
        onDayPress={day => setDraft(current => chooseRoomDay(current, day.dateString))}
        markingType="period" markedDates={marks}
        theme={{
          calendarBackground:colors.surface, dayTextColor:colors.text, monthTextColor:colors.text,
          arrowColor:colors.primary, todayTextColor:colors.primary, textSectionTitleColor:colors.textSecondary,
          textDayHeaderFontFamily:uiTypography.caption.fontFamily, textDayFontFamily:uiTypography.body.fontFamily,
          textMonthFontFamily:uiTypography.sectionTitle.fontFamily,
        }}
      />
      <View style={stackDialogActions ? styles.stack : styles.row}>
        <View style={!stackDialogActions && styles.flex}>
          <AssistantButton label="취소" icon="close-outline" secondary onPress={close} />
        </View>
        <View style={!stackDialogActions && styles.flex}>
          <AssistantButton label="적용" icon="checkmark" disabled={!selection}
            onPress={() => { if (selection) apply(selection); }} />
        </View>
      </View>
    </SchedulePickerDialog>
  );
}

export function RoomDateFilter({value, onChange}: {
  value?: RoomDates; onChange: (next: RoomDates | undefined) => void;
}) {
  const {colors} = useTheme();
  const [open, setOpen] = useState(false);
  const trigger = useRef<View>(null);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => {
      if (trigger.current) AccessibilityInfo.sendAccessibilityEvent(trigger.current, 'focus');
    });
  };
  return (
    <View style={styles.row}>
      <Pressable ref={trigger} accessibilityRole="button"
        accessibilityLabel={value ? '수신일 변경, ' + dateLabel(value) : '날짜 선택'}
        onPress={() => { Keyboard.dismiss(); setOpen(true); }}
        style={[styles.row, styles.touch, {flexShrink:1}]}>
        <Ionicons name="calendar-outline" size={19} color={colors.primary} />
        <Text style={[uiTypography.button, {color:colors.primary, flexShrink:1}]}>
          {value ? dateLabel(value) : '날짜 선택'}
        </Text>
      </Pressable>
      {value && <Pressable accessibilityRole="button" style={styles.touch} onPress={() => onChange(undefined)}>
        <Text style={[uiTypography.body, {color:colors.textSecondary}]}>날짜 해제</Text>
      </Pressable>}
      {open && <DatePicker value={value} close={close} apply={next => { close(); onChange(next); }} />}
    </View>
  );
}
