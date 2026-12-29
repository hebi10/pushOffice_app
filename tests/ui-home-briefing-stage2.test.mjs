import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const row = read('src/components/ScheduleItem.tsx');

test('Filtered review handles only displayed rows', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("data={shown}"), "data={shown}");
  assert.ok(code.includes("setReview(shown)"), "setReview(shown)");
  const controls = read('src/features/inbox/InboxUI.tsx');
  for (const screen of [code, read('src/features/inbox/InboxPreview.tsx')]) {
    assert.match(screen, /<InboxControls [\s\S]*?count=\{shown\.length\}\s+onReview=\{\(\)=>setReview\(shown\)\}/);
  }
  assert.match(controls, /disabled=\{!count\} onPress=\{onReview\}/);
});

test('Inbox does not invent agenda items', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(!code.includes("todayItems"), "!todayItems");
  assert.ok(!code.includes("nextSchedule"), "!nextSchedule");
  assert.ok(code.includes("data.items.filter"), "data.items.filter");
});

test('Calendar preserves chronological local and Google rows', () => {
  const code = readFileSync(new URL('../app/(tabs)/calendar.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes(".sort(byDayTime)"));
  assert.ok(read('src/features/schedules/calendarDay.ts').includes("a.startAt.toMillis() - b.startAt.toMillis()"));
  assert.ok(code.includes("GoogleEventRow"), "GoogleEventRow");
  assert.ok(code.includes("ScheduleItem"), "ScheduleItem");
});

test('Calendar distinguishes empty, loading and error states', () => {
  const code = readFileSync(new URL('../app/(tabs)/calendar.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("일정 목록을 불러오는 중입니다"), "일정 목록을 불러오는 중입니다");
  assert.ok(code.includes("일정을 불러오지 못했습니다"), "일정을 불러오지 못했습니다");
  assert.ok(code.includes("선택한 날짜에 일정이 없습니다."), "선택한 날짜에 일정이 없습니다.");
});

test('Manual add remains available without access', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("PushOfficeNative.openQuickEntry()"), "PushOfficeNative.openQuickEntry()");
  assert.ok(!code.includes("external.mutate"), "!external.mutate");
});

test('PO-UI-02 agenda rows show valid time ranges and repetition without changing storage', () => {
  assert.match(row, /endAt\.getTime\(\) > startAt\.getTime\(\)/);
  assert.match(row, /schedule\.isAllDay/);
  assert.match(row, /REPEAT_LABEL/);
  assert.match(row, /notificationEnabled/);
  assert.match(row, /router\.push\(`\/schedule\/\$\{schedule\.id\}`\)/);
});
