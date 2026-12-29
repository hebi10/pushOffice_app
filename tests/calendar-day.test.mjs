import assert from 'node:assert/strict';
import test from 'node:test';
import { dayView, editorAction, clockValue, moveDraft, byDayTime } from '../src/features/schedules/calendarDay.ts';

test('open a popup on the first date tap, restore list only for an explicit preference', () => {
  assert.equal(dayView(null, false), 'closed');
  assert.equal(dayView(null, true), 'popup');
  assert.equal(dayView('popup', false), 'closed');
  assert.equal(dayView('list', false), 'list');
  assert.equal(dayView('invalid', true), 'popup');
});

test('never commit a pending, ambiguous, stale or incomplete preview', () => {
  const selected = '2027-01-08';
  assert.equal(editorAction(undefined, selected), 'wait');
  assert.equal(editorAction({status:'ready'}, selected), 'wait');
  assert.equal(editorAction({status:'detail'}, selected), 'detail');
  assert.equal(editorAction({status:'needsTime'}, selected), 'time');
  assert.equal(editorAction({status:'invalid'}, selected), 'detail');
  assert.equal(editorAction({status:'ready',date:selected}, selected), 'save');
  assert.equal(editorAction({status:'ready',date:'2027-01-09'}, selected), 'confirmDate');
});

test('only an accepted day move overrides a parsed date and preserves the draft', () => {
  const draft = {text:'내일 오후 회의', time:'14:00', allDay:false};
  assert.deepEqual(moveDraft(draft,'2027-01-09'), {...draft,pickedDate:'2027-01-09'});
  assert.deepEqual(moveDraft({text:'  '},'2027-01-09'), {text:'  '});
  assert.equal(Object.hasOwn(draft,'pickedDate'),false);
});

test('24-hour keyboard accepts complete local times, rejects rollover and partial values', () => {
  assert.equal(clockValue('0930'),'09:30');
  assert.equal(clockValue('930'),'09:30');
  assert.equal(clockValue('00:00'),'00:00');
  assert.equal(clockValue('2359'),'23:59');
  for (const text of ['1','24:00','09:60','-130','23:4','']) assert.equal(clockValue(text),null);
});

test('day list groups all-day entries above earlier timed events and preserves time order', () => {
  const row=(isAllDay,ms)=>({isAllDay,startAt:{toMillis:()=>ms}});
  const morning=row(false,1), afternoon=row(false,3), allDay=row(true,2);
  assert.deepEqual([afternoon,morning,allDay].sort(byDayTime),[allDay,morning,afternoon]);
});
