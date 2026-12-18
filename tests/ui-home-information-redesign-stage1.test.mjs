import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const capture = read('tools/ui/capture_android.py');
const verify = read('tools/ui/verify_captures.py');

test('Home defaults to pending only', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("state==='pending'"), "state==='pending'");
  assert.ok(code.includes('<InboxControls filter={filter}'));
  const controls = read('src/features/inbox/InboxUI.tsx');
  assert.ok(controls.includes("일정 후보"), "일정 후보");
  assert.ok(controls.includes("메모 후보"), "메모 후보");
});

test('Recording is opt-in within the native editor', () => {
  const dir = 'modules/push-office-native/android/src/main/java/expo/modules/pushoffice/';
  const activity = read(dir + 'QuickEntryActivity.kt');
  const form = read(dir + 'QuickEntryForm.kt');
  assert.match(form, /"음성 입력 시작", onVoice/);
  assert.match(form, /"음성 입력 중지"/);
  assert.match(activity, /"voice" -> editor\(true\)/);
  const entry = activity.slice(activity.indexOf('private fun editor('), activity.indexOf('private fun display('));
  assert.match(entry, /if \(voice\) status\.text=/);
  assert.doesNotMatch(entry, /beginSpeech\(|requestPermissions\(/);
  assert.match(activity, /SpeechRecognizer\.createOnDeviceSpeechRecognizer\(this\)/);
});

test('Calendar marks distinguish Google and local data', () => {
  const code = readFileSync(new URL('../app/(tabs)/calendar.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("google.linkedIds.has"), "google.linkedIds.has");
  assert.ok(code.includes("Array.from(kinds"), "Array.from(kinds");
  assert.ok(code.includes("selectedDotColor"), "selectedDotColor");
});

test('Local schedules retain their provenance', () => {
  const code = readFileSync(new URL('../app/(tabs)/calendar.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("sources[item.id"), "sources[item.id");
  assert.ok(code.includes("에서 정리"), "에서 정리");
  assert.ok(code.includes("기기 저장"), "기기 저장");
  assert.ok(code.includes("Google에 저장"), "Google에 저장");
});

test('Refresh reads local inbox only', () => {
  const code = readFileSync(new URL('../src/features/inbox/useInbox.ts', import.meta.url), 'utf8');
  assert.ok(code.includes("Inbox.snapshot()"), "Inbox.snapshot()");
  assert.ok(code.includes("Inbox.subscribe"), "Inbox.subscribe");
  assert.ok(!code.includes("fetch("), "!fetch(");
});

test('HOME-06 captures empty home and populated week views', () => {
  assert.match(capture, /screenshot\("01-home"/);
  assert.match(capture, /screenshot\("10-home-with-fixture"/);
  for (const name of ['22a-calendar-week-one', '22b-calendar-week-three']) {
    assert.ok(capture.includes(name), 'Missing calendar scenario ' + name);
    assert.ok(verify.includes(name + '.png'), 'Missing required image ' + name);
  }
  assert.match(capture, /if find\("일정 3건"\) is None:/);
  assert.match(capture, /adb\("shell", "pm", "clear", APP\)/);
  assert.match(capture, /Populated calendar fixture:/);
});
