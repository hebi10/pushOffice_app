import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('A stale model link goes to settings without requesting a model', () => {
  const code = readFileSync(new URL('../app/ai-models.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("Redirect"), "Redirect");
  assert.ok(code.includes("/(tabs)/settings"), "/(tabs)/settings");
  assert.ok(!code.includes("download"), "!download");
  assert.ok(!code.includes("useEffect"), "!useEffect");
});

test('Voice entry keeps explicit microphone controls without inference', () => {
  const dir = '../modules/push-office-native/android/src/main/java/expo/modules/pushoffice/';
  const activity = readFileSync(new URL(dir + 'QuickEntryActivity.kt', import.meta.url), 'utf8');
  const form = readFileSync(new URL(dir + 'QuickEntryForm.kt', import.meta.url), 'utf8');
  assert.match(form, /icon\(android\.R\.drawable\.ic_btn_speak_now, "음성 입력 시작", onVoice\)/);
  assert.match(form, /mic\.contentDescription = if \(active\) "음성 입력 중지" else "음성 입력 시작"/);
  assert.match(activity, /if \(recognizer == null\) beginSpeech\(\) else \{ stopSpeech\(\)/);
  assert.doesNotMatch(activity + form, /AiModelRunner|NanoClient/);
});

test('AI status is not queried from settings', () => {
  const code = readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8');
  assert.ok(!code.includes("getAiStatus"), "!getAiStatus");
  assert.ok(!code.includes("downloadAi"), "!downloadAi");
  assert.ok(!code.includes("ai-models"), "!ai-models");
  assert.ok(code.includes("InboxSettings"), "InboxSettings");
});
