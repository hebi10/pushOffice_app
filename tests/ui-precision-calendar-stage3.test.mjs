import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const calendar = read('app/(tabs)/calendar.tsx');
const item = read('src/components/ScheduleItem.tsx');

test('calendar actions share the existing safe header, leaving the calendar first in the scroll view', () => {
  assert.doesNotMatch(calendar, /ScreenIntro|eyebrow="날짜별 일정"/);
  assert.match(calendar, /headerRight:/);
  assert.match(calendar, /월간 일정/);
  assert.match(calendar, /주간 일정/);
  assert.match(calendar, /이전 달/);
  assert.match(calendar, /다음 달/);
  assert.match(calendar, /retainSelectedDayInMonth\(selected/);
  assert.match(calendar, /header: \{ display: 'none' \}/);
  assert.match(calendar, /minHeight: uiSizes\.touchMinHeight/);
});

test('precision stage 3 reduces calendar week gaps while preserving month/date navigation', () => {
  assert.match(calendar, /stylesheet\.calendar\.main/);
  assert.match(calendar, /marginTop: 1, marginBottom: 1/);
  assert.match(calendar, /dayTextAtIndex0: \{ color: colors\.danger \}/);
  assert.match(calendar, /dayTextAtIndex6: \{ color: colors\.brandAccent \}/);
  assert.match(calendar, /stylesheet\.calendar\.header/);
  assert.match(calendar, /theme=\{calendarTheme\}/);
  assert.match(calendar, /enableSwipeMonths/);
  assert.match(calendar, /onMonthChange=\{date =>/);
  assert.match(calendar, /onDayPress=\{date => setSelected\(date\.dateString\)\}/);
  assert.match(calendar, /monthFormat="yyyy년 M월"/);
});

test('precision stage 3 keeps genuine source dots, count, selection and theme contrast', () => {
  assert.match(calendar, /useMonthSchedules\(month\.year, month\.month, mode === 'month'\)/);
  assert.match(calendar, /Array\.from\(kinds/);
  assert.match(calendar, /color: key === 'google'/);
  assert.match(calendar, /selectedDotColor: key === 'google' \? '#649BFF' : colors\.onPrimary/);
  assert.match(calendar, /markingType="multi-dot"/);
  assert.match(calendar, /selectedColor: colors\.primary/);
  assert.match(calendar, /date === selected \? '선택됨, '/);
  assert.match(calendar, /textDayFontSize: Math\.round\(15 \* gridScale\)/);
  assert.match(calendar, /styles\.selectionSummary/);
  assert.match(calendar, /accessibilityLabel=\{selectedLabel \+ ', 일정 ' \+ summary\}/);
  assert.match(calendar, /일정 \{summary\}/);
  assert.match(calendar, /날짜 아래 점은 일정 출처/);
});

test('precision stage 3 flattens only the agenda wrapper and keeps agenda cards readable', () => {
  assert.doesNotMatch(calendar, /<AssistantCard/);
  assert.match(calendar, /styles\.agendaSection/);
  assert.match(calendar, /GoogleEventRow/);
  assert.match(read('src/features/google/index.tsx'), /Google 캘린더 · 읽기 전용/);
  assert.match(calendar, /items\.map\(item =>/);
  assert.match(calendar, /\.sort\(\(a, b\) => a\.startAt\.toMillis\(\) - b\.startAt\.toMillis\(\)\)/);
  assert.match(item, /calendarContainer: \{ minHeight: 68, gap: uiSpacing\.xs, paddingVertical: uiSpacing\.sm \}/);
  assert.match(calendar, /variant="calendar"/);
  assert.match(item, /numberOfLines=\{layout\.narrow \? undefined : calendar \? 3 : 2\}/);
  assert.match(item, /router\.push\(/);
  assert.match(item, /REPEAT_LABEL/);
  assert.match(item, /notificationEnabled/);
});

test('precision stage 3 retains quick entry and distinct loading, error and empty states', () => {
  assert.match(calendar, /accessibilityLabel="일정 추가"/);
  assert.match(calendar, /PushOfficeNative\.openQuickEntryForDate\(selected\)/);
  assert.match(calendar, /schedules\.isLoading/);
  assert.match(calendar, /schedules\.isError/);
  assert.match(calendar, /<EmptyState message=/);
  assert.doesNotMatch(calendar, /회의실 A|Zoom|강남구/);
});

test('calendar redesign stage 2 captures selected days with one and three real local events', () => {
  const capture = read('tools/ui/capture_android.py');
  const verify = read('tools/ui/verify_captures.py');
  for (const name of ['23a-calendar-today-one', '23b-calendar-today-three', '23c-calendar-today-three-list']) {
    assert.ok(capture.includes('screenshot("' + name + '"'), 'Missing populated calendar screenshot ' + name);
    assert.ok(verify.includes('"' + name + '.png"'), 'Missing required verification ' + name);
  }
  assert.match(capture, /find\("일정 1건"\)/);
  assert.match(capture, /find\("일정 3건"\)/);
  assert.match(capture, /find\("TodayQA1"\)/);
  assert.match(calendar, /<EmptyState message="선택한 날짜에 일정이 없습니다\." \/>/);
});
