import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const folder = 'modules/push-office-native/android/src/main/java/expo/modules/pushoffice/';
const native = source(folder + 'QuickEntryActivity.kt');
const form = source(folder + 'QuickEntryForm.kt');
const draft = source(folder + 'QuickEntryDraft.kt');
const capture = source('tools/ui/capture_android.py');
const verify = source('tools/ui/verify_captures.py');
const section = (a, b) => {
  const start = native.indexOf(a);
  const end = native.indexOf(b, start + 1);
  assert.ok(start >= 0 && end > start, 'Missing section ' + a);
  return native.slice(start, end);
};

test('precision stage 5 enlarges bounded chooser artwork and primary/secondary choices', () => {
  const chooser = section('private fun chooser()', 'private fun emptyEntry(');
  assert.match(chooser, /Gravity\.BOTTOM or Gravity\.CENTER_HORIZONTAL/);
  assert.match(chooser, /val maxHeight=/);
  assert.match(chooser, /dp\(140\),dp\(106\)/);
  assert.match(chooser, /minimumHeight=dp\(72\)/);
  assert.match(chooser, /quick_entry_text_accessibility/);
  assert.match(chooser, /quick_entry_voice_accessibility/);
  assert.match(chooser, /quick_entry_close/);
  assert.match(chooser, /root\.addView\(ImageView\(this\)/);
  assert.match(chooser, /R\.drawable\.quick_entry_mono/);
});

test('precision stage 5 keeps a single title field, immediate recognition and optional microphone in the full-screen editor', () => {
  const editor = section('private fun editor(voice: Boolean)', 'private fun closeEditor()');
  assert.match(editor, /display\(entry, !voice\)/);
  assert.match(editor, /if \(voice\) status\.text=/);
  assert.doesNotMatch(editor, /if \(voice\) beginSpeech\(/);
  assert.match(editor, /form\.install\(focus\)/);
  assert.match(form, /host\.setContentView\(frame\)/);
  assert.match(form, /if \(focus\) \{\s*transcript\.requestFocus\(\)/);
  assert.match(form, /title\.addView\(transcript, fill\(\)\)\s+title\.addView\(mic, square\(\)\)/);
  assert.match(form, /body\.addView\(title\)\s+body\.addView\(recognition,/);
  assert.match(form, /draft\.input\(it, ZonedDateTime\.now\(zone\)\)\s+update\(\)/);
  assert.match(form, /draft\.recognized -> "자동 인식/);
  assert.match(draft, /ScheduleParser\.parse\(text, reference, date\)/);
  assert.doesNotMatch(form, /음성 도구 펼치기|기기 AI로 해석|내용 확인|입력으로 돌아가기/);
});

test('precision stage 5 keeps compact editor controls, protected local save and explicit confirmation of overlaps', () => {
  const save = section('private fun save()', 'private fun showBrandedDialog(');
  for (const name of ['일정 제목', '장소', '회의 링크 (HTTPS)', '메모']) {
    assert.ok(form.includes('input("' + name + '"'), 'Missing editable field ' + name);
  }
  assert.match(form, /minimumHeight = dp\(48\)/);
  assert.match(form, /DatePickerDialog\(/);
  assert.match(form, /TimePickerDialog\(/);
  assert.match(form, /option\("반복", repeatChoice\)/);
  assert.match(form, /draft\.pickRepeat\(repeats\[position\]\)/);
  assert.match(form, /startTime\.show\(!draft\.allDay\)\s+endTime\.show\(!draft\.allDay\)/);
  assert.match(form, /extraFields\.show\(state\.expanded\)/);
  assert.match(save, /val formZone = form\.zone/);
  assert.match(save, /ScheduleTime\.validate\(draft,now\)/);
  assert.match(save, /ScheduleSerial\.withLock/);
  assert.match(save, /it\.get\(original\.id\) \}==original/);
  assert.match(save, /ScheduleRuntime\.save\(this,draft\)/);
  assert.match(save, /ScheduleConflicts\.find\(draft, it\.all\(\), now, formZone\)/);
  assert.match(save, /if \(overlaps\.isEmpty\(\)\) persistDraft\(\)/);
  assert.match(save, /setPositiveButton\("그대로 저장"\) \{ _, _ -> persistDraft\(\) \}/);
  assert.match(save, /setOnCancelListener \{ saving\s*=\s*false \}/);
});

test('precision stage 5 keeps voice opt-in and native AI cancellation', () => {
  const speech = section('private fun beginSpeech()', 'private fun applySpeech(');
  assert.match(speech, /SpeechRecognizer\.createOnDeviceSpeechRecognizer/);
  assert.match(speech, /Manifest\.permission\.RECORD_AUDIO/);
  assert.match(native, /session\.inputChanged\(\); cancelModel\(\)/);
  assert.match(native, /override fun onPause\(\) \{ session\.pause\(\); stopSpeech\(\); cancelModel\(\); super\.onPause\(\) \}/);
  assert.match(native, /"dark" -> true\s+"light" -> false/);
  assert.match(native, /setTheme\(if \(isDark\) R\.style\.PushOfficeEntryDark else R\.style\.PushOfficeEntryLight\)/);
});

test('precision stage 5 verifies real primary save actions on normal and compact screens', () => {
  for (const name of ['07b-native-confirmation-actions', '17b-compact-confirmation-actions']) {
    assert.ok(capture.includes(name), 'No screenshot recorded: ' + name);
    assert.ok(verify.includes(name + '.png'), 'Missing required screenshot: ' + name);
  }
  assert.match(capture, /reveal_native_extras\(\)\s+screenshot\("07b-native-confirmation-actions"/);
  assert.match(capture, /reveal_native_extras\(compact=True\)\s+screenshot\("17b-compact-confirmation-actions"/);
  assert.match(capture, /if compact or not native_extras_visible\(root, APP\):\s+scroll_native_confirmation\(root\)/);
  assert.match(capture, /if not native_extras_visible\(root, APP\):\s+raise RuntimeError/);
  assert.match(capture, /if find\("일정 저장"\) is None or find\("일정 입력 닫기"\) is None:\s+raise RuntimeError/);
  for (const name of ['05-quick-entry', '05a-voice-editor', '07-native-save-preview', '09-native-time-picker', '11-quick-entry-dark', '16-compact-editor']) {
    assert.ok(capture.includes(name));
  }
});
