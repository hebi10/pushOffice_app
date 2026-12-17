import test from 'node:test';
import assert from 'node:assert/strict';
import { filterApps, updatePackages } from '../src/features/inbox/appSelection.ts';

const apps = [
  { name: '메일', packageName: 'com.mail' },
  { name: 'Mail Calendar', packageName: 'org.calendar' },
  { name: '메모', packageName: 'org.note' },
];

test('select all and clear all use the complete list, including offscreen apps', () => {
  const list = Array.from({length: 300}, (_, i) => ({name: 'App', packageName: 'app.' + i}));
  const all = filterApps(list, '  ').map(app => app.packageName);
  const selected = updatePackages([], all, true);
  assert.equal(selected.length, 300);
  assert.deepEqual(updatePackages(selected, all, true), selected);
  assert.deepEqual(updatePackages(selected, all, false), []);
});

test('bulk actions only affect matches, preserving other selections and the saved draft source', () => {
  const saved = Object.freeze(['org.note', 'com.mail']);
  const results = filterApps(apps, ' MaIL ').map(app => app.packageName);
  assert.deepEqual(results, ['com.mail', 'org.calendar']);
  const selected = updatePackages(saved, results, true);
  assert.deepEqual(selected, [...saved, 'org.calendar']);
  assert.deepEqual(updatePackages(selected, results, false), ['org.note']);
  assert.deepEqual(updatePackages(selected, ['org.calendar'], false), saved);
});

test('empty results leave the draft unchanged and Korean app names are searchable', () => {
  assert.deepEqual(filterApps(apps, '메모'), [apps[2]]);
  assert.deepEqual(filterApps(apps, '없는 앱'), []);
  for (const add of [true, false]) {
    assert.deepEqual(updatePackages(['com.mail'], [], add), ['com.mail']);
  }
});
