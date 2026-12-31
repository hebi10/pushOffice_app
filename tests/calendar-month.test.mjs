import assert from 'node:assert/strict';
import test from 'node:test';
import { lastOccupiedMillis, monthBands, monthCountLabel } from '../src/features/schedules/calendarMonth.ts';

const days = ['2027-01-01','2027-01-02','2027-01-03','2027-01-04','2027-01-05'];
const span = (key, start, last, google = false) => ({ key, start, last, google });

test('clip ongoing periods to the month and break the strip between Saturday and Sunday', () => {
  const grid = monthBands(days, [span('holiday', '2026-12-29', '2027-02-02')]);
  const first = date => grid.get(date).lanes[0];
  assert.deepEqual(days.map(d => [first(d).left,first(d).right]), [
    [false,true], [true,false], [false,true], [true,true], [true,false],
  ]);
  assert.equal(grid.has('2026-12-31'), false);
  assert.equal(grid.has('2027-02-01'), false);
});

test('two lanes stay aligned and count hidden rows per day, without exposing source text or titles', () => {
  const grid = monthBands(days, [
    span('one',days[2],days[2]),
    span('two',days[2],days[2]),
    span('long',days[2],days[4],true),
    { ...span('other',days[2],days[3]), title:'private', sourceText:'private' },
  ]);
  const sunday = grid.get(days[2]);
  assert.equal(sunday.overflow, 2);
  assert.equal(sunday.lanes[0].google, true);
  assert.equal(sunday.lanes[1].right, true);
  assert.equal(grid.get(days[3]).lanes[1].left, true);
  assert.equal(grid.get(days[3]).overflow, 0);
  assert.equal(grid.get(days[4]).lanes[1], null);
  assert.equal(JSON.stringify([...grid.values()]).includes('private'), false);
});

test('adjacent occurrences are distinct and single-day events never bleed into tomorrow', () => {
  const grid = monthBands(days, [
    span('repeat@1',days[0],days[0]), span('repeat@2',days[1],days[1]),
    span('before','2026-12-29','2026-12-31'),
  ]);
  assert.equal(grid.get(days[0]).lanes[0].right, false);
  assert.equal(grid.get(days[1]).lanes[0].left, false);
  assert.deepEqual(grid.get(days[2]), {lanes:[null,null], overflow:0});
  assert.equal(monthBands([], []).size, 0);
});

test('month counts agree with the day agenda even when a continuing span moves into a free lane', () => {
  for (let weekday = 0; weekday < 7; weekday++) {
    const keys = Array.from({ length: 31 }, (_, i) =>
      new Date(Date.UTC(2027, 0, 3 + weekday + i)).toISOString().slice(0, 10));
    const rows = Array.from({ length: 45 }, (_, i) => {
      const first = (7 * i) % keys.length;
      return span(String(i), keys[first], keys[Math.min(first + i % 5, keys.length - 1)], i % 2 === 1);
    });
    const grid = monthBands(keys, rows);
    for (const [index, day] of keys.entries()) {
      const cell = grid.get(day);
      const count = rows.filter(row => row.start <= day && row.last >= day).length;
      assert.equal(cell.lanes.filter(Boolean).length + cell.overflow, count);
      for (let lane = 0; lane < 2; lane++) {
        const band = cell.lanes[lane];
        if (band?.right) {
          assert.ok((index + weekday) % 7 !== 6);
          assert.equal(grid.get(keys[index + 1]).lanes[lane].left, true);
          assert.equal(grid.get(keys[index + 1]).lanes[lane].google, band.google);
        }
        if (band?.left) assert.equal(grid.get(keys[index - 1]).lanes[lane].right, true);
      }
    }
  }
});

test('the spoken total includes hidden rows and counts each local and Google occurrence once', () => {
  for (const [total, expected] of [
    [0, '총 0건'], [1, '총 1건'], [2, '총 2건'],
    [3, '총 3건, 2건 표시, 1건 더 보기'], [10, '총 10건, 2건 표시, 8건 더 보기'],
  ]) {
    const rows = Array.from({length: total}, (_, i) => span(String(i), days[1], days[2], i % 2 === 0));
    const cell = monthBands(days, rows).get(days[2]);
    assert.equal(monthCountLabel(total, cell), expected);
    assert.equal(cell.lanes.filter(Boolean).length + cell.overflow, total);
  }
});

test('an event ending at midnight occupies the previous day but a point event stays on its start', () => {
  const midnight = Date.UTC(2027, 0, 9);
  assert.equal(lastOccupiedMillis(midnight - 3600000, midnight), midnight - 1);
  assert.equal(lastOccupiedMillis(midnight - 3600000, midnight + 1), midnight);
  assert.equal(lastOccupiedMillis(midnight, midnight), midnight);
  assert.equal(lastOccupiedMillis(midnight), midnight);
});
