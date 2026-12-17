import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('No model runtime dependencies are shipped', () => {
  const code = readFileSync(new URL('../modules/push-office-native/android/build.gradle', import.meta.url), 'utf8');
  assert.doesNotMatch(code, /^\s*(?:implementation|releaseImplementation|api) ['"]com\.google\.(?:mlkit:genai-prompt|ai\.edge\.litertlm)/m);
  assert.match(code, /if \(modelProbe\) \{\s*debugImplementation 'com\.google\.mlkit:genai-prompt/);
  assert.ok(code.includes("if (!modelProbe || !name.contains('Debug'))"));
  assert.ok(code.includes("**/NanoClient.kt"), "**/NanoClient.kt");
  assert.ok(code.includes("**/AiModelRunner.kt"), "**/AiModelRunner.kt");
});

test('Native bridge has no model operation', () => {
  const code = readFileSync(new URL('../modules/push-office-native/android/src/main/java/expo/modules/pushoffice/PushOfficeNativeModule.kt', import.meta.url), 'utf8');
  assert.ok(!code.includes("generateBriefing"), "!generateBriefing");
  assert.ok(!code.includes("AiModel"), "!AiModel");
  assert.ok(!code.includes("NanoClient"), "!NanoClient");
  assert.ok(!code.includes("refineNotificationSuggestion"), "!refineNotificationSuggestion");
  assert.ok(code.includes("openQuickEntry"), "openQuickEntry");
});

test('JS bridge exposes no model controls', () => {
  const code = readFileSync(new URL('../modules/push-office-native/index.ts', import.meta.url), 'utf8');
  assert.ok(!code.includes("getAiStatus"), "!getAiStatus");
  assert.ok(!code.includes("downloadAiModel"), "!downloadAiModel");
  assert.ok(!code.includes("testAiModel"), "!testAiModel");
  assert.ok(!code.includes("generateBriefing"), "!generateBriefing");
  assert.ok(code.includes("openVoiceQuickEntry"), "openVoiceQuickEntry");
});

test('The legacy digest link stays offline', () => {
  const code = readFileSync(new URL('../app/(tabs)/briefing.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("Redirect"), "Redirect");
  assert.ok(code.includes("/(tabs)/calendar"), "/(tabs)/calendar");
  assert.ok(!code.includes("mutate"), "!mutate");
  assert.ok(!code.includes("useDateDigest"), "!useDateDigest");
});

test('The legacy conversation link routes to the app archive', () => {
  const code = readFileSync(new URL('../app/(tabs)/chatHistory.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("Redirect"), "Redirect");
  assert.ok(code.includes("/(tabs)/apps"), "/(tabs)/apps");
  assert.ok(!code.includes("firestore"), "!firestore");
});
