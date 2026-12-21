import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseRoomDay, dateDraft, selectedRoomDates } from '../src/features/inbox/roomDates.ts';

test('a day filter preserves the local calendar date including leap day', () => {
  const draft = dateDraft();
  assert.equal(selectedRoomDates(draft), undefined);
  assert.deepEqual(selectedRoomDates(chooseRoomDay(draft, '2028-02-29')),
    {fromDay:'2028-02-29', throughDay:'2028-02-29'});
});

test('a period waits for both edges and accepts the same date twice', () => {
  const first = chooseRoomDay({mode:'period'}, '2026-12-18');
  assert.equal(selectedRoomDates(first), undefined);
  assert.deepEqual(selectedRoomDates(chooseRoomDay(first, '2026-12-18')),
    {fromDay:'2026-12-18', throughDay:'2026-12-18'});
});

test('selecting an earlier date restarts the range without applying an inverted period', () => {
  const first = chooseRoomDay({mode:'period'}, '2027-01-02');
  const restarted = chooseRoomDay(first, '2026-12-31');
  assert.equal(selectedRoomDates(restarted), undefined);
  assert.deepEqual(selectedRoomDates(chooseRoomDay(restarted, '2027-01-03')),
    {fromDay:'2026-12-31', throughDay:'2027-01-03'});
});

test('edits to a reopened range stay independent of the applied search', () => {
  const saved = Object.freeze({fromDay:'2026-12-18', throughDay:'2026-12-20'});
  const draft = dateDraft(saved);
  const edit = chooseRoomDay(draft, '2026-12-19');
  assert.equal(selectedRoomDates(edit), undefined);
  assert.deepEqual(selectedRoomDates(draft), saved);
  assert.deepEqual(selectedRoomDates(chooseRoomDay(edit, '2026-12-21')),
    {fromDay:'2026-12-19', throughDay:'2026-12-21'});
});
