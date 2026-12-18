import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../app/(tabs)/calendar.tsx', import.meta.url), 'utf8');
const row = readFileSync(new URL('../src/components/ScheduleItem.tsx', import.meta.url), 'utf8');

test('UI-11-03 keeps month, selected-day summary, action and agenda in order', () => {
  const order = ['styles.calendarSurface', 'styles.toolbar', 'styles.modeRow', 'onPress={goToday}',
    '<Calendar', 'styles.selectionSummary', 'accessibilityLabel="일정 추가"', 'items.map(item =>'];
  const positions = order.map(value => source.indexOf(value));
  assert.ok(positions.every(p => p >= 0));
  assert.ok(positions.every((p, i) => i === 0 || p > positions[i - 1]));
  assert.match(source, /styles\.selectionPanel/);
  assert.match(source, /styles\.agendaSection/);
  assert.match(source, /날짜를 선택해 일정을 확인하세요/);
  assert.doesNotMatch(source, /빠른 일정 입력|해당 날짜의 일정|firstTime/);
  assert.match(source, /navigation\.setOptions\(\{[\s\S]*headerRight/);
  assert.match(source, /accessibilityLabel="전체 일정 검색"/);
  assert.match(source, /router\.navigate\('\/\(tabs\)\/my'\)/);
  assert.match(source, /toolbar: \{[^}]+flexWrap: 'wrap'/);
  assert.match(source, /calendarSource=/);
  assert.match(row, /calendar && calendarSource/);
});

test('UI-11-03 preserves genuine date selection, count, multi-dot and schedule navigation', () => {
  for (const value of [
    "useMonthSchedules(month.year, month.month, mode === 'month')",
    "useWeekSchedules(selected, mode === 'week')",
    "const schedules = mode === 'month' ? monthSchedules : weekSchedules;",
    'onDayPress={date => setSelected(date.dateString)}',
    'markingType="multi-dot"',
    'selectedDotColor: key ===',
    'Array.from(kinds',
    '일정 {summary}',
    'variant="calendar"',
    'schedules.isLoading',
    'schedules.isError',
    'PushOfficeNative.openQuickEntryForDate(selected)',
  ]) assert.ok(source.includes(value), value);
  assert.match(source, /\.sort\(\(a, b\) => a\.startAt\.toMillis\(\) - b\.startAt\.toMillis\(\)\)/);
  assert.match(row, /endAt\.getTime\(\) > startAt\.getTime\(\)/);
  assert.match(row, /REPEAT_LABEL/);
  assert.match(row, /notificationEnabled/);
  assert.match(row, /router\.push\(/);
});

test('UI-11-03 preserves calendar action sizes and excludes fictional schedule data', () => {
  assert.match(source, /minHeight: uiSizes\.touchMinHeight/);
  assert.match(source, /accessibilityRole="summary"/);
  assert.match(source, /<EmptyState message="선택한 날짜에 일정이 없습니다\." \/>/);
  assert.doesNotMatch(source, /회의실 A|Zoom|강남구/);
});
