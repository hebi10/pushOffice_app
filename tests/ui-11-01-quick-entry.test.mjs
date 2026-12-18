import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const native = 'modules/push-office-native/android/src/main/java/expo/modules/pushoffice/';
const source = read(native + 'QuickEntryActivity.kt');
const form = read(native + 'QuickEntryForm.kt');
const draft = read(native + 'QuickEntryDraft.kt');
const capture = read('tools/ui/capture_android.py');
const verify = read('tools/ui/verify_captures.py');
const screenshots = read('.github/workflows/ui-screenshots.yml');

test('UI-11-01 keeps the save header and keyboard actions outside the resizing scroll body', () => {
  assert.match(source, /setSoftInputMode\(WindowManager\.LayoutParams\.SOFT_INPUT_ADJUST_RESIZE\)/);
  assert.match(source, /window\.setLayout\(WindowManager\.LayoutParams\.MATCH_PARENT, WindowManager\.LayoutParams\.MATCH_PARENT\)/);
  assert.match(form, /scroll\.addView\(body\)/);
  assert.match(form, /content\.addView\(scroll,/);
  assert.match(form, /frame\.addView\(header,[\s\S]*?frame\.addView\(content, LinearLayout\.LayoutParams\(-1, 0, 1f\)\)[\s\S]*?frame\.addView\(quickBar,[\s\S]*?frame\.addView\(footer,/);
  assert.match(form, /layoutForKeyboard\(insets\.isVisible\(WindowInsetsCompat\.Type\.ime\(\)\)\)/);
  assert.match(form, /maxOf\(system\.bottom, keyboard\.bottom\)/);
  assert.match(form, /quickBar\.show\(ime\)\s+footer\.show\(!ime\)/);
  assert.match(form, /header\.addView\(action\("저장", true, onSave\)/);
  assert.match(form, /val save = action\("일정 저장", true, onSave\)\s+footer\.addView\(save,/);
  assert.doesNotMatch(form, /입력으로 돌아가기|내용 확인/);
});

test('UI-11-01 exposes localized date and time pickers for both bounds and directs missing times to the picker', () => {
  assert.match(form, /ofPattern\("M월 d일 \(E\)", Locale\.KOREAN\)/);
  assert.match(form, /ofPattern\("a h:mm", Locale\.KOREAN\)/);
  assert.match(form, /저장 기준 시간대 · " \+ zone\.id/);
  for (const [field, picker, end] of [
    ['startDate', 'pickDate', false], ['startTime', 'pickTime', false],
    ['endDate', 'pickDate', true], ['endTime', 'pickTime', true],
  ]) assert.ok(form.includes(field + ' = action("") { ' + picker + '(' + end + ') }'), field);
  assert.match(form, /DatePickerDialog\(host,/);
  assert.match(form, /TimePickerDialog\(host,/);
  assert.match(form, /startTime\.text = clock\?\.format\(timeFormat\) \?: "시간 선택 필요"/);
  assert.match(source, /!model\.allDay && model\.time == null\) \{ form\.pickTime\(false\); return \}/);
  assert.match(draft, /ScheduleLanguage\.strictStart\(date, requireNotNull\(time\)/);
});

test('UI-11-01 preserves serial persistence, original recurrence anchor and explicit save', () => {
  const save = source.slice(source.indexOf('private fun save()'), source.indexOf('private fun showBrandedDialog('));
  assert.match(source, /QuickEntryForm\(this, entry, ::closeEditor, ::save,/);
  assert.match(source, /private var saving\s*=\s*false/);
  assert.match(save, /if \(saving\) return[\s\S]*?saving\s*=\s*true[\s\S]*?model\.bounds\(formZone\)/);
  assert.match(save, /val base = original \?: ScheduleRecord\([\s\S]*?anchorZone = formZone\.id\)/);
  assert.match(save, /val draft = base\.copy\([\s\S]*?repeatType = model\.repeatType/);
  assert.match(save, /ScheduleTime\.validate\(draft,now\)[\s\S]*?ScheduleSerial\.withLock[\s\S]*?it\.get\(original\.id\) \}==original[\s\S]*?ScheduleRuntime\.save\(this,draft\)/);
  assert.match(save, /catch\s*\(e: Exception\) \{\s*saving\s*=\s*false\s*form\.report\(/);
  assert.match(form, /fun report\(message: String\) \{\s*error\.text = message\s*error\.show\(true\)/);
  assert.doesNotMatch(form + draft, /ScheduleRuntime\.save\(/);
});

test('UI-11-01 captures normal, compact keyboard and large-font confirmation with Seoul timezone', () => {
  for (const file of [
    '07b-native-confirmation-actions.png',
    '17b-compact-confirmation-actions.png',
    '17c-compact-confirmation-keyboard.png',
    '20f-large-font-confirmation.png',
  ]) assert.ok(verify.includes(file), 'Missing required screenshot: ' + file);
  assert.match(capture, /require_screen\("시간 선택 필요"\)[\s\S]*?tap\("일정 저장"\)\s+screenshot\("07d-native-confirmation-invalid"/);
  assert.match(capture, /tap\("시작 날짜"\)\s+screenshot\("08-native-date-picker"/);
  assert.match(capture, /tap\("시작 시간 선택 필요"\)\s+screenshot\("09-native-time-picker"/);
  assert.match(capture, /if find\("일정 저장"\) is not None or exact_clickable_center\(ui_tree\(\), "저장", APP\) is None:/);
  assert.match(capture, /EMULATOR_TIMEZONE/);
  assert.match(capture, /EMULATOR_UTC_OFFSET/);
  assert.match(verify, /Android capture timezone must be Asia\/Seoul/);
  assert.match(screenshots, /-timezone Asia\/Seoul/);
});
