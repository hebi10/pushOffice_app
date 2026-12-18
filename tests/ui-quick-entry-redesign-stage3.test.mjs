import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const folder = 'modules/push-office-native/android/src/main/java/expo/modules/pushoffice/';
const native = read(folder + 'QuickEntryActivity.kt');
const form = read(folder + 'QuickEntryForm.kt');
const draft = read(folder + 'QuickEntryDraft.kt');
const capture = read('tools/ui/capture_android.py');
const verify = read('tools/ui/verify_captures.py');

test('stage 3 uses the inline microphone without model inference or automatic recording', () => {
  assert.match(form, /mic = icon\(android\.R\.drawable\.ic_btn_speak_now, "음성 입력 시작", onVoice\)/);
  assert.match(form, /title\.addView\(mic, square\(\)\)/);
  assert.match(form, /mic\.contentDescription = if \(active\) "음성 입력 중지" else "음성 입력 시작"/);
  assert.match(native, /if \(recognizer == null\) beginSpeech\(\) else \{ stopSpeech\(\)/);
  assert.doesNotMatch(native, /session\.startModel/);
  assert.doesNotMatch(native, /if\s*\(voice\)\s*beginSpeech\(/);
  assert.doesNotMatch(form, /음성 도구 펼치기/);
});

test('stage 3 updates a Korean preview and preserves picked values and time zone across live parsing', () => {
  assert.match(form, /DateTimeFormatter\.ofPattern\("M월 d일 \(E\)", Locale\.KOREAN\)/);
  assert.match(form, /draft\.input\(it, ZonedDateTime\.now\(zone\)\)\s+update\(\)/);
  assert.match(form, /draft\.recognized -> "자동 인식 · " \+ startText/);
  assert.match(form, /val zone = ZoneId\.of\(state\.zoneId\)/);
  assert.match(draft, /date = pickedDate \?: start\?\.toLocalDate\(\) \?: terms\.date \?: fallback/);
  assert.match(draft, /time = pickedTime \?: start\?\.toLocalTime\(\)/);
  assert.match(draft, /repeatType = pickedRepeat \?: terms\.repeat/);
  assert.match(draft, /endDate\.plusDays\(1\)\.atStartOfDay\(zone\)/);
  assert.match(draft, /end == null \|\| end\.isAfter\(start\)/);
  assert.match(native, /model\.bounds\(formZone\)/);
  assert.match(native, /ScheduleSerial\.withLock/);
  assert.match(native, /ScheduleRuntime\.save\(this,draft\)/);
});

test('stage 3 switches between a single save footer and IME tools and requires real error and filled captures', () => {
  assert.match(form, /quickBar\.show\(ime\)\s+footer\.show\(!ime\)/);
  assert.match(form, /compact = ime && transcript\.hasFocus\(\)/);
  assert.match(form, /extras\.show\(!compact\)/);
  assert.match(form, /quickBar\.addView\(viewport, fill\(\)\)/);
  assert.match(form, /"키보드 내리기"\) \{ hideKeyboard\(\) \}/);
  assert.match(form, /action\("종일"\) \{ allDay\.toggle\(\) \}/);
  assert.match(form, /action\("오전 10시"\) \{ chooseTime\(LocalTime\.of\(10, 0\)\)/);
  assert.match(form, /action\("오후 2시"\) \{ chooseTime\(LocalTime\.of\(14, 0\)\)/);
  assert.match(form, /action\("반복"\)[\s\S]*?draft\.pickRepeat\(repeats\[index\]\)/);
  for (const name of ['07c-native-confirmation-populated', '07d-native-confirmation-invalid']) {
    assert.ok(capture.includes(name), name + ' not captured');
    assert.ok(verify.includes(name + '.png'), name + ' not required');
  }
});

test('stage 5 clears stale native errors on text, date and time changes before rendering the next state', () => {
  assert.match(form, /override fun onTextChanged\([^)]*\) \{\s*state\.dirty = true\s*this@QuickEntryForm\.error\.show\(false\)\s*change\(/);
  assert.match(form, /fun changed\(\) \{ state\.dirty = true; error\.show\(false\); update\(\) \}/);
  assert.match(form, /draft\.pickDate\(chosen\)\s*\}\s*changed\(\)/);
  assert.match(form, /draft\.pickTime\(time\)\s*changed\(\)/);
  assert.match(form, /draft\.pickEndTime\(selected\); changed\(\)/);
  assert.match(draft, /error = null[\s\S]*?ScheduleParser\.parse/);
});
