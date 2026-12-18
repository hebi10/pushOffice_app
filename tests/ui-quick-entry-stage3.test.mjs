import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = file => readFileSync(new URL('../modules/push-office-native/android/src/main/java/expo/modules/pushoffice/' + file, import.meta.url), 'utf8');
const native = source('QuickEntryActivity.kt');
const form = source('QuickEntryForm.kt');
const draft = source('QuickEntryDraft.kt');
const capture = readFileSync(new URL('../tools/ui/capture_android.py', import.meta.url), 'utf8');

const slice = (from, to) => {
  const a = native.indexOf(from);
  const b = native.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, `Could not locate section ${from} → ${to}`);
  return native.slice(a, b);
};

test('PO-UI-03 chooser is a bounded accessible bottom sheet with both input options and explicit close', () => {
  const chooser = slice('private fun chooser()', 'private fun emptyEntry(');
  assert.match(chooser, /Gravity\.BOTTOM or Gravity\.CENTER_HORIZONTAL/);
  assert.match(chooser, /val maxHeight=/);
  assert.match(chooser, /maxHeight\)/);
  assert.match(chooser, /quick_entry_text_accessibility/);
  assert.match(chooser, /quick_entry_voice_accessibility/);
  assert.match(chooser, /quick_entry_close/);
  assert.match(chooser, /android\.R\.drawable\.ic_menu_edit/);
  assert.match(chooser, /android\.R\.drawable\.ic_btn_speak_now/);
  assert.match(chooser, /contentDescription=getString\(description\)/);
});

test('PO-UI-03 opens one resizable full-screen form for text, calendar and voice without automatic recording', () => {
  const editor = slice('private fun editor(voice: Boolean)', 'private fun closeEditor()');
  assert.match(native, /if \(calendarDate != null\) editor\(false\) else chooser\(\)/);
  assert.match(native, /SOFT_INPUT_ADJUST_RESIZE/);
  assert.match(editor, /session\.enterEditor\(\)/);
  assert.match(editor, /display\(entry, !voice\)/);
  assert.match(editor, /if \(voice\) status\.text=/);
  assert.doesNotMatch(editor, /if\s*\(voice\)\s*beginSpeech\(/);
  assert.match(form, /scroll = ScrollView\(host\)/);
  assert.match(form, /"일정 입력 닫기", onExit/);
  assert.match(form, /"저장", true, onSave/);
  assert.match(form, /"일정 저장", true, onSave/);
  assert.doesNotMatch(form, /내용 확인|입력으로 돌아가기|기기 AI로 해석/);
});

test('PO-UI-03 groups editable scheduling details and compares the selected change before saving', () => {
  const change = slice('private fun shift(', 'private fun save()');
  assert.match(change, /next\.guidance = "변경 전 · " \+ before\.format\(FORMAT\)[\s\S]*?변경 후 · " \+ after\.format\(FORMAT\)/);
  assert.match(change, /next\.input = record\.title/);
  assert.match(form, /if \(state\.guidance\.isNotBlank\(\)\) body\.addView\(label\(state\.guidance/);
  assert.match(form, /"일정 추가" else "일정 변경"/);
  assert.match(form, /input\("일정 제목", state\.input/);
  assert.match(form, /DatePickerDialog\(/);
  assert.match(form, /TimePickerDialog\(/);
  assert.match(form, /spinner\("반복 설정", repeatLabels, repeats\.indexOf\(draft\.repeatType\)\)/);
  assert.match(form, /option\("카테고리", categoryChoice\)[\s\S]*?option\("반복", repeatChoice\)[\s\S]*?option\("알림", reminderSummary\)/);
  assert.match(form, /selected\.size < ScheduleReminders\.MAX_COUNT/);
  assert.match(form, /listOf\(state\.location, state\.meeting, state\.notes\)\.any \{ it\.isNotEmpty\(\) \}/);
});

test('PO-UI-03 change target and save preserve the original anchor, recurrence, cancellation and stale edit checks', () => {
  const choose = slice('private fun shift(', 'private fun save()');
  const save = slice('private fun save()', 'private fun showBrandedDialog(');
  assert.match(choose, /ScheduleParser\.targets/);
  assert.match(choose, /showBrandedDialog\("변경할 일정을 선택해 주세요", null, choices, "취소"\)/);
  assert.match(choose, /atZone\(eventZone\(record\)\)/);
  assert.match(choose, /next\.draft\.seed\(record\.title, after, end, false, record\.repeatType, preserveOpenEnd = true\)/);
  assert.match(choose, /next\.originalRevision = record\.updatedAt/);
  assert.match(native, /latest\.updatedAt != restored\.originalRevision/);
  assert.match(native, /setNegativeButton\("계속 작성", null\)/);
  assert.match(draft, /end == null && preserveOpenEnd -> null/);
  assert.match(save, /val formZone = form\.zone/);
  assert.match(save, /val base = original \?: ScheduleRecord\(/);
  assert.match(save, /val draft = base\.copy\(/);
  assert.match(save, /repeatType = model\.repeatType/);
  assert.match(save, /ScheduleTime\.validate\(draft,now\)/);
  assert.match(save, /ScheduleSerial\.withLock/);
  assert.match(save, /it\.get\(original\.id\) \}==original/);
  assert.match(save, /ScheduleRuntime\.save\(this,draft\)/);
});

test('PO-UI-03 speech remains opt-in on device and cancels on background', () => {
  const speech = slice('private fun beginSpeech()', 'private fun applySpeech(');
  const teardown = native.slice(native.indexOf('private fun cancelModel()'));
  assert.match(speech, /checkSelfPermission\(Manifest\.permission\.RECORD_AUDIO\)/);
  assert.match(speech, /SpeechRecognizer\.isOnDeviceRecognitionAvailable\(this\)/);
  assert.match(speech, /SpeechRecognizer\.createOnDeviceSpeechRecognizer/);
  assert.match(speech, /showBrandedDialog\(/);
  assert.match(teardown, /override fun onPause\(\) \{ session\.pause\(\); stopSpeech\(\); cancelModel\(\); super\.onPause\(\) \}/);
});

test('PO-UI-03 emulator capture includes voice, compact and dark-mode states', () => {
  assert.match(capture, /05a-voice-editor/);
  assert.match(capture, /15-compact-chooser/);
  assert.match(capture, /16-compact-editor/);
  assert.match(capture, /17-compact-confirmation/);
  assert.match(capture, /assert_dark_surface\("11-quick-entry-dark"/);
});
