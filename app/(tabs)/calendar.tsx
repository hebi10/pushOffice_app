import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Calendar, LocaleConfig } from 'react-native-calendars';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { GoogleEventRow, isGoogleEvent, useGoogleCalendar } from '@/src/features/google';
import { Inbox } from '@/src/features/inbox/native';
import { AssistantButton, AssistantCard, assistantStyles as s } from '@/src/components/AssistantUI';
import { EmptyState } from '@/src/components/EmptyState';
import { ScreenIntro } from '@/src/components/ui/ScreenIntro';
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
  selected?: boolean;
  selectedColor?: string;
  selectedTextColor?: string;
  dots?: { key: string; color: string; selectedDotColor: string }[];
};

export default function CalendarScreen() {
  const { colors, isDark } = useTheme();
  const layout = useAdaptiveLayout();
  const now = useClock();
  const [selected, setSelected] = useState(() => dayjs(now).format('YYYY-MM-DD'));
  const [month, setMonth] = useState(() => ({ year: dayjs(now).year(), month: dayjs(now).month() + 1 }));
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [calendarRevision, setCalendarRevision] = useState(0);
  const [weekRowWidth, setWeekRowWidth] = useState(4 * uiSizes.touchMinHeight + 3 * uiSpacing.xxs);
  const calendarScrollRef = useRef<ScrollView>(null);
  const agendaTop = useRef(0);
  const panelsTop = useRef(0);
  const scrollToSelectedAgenda = () => {
    calendarScrollRef.current?.scrollTo({
      y: Math.max(0, panelsTop.current + agendaTop.current - uiSizes.touchMinHeight * 2 - uiSpacing.sm),
      animated: false,
    });
  };
  const monthSchedules = useMonthSchedules(month.year, month.month, mode === 'month');
  const weekSchedules = useWeekSchedules(selected, mode === 'week');
  const schedules = mode === 'month' ? monthSchedules : weekSchedules;
  const google = useGoogleCalendar(selected);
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
      setCalendarRevision(value => value + 1);
      router.setParams({ date: undefined });
    }
  }, [date]);
  const goToday = () => {
    selectDay(dayjs(now).format('YYYY-MM-DD'));
    setCalendarRevision(value => value + 1);
  };
  const monthStart = dayjs(new Date(month.year, month.month - 1, 1)).format('YYYY-MM-DD');
  const calendarTheme = useMemo(() => ({
    calendarBackground: colors.surface,
    dayTextColor: colors.text,
    monthTextColor: colors.text,
    todayTextColor: colors.primary,
    arrowColor: colors.primary,
    textDisabledColor: colors.textTertiary,
    textSectionTitleColor: colors.textSecondary,
    selectedDayTextColor: colors.onPrimary,
    textDayFontSize: 15,
    textMonthFontSize: 16,
    textMonthFontWeight: '700' as const,
    textDayHeaderFontSize: 12,
    'stylesheet.calendar.main': {
      week: { marginTop: 1, marginBottom: 1, flexDirection: 'row' as const, justifyContent: 'space-around' as const },
    },
    'stylesheet.calendar.header': {
      week: { marginTop: 2, marginBottom: 0, flexDirection: 'row' as const, justifyContent: 'space-around' as const },
      dayTextAtIndex0: { color: colors.danger },
      dayTextAtIndex6: { color: colors.primary },
    },
  }), [colors]);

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
      result[date] = {
        dots: Array.from(kinds, key => ({
          key,
          color: key === 'google' ? (isDark ? '#94BBFF' : '#235ABA') : colors.primary,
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
  }, [dates, selected, colors.primary, google.linkedIds, colors.onPrimary, isDark]);

  const items = (dates.get(selected) ?? []).slice().sort((a, b) => a.startAt.toMillis() - b.startAt.toMillis());
  const first = items[0];
  const firstTime = first && (dayjs(first.startAt.toDate()).format('YYYY-MM-DD') === selected
    ? first.isAllDay ? '종일' : dayjs(first.startAt.toDate()).format('HH:mm') : '진행 중');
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
      <View style={styles.calendarActions}>
        <View style={styles.searchAction}><ScreenIntro title="달력" compact /></View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={google.connected ? 'Google 연동됨, 연결 관리' : 'Google 연결'}
          onPress={() => router.navigate('/(tabs)/my')} style={styles.googleAction}>
          <View style={[styles.connectionBadge, {backgroundColor:google.connected ? (isDark ? '#1F3047' : '#EDF4FF') : colors.inputBackground}]}>
            <Ionicons name={google.connected ? 'checkmark-circle' : 'link-outline'} size={16}
              color={google.connected ? (isDark ? '#94BBFF' : '#235ABA') : colors.textSecondary} />
            <Text style={[s.subtitle,{flexShrink:1,fontWeight:'600',color:google.connected ? (isDark ? '#94BBFF' : '#235ABA') : colors.textSecondary}]}>
              {google.connected ? 'Google 연동됨' : 'Google 연결'}
            </Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="전체 일정 검색" style={styles.weekNav} onPress={() => router.push('/schedule-search')}>
          <Ionicons name="search-outline" size={23} color={colors.text} />
        </TouchableOpacity>
      </View>
      {google.message ? <Text style={{color:colors.textSecondary}}>{google.message}</Text> : null}
      <View style={[styles.calendarActions, layout.narrow && styles.selectionStack]}>
        <View accessibilityRole="radiogroup" style={[styles.modeRow,{backgroundColor:colors.inputBackground}]}>
          {(['month', 'week'] as const).map(value => (
            <TouchableOpacity key={value} accessibilityRole="radio" accessibilityState={{ checked: mode === value }}
              accessibilityLabel={value === 'month' ? '월간 일정' : '주간 일정'}
              onPress={() => { setMode(value); setCalendarRevision(n => n+1); }}
              style={[styles.modeChoice,{backgroundColor: mode === value ? colors.surface : colors.inputBackground}]}>
              <Text style={[s.body,{color:mode===value?colors.text:colors.textSecondary,fontWeight:mode===value?'700':'500'}]}>{value==='month'?'월간':'주간'}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <AssistantButton label="오늘" icon="today-outline" secondary onPress={goToday} />
      </View>
      <View style={[styles.calendarPanels, layout.twoPane && styles.calendarPanelsWide]}
        onLayout={event => { panelsTop.current = event.nativeEvent.layout.y; }}>
      <View style={[styles.calendarSurface, layout.twoPane && styles.calendarPane, { backgroundColor: colors.surface, borderColor: colors.surfaceBorder }]}>
        {mode === 'month' ? <Calendar
          key={(isDark ? 'dark' : 'light') + calendarRevision}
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
            <View style={styles.weekHeader}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="이전 주" onPress={() => selectDay(shiftCivilDate(selected,-7))} style={styles.weekNav}>
                <Ionicons name="chevron-back" size={22} color={colors.primary}/>
              </TouchableOpacity>
              <Text style={[s.body,{color:colors.text,flex:1,textAlign:'center',fontWeight:'700'}]}>
                {dayjs(weekDays[0]).format('M월 D일')} – {dayjs(weekDays[6]).format('M월 D일')}
              </Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="다음 주" onPress={() => selectDay(shiftCivilDate(selected,7))} style={styles.weekNav}>
                <Ionicons name="chevron-forward" size={22} color={colors.primary}/>
              </TouchableOpacity>
            </View>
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
        {mode === 'month' && !schedules.isError && (schedules.data?.length ?? 0) + google.events.length > 0 ? (
          <Text
            accessibilityLabel="날짜 아래 점은 일정 출처를 표시합니다. 날짜를 선택해 일정을 확인하세요."
            numberOfLines={1}
            style={[styles.markHint, { color: colors.textSecondary }]}
          >
            기기 일정은 기본색, Google 일정은 파란색 점으로 표시합니다
          </Text>
        ) : null}
        {layout.narrow && first && !schedules.isError && !schedules.isLoading ? (
          <Text numberOfLines={1} style={[s.caption,{color:colors.text,paddingHorizontal:uiSpacing.sm,paddingVertical:uiSpacing.xxs}]}>
            {firstTime + ' · ' + first.title}
          </Text>
        ) : null}
        <View style={[styles.selectionPanel, { backgroundColor: colors.inputBackground }, layout.narrow && styles.selectionStack]}>
          <View
            style={styles.selectionSummary}
            accessible
            accessibilityRole="summary"
            accessibilityLabel={selectedLabel + ', 일정 ' + summary}
          >
            <Ionicons name="calendar-clear-outline" size={20} color={colors.textSecondary} />
            <Text style={[styles.selectionTitle, { color: colors.text }]} numberOfLines={1}>{selectedLabel}</Text>
            <View style={styles.countBadge}>
              <Text style={[styles.countText, { color: colors.textSecondary }]}>일정 {summary}</Text>
            </View>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`선택 날짜 일정 목록으로 이동: ${selectedLabel}`}
            accessibilityHint="현재 선택한 날짜의 일정 목록이 보이도록 스크롤합니다."
            onPress={scrollToSelectedAgenda}
            style={styles.agendaJumpAction}
          >
            <Text style={[styles.jumpText, { color: colors.primary }]}>목록</Text>
            <Ionicons name="chevron-down" size={16} color={colors.primary} />
          </TouchableOpacity>
        </View>
      </View>
      <View
        style={[styles.agendaSection, layout.twoPane && styles.calendarPane]}
        onLayout={event => { agendaTop.current = event.nativeEvent.layout.y; }}
      >
      <AssistantButton
        label="빠른 일정 입력"
        icon="add-circle-outline"
        onPress={() => PushOfficeNative.openQuickEntryForDate(selected).catch(e => showError(e, '입력 창을 열 수 없습니다.'))}
      />
      <AssistantCard title="해당 날짜의 일정" icon="list-outline" flat>
        {schedules.isLoading ? (
          <Text style={[s.body, { color: colors.textSecondary }]}>일정 목록을 불러오는 중입니다.</Text>
        ) : schedules.isError ? (
          <View style={{gap:uiSpacing.xs}}>
            <Text style={[s.body, { color: colors.danger }]}>일정을 불러오지 못했습니다.</Text>
            <AssistantButton label="일정 다시 조회" icon="refresh-outline" secondary onPress={() => { void schedules.refetch(); }} />
          </View>
        ) : items.length ? (
          items.map(item => isGoogleEvent(item) ? (
            <GoogleEventRow key={'google-' + item.id + '-' + item.startAt.toMillis()} schedule={item} />
          ) : (
            <View key={item.id + '-' + item.startAt.toMillis()}>
            <Text style={[s.caption, { color: colors.textSecondary }]}>
              {google.linkedIds.has(item.id ?? '') ? 'Google에 저장' : '기기 저장'}
              {sources[item.id ?? ''] ? ' · ' + sources[item.id ?? ''] + '에서 정리' : ''}
            </Text>
            <ScheduleItem
              schedule={item}
              continuing={dayjs(item.startAt.toDate()).format('YYYY-MM-DD') < selected}
              variant="calendar"
            />
            </View>
          ))
        ) : (
          <EmptyState message="선택한 날짜에 일정이 없습니다." />
        )}
      </AssistantCard>
      </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  calendarPanels: { gap:uiSpacing.sm },
  calendarPanelsWide: { flexDirection:'row', alignItems:'flex-start' },
  calendarPane: { flex:1,minWidth:0 },
  calendarActions: { flexDirection: 'row', alignItems: 'center', gap: uiSpacing.xs },
  searchAction: { flex: 1, minWidth: 0 },
  googleAction: { minHeight:uiSizes.touchMinHeight, maxWidth:'54%', justifyContent:'center' },
  connectionBadge: { flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:12,paddingVertical:6,borderRadius:24 },
  modeRow: { flexGrow:1,flexBasis:160,flexDirection:'row',padding:4,borderRadius:uiRadii.card },
  modeChoice: { flex:1, minHeight: uiSizes.touchMinHeight, justifyContent:'center', alignItems:'center', borderRadius:uiRadii.field, padding:uiSpacing.xs },
  weekPanel: { padding: uiSpacing.xs, gap: uiSpacing.xxs },
  weekHeader: { flexDirection:'row',alignItems:'center',gap:uiSpacing.xxs },
  weekNav: { minWidth:uiSizes.touchMinHeight,minHeight:uiSizes.touchMinHeight,alignItems:'center',justifyContent:'center' },
  weekDays: { gap:uiSpacing.xxs },
  weekDayRow: { flexDirection:'row', gap:uiSpacing.xxs },
  weekDay: { flex:1, minWidth:uiSizes.touchMinHeight,minHeight:76,alignItems:'center',justifyContent:'center',paddingVertical:uiSpacing.xs,gap:uiSpacing.xxs,borderRadius:uiRadii.field },
  calendarSurface: {
    borderWidth: uiSizes.borderWidth,
    borderRadius: uiRadii.card,
    overflow: 'hidden',
    paddingTop: 0,
    paddingBottom: 0,
  },
  selectionStack: { flexWrap:'wrap' },
  selectionPanel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: uiSpacing.xxs,
    paddingHorizontal: uiSpacing.sm,
    paddingVertical: uiSpacing.xxs,
  },
  agendaSection: { gap: uiSpacing.xs },
  markHint: {
    ...uiTypography.caption,
    paddingHorizontal: uiSpacing.sm,
    paddingVertical: uiSpacing.xxs,
  },
  selectionSummary: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: uiSpacing.xxs,
    minHeight: uiSizes.touchMinHeight,
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  selectionTitle: { ...uiTypography.body, flex: 1, minWidth: 0, fontWeight: '700' },
  agendaJumpAction: {
    minHeight: uiSizes.touchMinHeight,
    minWidth: uiSizes.touchMinHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: uiSpacing.xxs,
    paddingHorizontal: uiSpacing.xxs,
  },
  jumpText: { ...uiTypography.caption, fontWeight: '700' },
  countBadge: {
    minWidth: 56,
    minHeight: 30,
    paddingHorizontal: uiSpacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  countText: { ...uiTypography.body, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
