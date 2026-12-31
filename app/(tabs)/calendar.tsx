import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, BackHandler, findNodeHandle, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable,
  RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CalendarMonthDay, type DayMark } from '@/src/components/schedule/CalendarMonthDay';
import { lastOccupiedMillis, monthBands, monthCountLabel, type MonthSpan } from '@/src/features/schedules/calendarMonth';
import { CalendarComposer } from '@/src/components/schedule/CalendarComposer';
import { byDayTime, dayView, type DayMode } from '@/src/features/schedules/calendarDay';
import { useCalendarEntry } from '@/src/features/schedules/useCalendarEntry';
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
import { showToast } from '@/src/components/ui/toast';

LocaleConfig.locales.ko = {
  monthNames: Array.from({ length: 12 }, (_, i) => String(i + 1) + '월'),
  monthNamesShort: Array.from({ length: 12 }, (_, i) => String(i + 1) + '월'),
  dayNames: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'],
  dayNamesShort: ['일', '월', '화', '수', '목', '금', '토'],
  today: '오늘',
};
LocaleConfig.defaultLocale = 'ko';

const DAY_MODE_KEY = '@calendar/dayMode';

function focusSummary(view: View | null) {
  const tag = findNodeHandle(view);
  if (tag != null) AccessibilityInfo.setAccessibilityFocus(tag);
}

export default function CalendarScreen() {
  const { colors, isDark } = useTheme();
  const layout = useAdaptiveLayout();
  const navigation = useNavigation();
  const { fontScale } = useWindowDimensions();
  const now = useClock();
  const [selected, setSelected] = useState(() => dayjs(now).format('YYYY-MM-DD'));
  const [month, setMonth] = useState(() => ({ year: dayjs(now).year(), month: dayjs(now).month() + 1 }));
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [weekRowWidth, setWeekRowWidth] = useState(4 * uiSizes.touchMinHeight + 3 * uiSpacing.xxs);
  const calendarScrollRef = useRef<ScrollView>(null);
  const agendaTop = useRef(0);
  const viewport = useRef(0);
  const panelsTop = useRef(0);
  const popupScroll = useRef<ScrollView>(null);
  const popupHeading = useRef<View>(null);
  const selectedHeading = useRef<View>(null);
  const selectedCell = useRef<View | null>(null);
  const bindSelected = useCallback((node: View | null) => { selectedCell.current = node; }, []);
  const offset = useRef(0);
  const listStart = useRef(0);
  const [preference, setPreference] = useState<DayMode>('popup');
  const [opened, setOpened] = useState(false);
  const [monthRevision, resetMonth] = useState(0);
  const preferenceTouched = useRef(false);
  const focused = useIsFocused();
  const view = dayView(preference, opened);
  const popup = view === 'popup';
  useEffect(() => {
    let mounted = true;
    void AsyncStorage.getItem(DAY_MODE_KEY).then(value => {
      if (mounted && !preferenceTouched.current && value === 'list') setPreference('list');
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  const scrollToSelectedAgenda = useCallback(() => {
    if (preference === 'popup') {
      setOpened(true);
      return;
    }
    calendarScrollRef.current?.scrollTo({
      y: Math.max(0, panelsTop.current + agendaTop.current - uiSpacing.sm),
      animated: false,
    });
  }, [preference]);
  // Reveal the first item without scrolling the entire calendar out of view.
  const revealDay = useCallback(() => {
    if (layout.twoPane) {
      calendarScrollRef.current?.scrollTo({ y: 0, animated: false });
      return;
    }
    const top = panelsTop.current + agendaTop.current;
    const room = Math.max(0, viewport.current - 2 * uiSizes.touchMinHeight - 96);
    calendarScrollRef.current?.scrollTo({ y: Math.max(0, top - room), animated: false });
  }, [layout.twoPane]);
  const toggleView = () => {
    Keyboard.dismiss();
    const next = preference === 'list' ? 'popup' : 'list';
    preferenceTouched.current = true;
    setPreference(next);
    setOpened(next === 'popup');
    void AsyncStorage.setItem(DAY_MODE_KEY, next).catch(() => showToast('보기 설정을 저장하지 못했어요.'));
    if (next === 'list') {
      const saved = offset.current;
      requestAnimationFrame(() => {
        const top = panelsTop.current + agendaTop.current;
        if (saved) calendarScrollRef.current?.scrollTo({ y: top + listStart.current + saved, animated: false });
        else revealDay();
        focusSummary(selectedHeading.current);
      });
    }
  };
  const monthSchedules = useMonthSchedules(month.year, month.month, mode === 'month');
  const weekSchedules = useWeekSchedules(selected, mode === 'week');
  const schedules = mode === 'month' ? monthSchedules : weekSchedules;
  const google = useGoogleCalendar(selected);
  const googleColor = isDark ? '#94BBFF' : '#235ABA';

  // Use the tab navigator's inset-aware header, as on Home and Apps.
  useLayoutEffect(() => {
    navigation.setOptions({
      tabBarHideOnKeyboard: true,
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
  const selectDay = useCallback((target: string) => {
    setSelected(target);
    setMonth({ year: Number(target.slice(0,4)), month: Number(target.slice(5,7)) });
    offset.current = 0;
    popupScroll.current?.scrollTo({ y: 0, animated: false });
  }, []);
  const entry = useCalendarEntry(selected, target => {
    selectDay(target);
    if (view === 'list') requestAnimationFrame(scrollToSelectedAgenda);
  });
  const { changeDay, discard, dirty, busy } = entry;
  const chooseDay = useCallback((target: string, reveal = true) => {
    changeDay(target, () => {
      selectDay(target);
      if (!reveal) return;
      if (preference === 'popup') setOpened(true);
      else requestAnimationFrame(revealDay);
    }, () => resetMonth(key => key + 1));
  }, [changeDay, selectDay, preference, revealDay]);
  const dismiss = useCallback(() => {
    if (Keyboard.isVisible()) return Keyboard.dismiss();
    discard(() => {
      setOpened(false);
      requestAnimationFrame(() => focusSummary(selectedCell.current ?? selectedHeading.current));
    });
  }, [discard]);
  useFocusEffect(useCallback(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!dirty && !busy && !popup) return false;
      dismiss();
      return true;
    });
    return () => back.remove();
  }, [dismiss, dirty, busy, popup]));
  useEffect(() => {
    if (date && /^\d{4}-\d\d-\d\d$/.test(date) && dayjs(date).format('YYYY-MM-DD') === date) {
      calendarScrollRef.current?.scrollTo({y: 0, animated: false});
      chooseDay(date);
      router.setParams({ date: undefined });
    }
  }, [date, chooseDay]);
  const goToday = () => {
    chooseDay(dayjs(now).format('YYYY-MM-DD'), false);
    calendarScrollRef.current?.scrollTo({y: 0, animated: false});
  };
  const monthStart = dayjs(new Date(month.year, month.month - 1, 1)).format('YYYY-MM-DD');
  const moveMonth = (step: number) => {
    const next = dayjs(monthStart).add(step, 'month');
    chooseDay(retainSelectedDayInMonth(selected, next.year(), next.month() + 1), false);
  };
  const period = mode === 'month'
    ? dayjs(monthStart).format('YYYY년 M월')
    : dayjs(weekDays[0]).format('M.D') + ' – ' + dayjs(weekDays[6]).format('M.D');

  // The built-in weekday labels disable system font scaling.
  const gridScale = Math.min(1.3, Math.max(1, fontScale));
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
  }), [colors, gridScale]);

  const today = dayjs(now).format('YYYY-MM-DD');
  const { dates, cells } = useMemo(() => {
    const visible = mode === 'week' ? weekDays : Array.from({length: dayjs(monthStart).daysInMonth()},
      (_,i) => shiftCivilDate(monthStart,i));
    const result = new Map<string, ScheduleDoc[]>();
    const spans: MonthSpan[] = [];
    for (const date of visible) result.set(date,[]);
    for (const item of [...(schedules.data ?? []), ...google.events]) {
      if (item.type === 'memo') continue;
      const start = dayjs(item.startAt.toDate()).format('YYYY-MM-DD');
      const last = dayjs(lastOccupiedMillis(item.startAt.toMillis(), item.endAt?.toMillis())).format('YYYY-MM-DD');
      if (mode === 'month' && last >= visible[0] && start <= visible[visible.length - 1]) {
        spans.push({
          key: item.id + '-' + item.startAt.toMillis(), start, last,
          google: isGoogleEvent(item) || google.linkedIds.has(item.id ?? ''),
        });
      }
      if (last === start) result.get(start)?.push(item);
      else for (const date of visible) if (date >= start && date <= last) result.get(date)?.push(item);
    }
    return { dates: result, cells: monthBands(mode === 'month' ? visible : [], spans) };
  },[mode, weekDays, monthStart, schedules.data, google.events, google.linkedIds]);

  const marks = useMemo(() => {
    const result: Record<string, DayMark> = {};
    for (const [date, rows] of dates) {
      const kinds = new Set(rows.map(row =>
        isGoogleEvent(row) || google.linkedIds.has(row.id ?? '') ? 'google' : 'local'));
      const loaded = !schedules.isLoading && !schedules.isError;
      const cell = loaded ? cells.get(date) : undefined;
      const status = schedules.isError ? '조회 오류' : schedules.isLoading ? '확인 중' : monthCountLabel(rows.length, cell);
      result[date] = {
        today: date === today,
        cell,
        googleColor,
        count: loaded ? rows.length : undefined,
        accessibilityLabel: (date === selected ? '선택됨, ' : '') + '일정 ' + status,
        dots: loaded ? Array.from(kinds, key => ({
          key,
          color: key === 'google' ? googleColor : colors.primary,
          selectedDotColor: key === 'google' ? '#649BFF' : colors.onPrimary,
        })) : [],
      };
    }
    result[selected] = {
      ...result[selected],
      selected: true,
      focusRef: bindSelected,
      selectedColor: colors.primary,
      selectedTextColor: colors.onPrimary,
    };
    return result;
  }, [dates, cells, today, selected, bindSelected, colors.primary, google.linkedIds, colors.onPrimary, googleColor, schedules.isError, schedules.isLoading]);

  const items = (dates.get(selected) ?? []).slice().sort(byDayTime);
  const selectedLabel = dayjs(selected).format('M월 D일 dddd');
  const summary = schedules.isError
    ? '조회 오류'
    : schedules.isLoading ? '확인 중' : String(items.length) + '건';

  const grid = (
      <View style={[styles.calendarSurface, layout.twoPane && styles.calendarPane, { backgroundColor: colors.surface, borderColor: colors.surfaceBorder }]}>
        <View style={styles.toolbar}>
          <View style={styles.periodRow}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={mode === 'month' ? '이전 달' : '이전 주'}
              onPress={() => mode === 'month' ? moveMonth(-1) : chooseDay(shiftCivilDate(selected,-7), false)} style={styles.navButton}>
              <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
            <Text accessibilityRole="header" style={[styles.periodLabel, {color: colors.text}]}>{period}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={mode === 'month' ? '다음 달' : '다음 주'}
              onPress={() => mode === 'month' ? moveMonth(1) : chooseDay(shiftCivilDate(selected,7), false)} style={styles.navButton}>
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
          key={[isDark, monthStart, monthRevision, gridScale].join('-')}
          current={monthStart}
          enableSwipeMonths
          markingType="multi-dot"
          dayComponent={CalendarMonthDay}
          disableMonthChange
          onMonthChange={date => chooseDay(retainSelectedDayInMonth(selected, date.year, date.month), false)}
          onDayPress={date => chooseDay(date.dateString)}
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
                    return <TouchableOpacity key={date} ref={date === selected ? bindSelected : undefined} accessibilityRole="button" accessibilityState={{ selected: date===selected }}
                      accessibilityLabel={dayjs(date).format('M월 D일 dddd')+', 일정 '+
                        (schedules.isError ? '조회 오류' : schedules.isLoading ? '확인 중' : count+'건')}
                      onPress={() => chooseDay(date)}
                      style={[styles.weekDay, {backgroundColor:date===today?colors.primary:colors.surface,
                        borderWidth: 1, borderColor:date===selected?colors.text:'transparent'}]}>
                      <Text style={[s.caption,{color:date===today?colors.onPrimary:colors.textSecondary}]}>{dayjs(date).format('dd')}</Text>
                      <Text style={[s.body,{color:date===today?colors.onPrimary:colors.text,fontWeight:'700'}]}>{dayjs(date).date()}</Text>
                      <Text style={[s.caption,{color:date===today?colors.onPrimary:colors.textSecondary}]}>{schedules.isLoading || schedules.isError ? '–' : count+'건'}</Text>
                    </TouchableOpacity>;
                  })}
                </View>
              ))}
            </View>
          </View>
        )}
        {mode === 'month' && !schedules.isError && (
          <View accessible accessibilityLabel="날짜 아래 점은 일정 출처를 표시합니다. 기기 일정과 파란색 Google 일정입니다. 가로 막대는 일정 기간, 더하기 숫자는 추가 일정 수입니다. 날짜를 선택해 일정을 확인하세요."
            style={styles.legend}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, {backgroundColor: colors.primary}]} />
              <Text style={[s.caption, {color: colors.textSecondary}]}>기기 일정</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, {backgroundColor: googleColor}]} />
              <Text style={[s.caption, {color: colors.textSecondary}]}>Google 일정</Text>
            </View>
            <Text style={[s.caption, {color: colors.textSecondary}]}>+숫자 · 더 있는 일정</Text>
          </View>
        )}
      </View>
  );
  const viewSwitch = (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={preference === 'popup' ? '목록으로 보기' : '팝업으로 보기'}
      disabled={busy} onPress={toggleView} style={styles.navButton}>
      <Ionicons name={preference === 'popup' ? 'list-outline' : 'albums-outline'} size={20} color={colors.text} />
      <Text style={[s.caption, { color: colors.text }]}>{preference === 'popup' ? '목록' : '팝업'}</Text>
    </TouchableOpacity>
  );
  const selection = (
        <View style={styles.selectionPanel}>
          <View ref={selectedHeading} style={styles.selectionSummary} accessible accessibilityRole="summary"
            accessibilityLabel={selectedLabel + ', 일정 ' + summary}>
            <Text style={[styles.selectionTitle, {color: colors.text}]}>{selectedLabel}</Text>
            <Text style={[styles.countText, {color: colors.textSecondary}]}>일정 {summary}</Text>
          </View>
          <TouchableOpacity accessibilityRole="button"
            accessibilityLabel={`선택 날짜 일정 목록으로 이동: ${selectedLabel}`}
            accessibilityHint={preference === 'popup' ? '선택한 날짜의 팝업을 엽니다.' : '선택한 날짜의 목록을 표시합니다.'}
            onPress={scrollToSelectedAgenda} style={styles.navButton}>
            <Ionicons name="chevron-down" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
          {viewSwitch}
        </View>
  );
  const composer = (
    <CalendarComposer entry={entry} addButton={
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="일정 추가"
        accessibilityHint={selectedLabel + '에 일정을 상세 입력합니다.'}
        style={[styles.addButton, {backgroundColor: colors.primary}]}
        onPress={() => PushOfficeNative.openQuickEntryForDate(selected).catch(() => showToast('입력 창을 열 수 없습니다.'))}>
        <Ionicons name="add" size={23} color={colors.onPrimary} />
      </TouchableOpacity>
    } />
  );
  const agenda = (
    <View style={styles.agendaSection}>
      {google.message ? <Text style={{color:colors.textSecondary}}>{google.message}</Text> : null}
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
  );
  const refresh = (
    <RefreshControl refreshing={schedules.isRefetching} onRefresh={() => { void schedules.refetch(); google.refresh(); }} />
  );
  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        ref={calendarScrollRef}
        onLayout={event => { viewport.current = event.nativeEvent.layout.height; }}
        contentContainerStyle={[s.content,{maxWidth:layout.contentMaxWidth}]}
        keyboardShouldPersistTaps="handled"
        refreshControl={refresh}
        scrollEventThrottle={32}
        onScroll={event => {
          if (view === 'list') offset.current = Math.max(0, event.nativeEvent.contentOffset.y
            - panelsTop.current - agendaTop.current - listStart.current);
        }}>
        <View style={[styles.calendarPanels, layout.twoPane && styles.calendarPanelsWide]}
          onLayout={event => { panelsTop.current = event.nativeEvent.layout.y; }}>
          {grid}
          <View style={[styles.agendaSection, layout.twoPane && styles.calendarPane]}
            onLayout={event => { agendaTop.current = event.nativeEvent.layout.y; }}>
            {selection}
            {view === 'list' && (
              <View onLayout={event => { listStart.current = event.nativeEvent.layout.y; }}>{agenda}</View>
            )}
            {view === 'closed' && google.message ? <Text style={{color:colors.textSecondary}}>{google.message}</Text> : null}
          </View>
        </View>
      </ScrollView>
      {!popup && (
        <View style={[styles.footer, { maxWidth: layout.contentMaxWidth }]}>
          <View style={layout.twoPane && styles.rightFooter}>{composer}</View>
        </View>
      )}
      <Modal visible={popup && focused} transparent onRequestClose={dismiss}
        onShow={() => {
          popupScroll.current?.scrollTo({ y: offset.current, animated: false });
          focusSummary(popupHeading.current);
        }}>
        <KeyboardAvoidingView style={[styles.overlay, layout.narrow && { padding: uiSpacing.xxs }]}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={dismiss} />
          <View accessibilityViewIsModal style={[styles.dialog, { backgroundColor: colors.surface }]}>
            <View style={styles.selectionPanel}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="이전 날짜" style={styles.navButton}
                disabled={busy} onPress={() => chooseDay(shiftCivilDate(selected, -1))}>
                <Ionicons name="chevron-back" size={21} color={colors.text} />
              </TouchableOpacity>
              <View ref={popupHeading} accessible accessibilityRole="header" accessibilityLiveRegion="polite"
                accessibilityLabel={selectedLabel + ', 일정 ' + summary} style={styles.dialogTitle}>
                <Text style={[styles.selectionTitle, {color: colors.text}]}>{selectedLabel}</Text>
                <Text style={[styles.countText, {color: colors.textSecondary}]}>일정 {summary}</Text>
              </View>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="다음 날짜" style={styles.navButton}
                disabled={busy} onPress={() => chooseDay(shiftCivilDate(selected, 1))}>
                <Ionicons name="chevron-forward" size={21} color={colors.text} />
              </TouchableOpacity>
              {viewSwitch}
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="하루 일정 닫기" style={styles.navButton}
                disabled={busy} onPress={dismiss}>
                <Ionicons name="close" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView ref={popupScroll} style={styles.screen} contentContainerStyle={styles.dayList}
              keyboardShouldPersistTaps="handled" refreshControl={refresh} scrollEventThrottle={32}
              onScroll={event => { offset.current = Math.max(0, event.nativeEvent.contentOffset.y); }}>
              {agenda}
            </ScrollView>
            {composer}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  footer: { width: '100%', alignSelf: 'center' },
  rightFooter: { width: '50%', alignSelf: 'flex-end' },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: uiSpacing.sm, backgroundColor: 'rgba(0,0,0,0.42)' },
  dialog: {
    height: '88%', maxHeight: 660, width: '100%', maxWidth: 560,
    borderRadius: uiRadii.dialog, overflow: 'hidden', paddingVertical: uiSpacing.xxs,
  },
  dialogTitle: { flex: 1, minWidth: 0, alignItems: 'center' },
  dayList: { padding: uiSpacing.xs },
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
    minWidth: uiSizes.touchMinHeight, minHeight: uiSizes.touchMinHeight,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: uiSpacing.xxs, borderRadius: uiRadii.button,
  },
  agendaSection: { gap: uiSpacing.xs },
});
