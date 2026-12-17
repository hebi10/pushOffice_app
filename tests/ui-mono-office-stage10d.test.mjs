import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const calendar = read('app/(tabs)/calendar.tsx');
const detail = read('app/schedule/[id].tsx');

test('Home never stores a row on first tap', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("setReview([item])"), "setReview([item])");
  assert.ok(!code.includes("Inbox.confirm"), "!Inbox.confirm");
  assert.ok(!code.includes("saveSchedule("), "!saveSchedule(");
});

test('10-D selected calendar summary is informative, not a fake action', () => {
  assert.match(calendar, /style=\{styles\.selectionSummary\}/);
  assert.match(calendar, /accessibilityRole="summary"/);
  assert.doesNotMatch(calendar, /style=\{\[styles\.selectionSummary/);
  assert.ok(calendar.includes('일정 {summary}'));
  for (const value of ['onDayPress={date => setSelected(date.dateString)}','markingType="multi-dot"', 'variant="calendar"', 'schedules.isLoading', 'schedules.isError']) {
    assert.ok(calendar.includes(value), value);
  }
});

test('Settings feedback remains accessible in both themes', () => {
  const code = readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("accessibilityRole=\"alert\""), "accessibilityRole=\"alert\"");
  assert.ok(code.includes("saveFeedback"), "saveFeedback");
  assert.ok(code.includes("colors.inputBackground"), "colors.inputBackground");
  assert.ok(code.includes("colors.text"), "colors.text");
});

test('10-D detail renders local date end values while keeping repeat/save/delete actions', () => {
  assert.match(detail, /const overviewEndDate = end\.trim\(\)/);
  assert.match(detail, /overviewEndDate\.format\(allDay \?/);
  assert.ok(detail.includes('종료 {overviewEnd}'));
  assert.ok(detail.includes('backgroundColor: colors.surface, borderColor: colors.surfaceBorder'));
  assert.match(detail, /accessibilityRole="summary"/);
  for (const value of ['await update.mutateAsync', 'repeatType: repeat, notificationEnabled: notification', "visible={pendingDialog === 'repeat'}", "visible={pendingDialog === 'delete'}", 'PushOfficeNative.snoozeSchedule(id, 10)', 'PushOfficeNative.cancelSnooze(id)', 'remove.mutateAsync(id)']) {
    assert.ok(detail.includes(value), value);
  }
});
