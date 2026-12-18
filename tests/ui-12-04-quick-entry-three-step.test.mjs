import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const source = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/QuickEntryActivity.kt');
const native = read('modules/push-office-native/android/src/androidTest/java/expo/modules/pushoffice/QuickEntryActivityUiTest.kt');
const capture = read('tools/ui/capture_android.py');
const verify = read('tools/ui/verify_captures.py');

const form = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/QuickEntryForm.kt');

test('UI-12-04 calendar and app open a full screen entry with a single explicit save path', () => {
  assert.doesNotMatch(source, /stepHint\(|입력으로 돌아가기|저장 전 확인/);
  assert.match(source, /WindowCompat.setDecorFitsSystemWindows\(window, false\)/);
  assert.match(source, /SOFT_INPUT_ADJUST_RESIZE/);
  assert.match(form, /action\("저장".*onSave/);
  assert.match(form, /action\("일정 저장".*onSave/);
  assert.match(form, /draft.input\(/);
  assert.match(source, /quick_entry_text_accessibility/);
  assert.match(source, /quick_entry_voice_accessibility/);
});

test('UI-12-04 keyboard controls and bottom save cannot overlap', () => {
  assert.match(form, /WindowInsetsCompat.Type.ime\(\)/);
  assert.match(form, /quickBar.show\(ime\)/);
  assert.match(form, /footer.show\(!ime\)/);
  for (const label of ['종일','오전 10시','오후 2시','반복','키보드 내리기']) assert.ok(form.includes(label));
  assert.match(form, /LinearLayout.LayoutParams\(-1, 0, 1f\)/);
  assert.match(native, /scenario.recreate\(\)/);
});

test('UI-12-04 preserves unsaved input, asks for missing time and guards writes', () => {
  assert.match(source, /onSaveInstanceState/);
  assert.match(source, /form.pickTime\(false\)/);
  assert.match(source, /if \(saving\) return/);
  assert.match(source, /ScheduleSerial.withLock/);
  assert.match(source, /ScheduleRuntime.save\(this,draft\)/);
  assert.match(source, /saving=false/);
  assert.match(form, /시간 선택 필요/);
  assert.match(form, /setOnCheckedChangeListener/);
});

test('UI-12-04 requires explicit on-device recording and retains Android capture coverage', () => {
  assert.match(form, /음성 입력 시작/);
  assert.doesNotMatch(form, /음성 도구 펼치기/);
  assert.match(source, /if\(checkSelfPermission\(Manifest.permission.RECORD_AUDIO\)!=PackageManager.PERMISSION_GRANTED\)/);
  assert.match(source, /SpeechRecognizer\.createOnDeviceSpeechRecognizer\(this\)/);
  for (const filename of [
    '05-quick-entry.png',
    '06-native-editor.png',
    '07b-native-confirmation-actions.png',
    '17b-compact-confirmation-actions.png',
    '17c-compact-confirmation-keyboard.png',
    '20f-large-font-confirmation.png',
  ]) {
    assert.ok(verify.includes(filename), 'Expected existing screenshot: ' + filename);
  }
  assert.ok(capture.includes('screenshot("05-quick-entry"'));
  assert.ok(capture.includes('screenshot("06-native-editor"'));
  assert.ok(capture.includes('screenshot("07b-native-confirmation-actions"'));
  assert.match(form, /"none", "daily", "weekly", "monthly", "yearly"/);
});
