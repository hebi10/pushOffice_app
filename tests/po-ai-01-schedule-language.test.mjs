import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = 'modules/push-office-native/android/src/main/java/expo/modules/pushoffice/';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('PO-AI-01 shares production grammar, fails closed and retains explicit review', () => {
  const parser = read(root + 'ScheduleParser.kt');
  const policy = read(root + 'NotificationIntentPolicy.kt');
  const entry = read(root + 'QuickEntryActivity.kt');
  const draft = read(root + 'QuickEntryDraft.kt');
  const form = read(root + 'QuickEntryForm.kt');
  const runner = read(root + 'AiModelRunner.kt');
  const nano = read(root + 'NanoClient.kt');
  const time = read(root + 'AiScheduleTime.kt');
  assert.match(parser, /dates\.size > 1 \|\| times\.size > 1/);
  assert.match(parser, /ScheduleLanguage\.hasDate\(titlePart\)/);
  assert.match(parser, /ScheduleLanguage\.resolveTime\(time\)/);
  assert.match(policy, /ScheduleLanguage\.isChange\(combined\)/);
  assert.match(policy, /ScheduleParser\.parse\(source, now\)/);
  assert.doesNotMatch(entry + draft + form, /AiModelRunner|NanoClient/);
  assert.match(parser, /if \(ScheduleLanguage\.isChange\(source\)\) return ParsedSchedule\(error=[\s\S]*onTerms\?\.invoke/);
  assert.match(draft, /val parsed = ScheduleParser\.parse\(text, reference, date\) \{ pending = it \}/);
  assert.match(draft, /if \(terms == null\) \{\s+error = parsed\.error/);
  assert.match(draft, /error\?\.let \{ throw IllegalArgumentException\(it\) \}/);
  assert.match(entry, /model\.shiftMinutes\?\.let \{ shift\(entry, it\); return \}/);
  assert.match(entry, /showBrandedDialog\("변경할 일정을 선택해 주세요"/);
  assert.match(entry, /model\.bounds\(formZone\)[\s\S]*ScheduleTime\.validate\(draft,now\)/);
  assert.match(entry, /ScheduleRuntime\.save\(this,draft\)/);
  assert.match(runner, /ground\.error == null && ground\.start != null && ground\.shiftMinutes == null/);
  assert.match(nano, /ground\.error == null && ground\.start != null && ground\.shiftMinutes == null/);
  assert.match(time, /start\.toInstant\(\) == ground\.start\.toInstant\(\)/);
  assert.doesNotMatch(policy, /ScheduleRuntime\.save|ScheduleRuntime\.delete|AiModelRunner\.parse/);
});
