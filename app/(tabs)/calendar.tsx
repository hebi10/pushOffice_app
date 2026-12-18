import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Calendar, LocaleConfig } from 'react-native-calendars';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { GoogleEventRow, isGoogleEvent, useGoogleCalendar } from '@/src/features/google';
import { Inbox } from '@/src/features/inbox/native';
import { AssistantButton, assistantStyles as s } from '@/src/components/AssistantUI';
import { EmptyState } from '@/src/components/EmptyState';
import { ScheduleItem } from '@/src/components/ScheduleItem';
import { useTheme } from '@/src/contexts/ThemeContext';
import { useAdaptiveLayout } from '@/src/lib/useAdaptiveLayout';
import type { ScheduleDoc } from '@/src/types';
import { useMonthSchedules, useWeekSchedules } from '@/src/features/schedules';
import { shiftCivilDate, weekDateKeys, weekDayRows } from '@/src/features/schedules/calendarWeek';
import { retainSelectedDayInMonth } from '@/src/features/schedules/calendarSelection';
import { useClock } from '@/src/features/notifications/useNativeAssistant';
import { uiRadii, uiSizes, uiSpacing, uiTypography } from '@/src/lib/designTokens';
import { dayjs } from '@/src/lib/time';
import { PushOfficeNative } from '@/modules/push-office-native';
import { showError } from '@/src/components/ui/toast';

LocaleConfig.locales.ko = {
  monthNames: Array.from({ length: 12 }, (_, i) => String(i + 1) + '월'),
  monthNamesShort: Array.from({ length: 12 }, (_, i) => String(i + 1) + '월'),
  dayNames: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'],
  dayNamesShort: ['일', '월', '화', '수', '목', '금', '토'],
  today: '오늘',
};
LocaleConfig.defaultLocale = 'ko';

type DayMark = {
  accessibilityLabel?: string;
  selected?: boolean;
  selectedColor?: string;
  selectedTextColor?: string;
  dots?: { key: string; color: string; selectedDotColor: string }[];
};

export default function CalendarScreen() {
  const { colors, isDark } = useTheme();
  const layout = useAdaptiveLayout();
  const navigation = useNavigation();
  const { fontScale, height, width } = useWindowDimensions();
  const now = useClock();
  const [selected, setSelected] = useState(() => dayjs(now).format('YYYY-MM-DD'));
  const [month, setMonth] = useState(() => ({ year: dayjs(now).year(), month: dayjs(now).month() + 1 }));
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [weekRowWidth, setWeekRowWidth] = useState(4 * uiSizes.touchMinHeight + 3 * uiSpacing.xxs);
  const calendarScrollRef = useRef<ScrollView>(null);
  const agendaTop = useRef(0);
  const panelsTop = useRef(0);
  const scrollToSelectedAgenda = () => {
    calendarScrollRef.current?.scrollTo({
      y: Math.max(0, panelsTop.current + agendaTop.current - uiSpacing.sm),
      animated: false,
    });
  };
  const monthSchedules = useMonthSchedules(month.year, month.month, mode === 'month');
  const weekSchedules = useWeekSchedules(selected, mode === 'week');
  const schedules = mode === 'month' ? monthSchedules : weekSchedules;
  const google = useGoogleCalendar(selected);
  const googleColor = isDark ? '#94BBFF' : '#235ABA';

  // Use the tab navigator's inset-aware header, as on Home and Apps.
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerActions}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={google.connected ? 'Google 연동됨, 연결 관리' : 'Google 연결'}
            onPress={() => router.navigate('/(tabs)/my')}
            style={styles.navButton}>
            <Ionicons name="logo-google" size={20} color={google.connected ? googleColor : colors.textSecondary} />
            {google.connected && <Ionicons name="checkmark-circle" size={13} color={googleColor} />}
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="전체 일정 검색" style={styles.navButton}
            onPress={() => router.push('/schedule-search')}>
            <Ionicons name="search-outline" size={23} color={colors.text} />
          </TouchableOpacity>
        </View>
      ),
    });
  }, [navigation, colors, google.connected, googleColor]);

  const {date} = useLocalSearchParams<{ date?: string }>();
  const [sources, setSources] = useState<Record<string,string>>({});
  useFocusEffect(useCallback(() => {
    let active = true;
    const refresh = () => { void Inbox.snapshot().then(data => {
      if (active) setSources(data.sources);
    }).catch(() => { if (active) setSources({}); }); };
    refresh();
    const unsubscribe = Inbox.subscribe(refresh);
    return () => { active = false; unsubscribe(); };
  }, []));
  const weekDays = useMemo(() => weekDateKeys(selected), [selected]);
  const weekRows = weekDayRows(weekDays, weekRowWidth, uiSizes.touchMinHeight, uiSpacing.xxs);
  const selectDay = (date: string) => {
    setSelected(date);
    setMonth({ year: Number(date.slice(0,4)), month: Number(date.slice(5,7)) });
  };
  useEffect(() => {
    if (date && /^\d{4}-\d\d-\d\d$/.test(date) && dayjs(date).format('YYYY-MM-DD') === date) {
      selectDay(date);
      calendarScrollRef.current?.scrollTo({y: 0, animated: false});
      router.setParams({ date: undefined });
    }
  }, [date]);
  const goToday = () => {
    selectDay(dayjs(now).format('YYYY-MM-DD'));
    calendarScrollRef.current?.scrollTo({y: 0, animated: false});
  };
  const monthStart = dayjs(new Date(month.year, month.month - 1, 1)).format('YYYY-MM-DD');
  const moveMonth = (step: number) => {
    const next = dayjs(monthStart).add(step, 'month');
    selectDay(retainSelectedDayInMonth(selected, next.year(), next.month() + 1));
  };
  const period = mode === 'month'
    ? dayjs(monthStart).format('YYYY년 M월')
    : dayjs(weekDays[0]).format('M.D') + ' – ' + dayjs(weekDays[6]).format('M.D');

  // The library's day and weekday Text elements disable system font scaling.
  const gridScale = Math.min(1.3, Math.max(1, fontScale));
  const cellWidth = Math.floor((width - 2 * uiSizes.screenGutter - 12) / 7);
  const daySize = Math.max(28, Math.min(cellWidth, Math.max(height < 720 ? 32 : 36, Math.round(30 * gridScale))));
  const calendarTheme = useMemo(() => ({
    calendarBackground: colors.surface,
    dayTextColor: colors.text,
    monthTextColor: colors.text,
    todayTextColor: colors.primary,
    arrowColor: colors.primary,
    textDisabledColor: colors.textTertiary,
    textSectionTitleColor: colors.textSecondary,
    selectedDayTextColor: colors.onPrimary,
    textDayFontSize: Math.round(15 * gridScale),
    textMonthFontSize: 16,
    textMonthFontWeight: '700' as const,
    textDayHeaderFontSize: Math.round(12 * gridScale),
    'stylesheet.day.basic': {
      base: { width: daySize, height: daySize, alignItems: 'center' as const },
      selected: { borderRadius: daySize / 2 },
      today: { borderRadius: daySize / 2, backgroundColor: colors.inputBackground },
    },
    'stylesheet.calendar.main': {
      week: { marginTop: 1, marginBottom: 1, flexDirection: 'row' as const, justifyContent: 'space-around' as const },
    },
    'stylesheet.calendar.header': {
      // Keep the built-in weekday labels and swipe navigation, hide only the duplicate month row.
      header: { display: 'none' },
      week: { marginTop: 2, marginBottom: 0, flexDirection: 'row' as const, justifyContent: 'space-around' as const },
      dayTextAtIndex0: { color: colors.danger },
      dayTextAtIndex6: { color: colors.brandAccent },
    },
  }), [colors, daySize, gridScale]);

  const dates = useMemo(() => {
    const visible = mode === 'week' ? weekDays : Array.from({length: dayjs(monthStart).daysInMonth()},
      (_,i) => shiftCivilDate(monthStart,i));
    const result = new Map<string, ScheduleDoc[]>();
    for (const date of visible) result.set(date,[]);
    for (const item of [...(schedules.data ?? []), ...google.events]) {
      const start = dayjs(item.startAt.toDate()).format('YYYY-MM-DD');
      const last = item.endAt && item.endAt.toMillis() > item.startAt.toMillis()
        ? dayjs(item.endAt.toMillis()-1).format('YYYY-MM-DD') : start;
      if (last === start) result.get(start)?.push(item);
      else for (const date of visible) if (date >= start && date <= last) result.get(date)?.push(item);
    }
    return result;
  },[mode, weekDays, monthStart, schedules.data, google.events]);

  const marks = useMemo(() => {
    const result: Record<string, DayMark> = {};
    for (const [date, rows] of dates) {
      const kinds = new Set(rows.map(row =>
        isGoogleEvent(row) || google.linkedIds.has(row.id ?? '') ? 'google' : 'local'));
      const status = schedules.isError ? '조회 오류' : schedules.isLoading ? '확인 중' : rows.length + '건';
      result[date] = {
        accessibilityLabel: (date === selected ? '선택됨, ' : '') + '일정 ' + status,
        dots: Array.from(kinds, key => ({
          key,
          color: key === 'google' ? googleColor : colors.primary,
          selectedDotColor: key === 'google' ? '#649BFF' : colors.onPrimary,
        })),
      };
    }
    result[selected] = {
      ...result[selected],
      selected: true,
      selectedColor: colors.primary,
      selectedTextColor: colors.onPrimary,
    };
    return result;
  }, [dates, selected, colors.primary, google.linkedIds, colors.onPrimary, googleColor, schedules.isError, schedules.isLoading]);

  const items = (dates.get(selected) ?? []).slice().sort((a, b) => a.startAt.toMillis() - b.startAt.toMillis());
  const selectedLabel = dayjs(selected).format('M월 D일 dddd');
  const summary = schedules.isError
    ? '조회 오류'
    : schedules.isLoading ? '확인 중' : String(items.length) + '건';

  return (
    <ScrollView
      ref={calendarScrollRef}
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[s.content,{maxWidth:layout.contentMaxWidth}]}
      refreshControl={<RefreshControl refreshing={schedules.isRefetching} onRefresh={() => { void schedules.refetch(); google.refresh(); }} />}
    >
      {google.message ? <Text style={{color:colors.textSecondary}}>{google.message}</Text> : null}
      <View style={[styles.calendarPanels, layout.twoPane && styles.calendarPanelsWide]}
        onLayout={event => { panelsTop.current = event.nativeEvent.layout.y; }}>
      <View style={[styles.calendarSurface, layout.twoPane && styles.calendarPane, { backgroundColor: colors.surface, borderColor: colors.surfaceBorder }]}>
        <View style={styles.toolbar}>
          <View style={styles.periodRow}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={mode === 'month' ? '이전 달' : '이전 주'}
              onPress={() => mode === 'month' ? moveMonth(-1) : selectDay(shiftCivilDate(selected,-7))} style={styles.navButton}>
              <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
            <Text accessibilityRole="header" style={[styles.periodLabel, {color: colors.text}]}>{period}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={mode === 'month' ? '다음 달' : '다음 주'}
              onPress={() => mode === 'month' ? moveMonth(1) : selectDay(shiftCivilDate(selected,7))} style={styles.navButton}>
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <View style={styles.viewControls}>
            <View accessibilityRole="radiogroup" style={[styles.modeRow, {backgroundColor: colors.inputBackground}]}>
              {(['month', 'week'] as const).map(value => (
                <TouchableOpacity key={value} accessibilityRole="radio" accessibilityState={{checked: mode === value}}
                  accessibilityLabel={value === 'month' ? '월간 일정' : '주간 일정'}
                  onPress={() => setMode(value)} style={styles.navButton}>
                  <Text style={[styles.controlText, mode === value
                    ? {backgroundColor: colors.surface, color: colors.text, fontWeight: '700'}
                    : {color: colors.textSecondary}]}>{value === 'month' ? '월간' : '주간'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="오늘" onPress={goToday} style={styles.navButton}>
              <Text style={[styles.controlText, {color: colors.text, borderColor: colors.surfaceBorder, borderWidth: uiSizes.borderWidth}]}>오늘</Text>
            </TouchableOpacity>
          </View>
        </View>
        {mode === 'month' ? <Calendar
          key={[isDark, monthStart, daySize, gridScale].join('-')}
          current={monthStart}
          enableSwipeMonths
          markingType="multi-dot"
          onMonthChange={date => {
            setMonth({ year: date.year, month: date.month });
            setSelected(previous => retainSelectedDayInMonth(previous, date.year, date.month));
          }}
          onDayPress={date => setSelected(date.dateString)}
          markedDates={marks}
          monthFormat="yyyy년 M월"
          theme={calendarTheme}
        /> : (
          <View style={styles.weekPanel}>
            <View style={styles.weekDays} onLayout={event => setWeekRowWidth(event.nativeEvent.layout.width)}>
              {weekRows.map(row => (
                <View key={row[0]} style={styles.weekDayRow}>
                  {row.map(date => {
                    const count = dates.get(date)?.length ?? 0;
                    return <TouchableOpacity key={date} accessibilityRole="button" accessibilityState={{ selected: date===selected }}
                      accessibilityLabel={dayjs(date).format('M월 D일 dddd')+', 일정 '+count+'건'}
                      onPress={() => selectDay(date)}
                      style={[styles.weekDay,{backgroundColor:date===selected?colors.primary:colors.surface}]}>
                      <Text style={[s.caption,{color:date===selected?colors.onPrimary:colors.textSecondary}]}>{dayjs(date).format('dd')}</Text>
                      <Text style={[s.body,{color:date===selected?colors.onPrimary:colors.text,fontWeight:'700'}]}>{dayjs(date).date()}</Text>
                      <Text style={[s.caption,{color:date===selected?colors.onPrimary:colors.textSecondary}]}>{schedules.isLoading || schedules.isError ? '–' : count+'건'}</Text>
                    </TouchableOpacity>;
                  })}
                </View>
              ))}
            </View>
          </View>
        )}
        {mode === 'month' && !schedules.isError && (
          <View accessible accessibilityLabel="날짜 아래 점은 일정 출처를 표시합니다. 기기 일정과 파란색 Google 일정입니다. 날짜를 선택해 일정을 확인하세요."
            style={styles.legend}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, {backgroundColor: colors.primary}]} />
              <Text style={[s.caption, {color: colors.textSecondary}]}>기기 일정</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, {backgroundColor: googleColor}]} />
              <Text style={[s.caption, {color: colors.textSecondary}]}>Google 일정</Text>
            </View>
          </View>
        )}
      </View>
      <View
        style={[styles.agendaSection, layout.twoPane && styles.calendarPane]}
        onLayout={event => { agendaTop.current = event.nativeEvent.layout.y; }}
      >
        <View style={styles.selectionPanel}>
          <View style={styles.selectionSummary} accessible accessibilityRole="summary"
            accessibilityLabel={selectedLabel + ', 일정 ' + summary}>
            <Text style={[styles.selectionTitle, {color: colors.text}]}>{selectedLabel}</Text>
            <Text style={[styles.countText, {color: colors.textSecondary}]}>일정 {summary}</Text>
          </View>
          <TouchableOpacity accessibilityRole="button"
            accessibilityLabel={`선택 날짜 일정 목록으로 이동: ${selectedLabel}`}
            accessibilityHint="현재 선택한 날짜의 일정 목록이 보이도록 스크롤합니다."
            onPress={scrollToSelectedAgenda} style={styles.navButton}>
            <Ionicons name="chevron-down" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="일정 추가"
            accessibilityHint={selectedLabel + '에 일정을 추가합니다.'}
            style={[styles.addButton, {backgroundColor: colors.primary}]}
            onPress={() => PushOfficeNative.openQuickEntryForDate(selected).catch(e => showError(e, '입력 창을 열 수 없습니다.'))}>
            <Ionicons name="add" size={19} color={colors.onPrimary} />
            <Text style={[styles.addText, {color: colors.onPrimary}]}>일정 추가</Text>
          </TouchableOpacity>
        </View>
        {schedules.isLoading ? (
          <Text style={[s.body, { color: colors.textSecondary }]}>일정 목록을 불러오는 중입니다.</Text>
        ) : schedules.isError ? (
          <View style={{gap:uiSpacing.xs}}>
            <Text style={[s.body, { color: colors.danger }]}>일정을 불러오지 못했습니다.</Text>
            <AssistantButton label="일정 다시 조회" icon="refresh-outline" secondary onPress={() => { void schedules.refetch(); }} />
          </View>
        ) : items.length ? (
          items.map(item => isGoogleEvent(item) ? (
            <GoogleEventRow key={'google-' + item.id + '-' + item.startAt.toMillis()} schedule={item}
              continuing={dayjs(item.startAt.toDate()).format('YYYY-MM-DD') < selected} />
          ) : (
            <ScheduleItem
              key={item.id + '-' + item.startAt.toMillis()}
              schedule={item}
              continuing={dayjs(item.startAt.toDate()).format('YYYY-MM-DD') < selected}
              variant="calendar"
              calendarSource={(google.linkedIds.has(item.id ?? '') ? 'Google에 저장' : '기기 저장')
                + (sources[item.id ?? ''] ? ' · ' + sources[item.id ?? ''] + '에서 정리' : '')}
            />
          ))
        ) : (
          <EmptyState message="선택한 날짜에 일정이 없습니다." />
        )}
      </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  calendarPanels: { gap:uiSpacing.xs },
  calendarPanelsWide: { flexDirection:'row', alignItems:'flex-start' },
  calendarPane: { flex:1,minWidth:0 },
  headerActions: { flexDirection: 'row', alignItems: 'center', marginRight: uiSpacing.xxs },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', paddingVertical: uiSpacing.xxs },
  periodRow: { flexDirection: 'row', flexGrow: 1, alignItems: 'center', justifyContent: 'space-between' },
  periodLabel: { ...uiTypography.body, fontSize: 14, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  navButton: {
    minWidth: uiSizes.touchMinHeight,
    minHeight: uiSizes.touchMinHeight,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  },
  viewControls: { flexDirection: 'row', flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: uiSpacing.xxs },
  modeRow: { flexDirection: 'row', borderRadius: uiRadii.button },
  controlText: { ...uiTypography.button, fontSize: 14, fontWeight: '500', paddingVertical: uiSpacing.xs,
    paddingHorizontal: uiSpacing.xs, minWidth: 42, borderRadius: uiRadii.field, textAlign: 'center' },
  weekPanel: { padding: uiSpacing.xs },
  weekDays: { gap:uiSpacing.xxs },
  weekDayRow: { flexDirection:'row', gap:uiSpacing.xxs },
  weekDay: { flex:1, minWidth:uiSizes.touchMinHeight,minHeight:76,alignItems:'center',justifyContent:'center',paddingVertical:uiSpacing.xs,gap:uiSpacing.xxs,borderRadius:uiRadii.field },
  calendarSurface: {
    borderWidth: uiSizes.borderWidth,
    borderRadius: uiRadii.card,
  },
  legend: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap',
    columnGap: uiSpacing.md, paddingTop: uiSpacing.xxs, paddingBottom: uiSpacing.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: uiSpacing.xxs },
  legendDot: { width: 6, height: 6, borderRadius: 3 },
  selectionPanel: { flexDirection: 'row', alignItems: 'center' },
  selectionSummary: {
    flex: 1, minWidth: 0, minHeight: uiSizes.touchMinHeight,
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'center', columnGap: uiSpacing.xs,
  },
  selectionTitle: { ...uiTypography.body, fontWeight: '700', flexShrink: 1 },
  countText: { ...uiTypography.caption, fontSize: 13, fontVariant: ['tabular-nums'] },
  addButton: {
    minHeight: uiSizes.touchMinHeight, paddingHorizontal: uiSpacing.sm, paddingVertical: uiSpacing.xxs,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: uiSpacing.xxs, borderRadius: uiRadii.button,
  },
  addText: { ...uiTypography.button, fontSize: 14 },
  agendaSection: { gap: uiSpacing.xs },
});
