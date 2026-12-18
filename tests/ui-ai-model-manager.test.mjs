import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const manager = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/AiModelDownloadStore.kt');
const runner = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/AiModelRunner.kt');

test('Legacy model downloads are excluded from Kotlin compilation', () => {
  const code = readFileSync(new URL('../modules/push-office-native/android/build.gradle', import.meta.url), 'utf8');
  assert.ok(code.includes("**/AiModelDownloadStore.kt"), "**/AiModelDownloadStore.kt");
  assert.ok(code.includes("**/AiModelAndroidRealInferenceTest.kt"), "**/AiModelAndroidRealInferenceTest.kt");
  assert.ok(code.includes("**/AiModelsEmulatorProbeTest.kt"), "**/AiModelsEmulatorProbeTest.kt");
});

test('model downloads are explicit, verified and app-owned, with delete and recovery', () => {
  for (const phrase of [
    'setAllowedOverMetered(false)', 'setDestinationInExternalFilesDir',
    'X-Linked-Etag', 'X-Linked-Size', 'AiModelIntegrity.matches',
    'expectedSize(ctx, model.id)', 'remote.sha',
    'StatFs(folder.path).availableBytes', 'operations.withLock',
    'expectedSha(ctx, model.id)', 'downloadId(ctx, id)',
    'DownloadManager.STATUS_SUCCESSFUL', 'DownloadManager.STATUS_FAILED',
    'setNotificationVisibility', 'getExternalFilesDir(null)',
    'prefs(ctx).edit().putString(SELECTED,id).commit()',
  ]) assert.ok(manager.includes(phrase), phrase);
  assert.match(manager, /fun installedFile\(ctx: Context, model: AiModelDefinition\)/);
  assert.match(manager, /suspend fun remove\(ctx: Context, id: String\)/);
  assert.doesNotMatch(manager, /https?:\/\/[^"]*\.apk|Downloads\/public/);
});

test('Quick entry uses the local parser without an AI fallback', () => {
  const dir = 'modules/push-office-native/android/src/main/java/expo/modules/pushoffice/';
  const activity = read(dir + 'QuickEntryActivity.kt');
  const form = read(dir + 'QuickEntryForm.kt');
  const draft = read(dir + 'QuickEntryDraft.kt');
  assert.match(form, /draft\.input\(it, ZonedDateTime\.now\(zone\)\)/);
  assert.match(draft, /ScheduleParser\.parse\(/);
  assert.doesNotMatch(activity + form + draft, /NanoClient|AiModelRunner/);
  assert.doesNotMatch(form + draft, /ScheduleRuntime\.save/);
  assert.match(activity, /ScheduleRuntime\.save\(this,draft\)/);
});

test('Consent settings contain no model actions', () => {
  const code = readFileSync(new URL('../src/features/inbox/InboxSettings.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("민감정보 항상 차단"), "민감정보 항상 차단");
  assert.ok(!code.includes("downloadAiModel"), "!downloadAiModel");
  assert.ok(!code.includes("selectAiModel"), "!selectAiModel");
});

test('No cloud or on-device inference in the calendar UI', () => {
  const code = readFileSync(new URL('../app/(tabs)/calendar.tsx', import.meta.url), 'utf8');
  assert.ok(!code.includes("AiModel"), "!AiModel");
  assert.ok(!code.includes("generateBriefing"), "!generateBriefing");
  assert.ok(code.includes("openQuickEntryForDate(selected)"), "openQuickEntryForDate(selected)");
});

test('AI model responses accept null error but reject hallucinated dates and damaged installed files', () => {
  const nano = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/NanoClient.kt');
  const time = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/AiScheduleTime.kt');
  assert.match(runner, /error == JSONObject\.NULL/);
  assert.match(nano, /error == JSONObject\.NULL/);
  assert.match(time, /require\(ground\.error == null && ground\.start != null/);
  assert.match(time, /getValidOffsets\(localDateTime\)/);
  assert.match(manager, /verifyLocked\(ctx, model, listOnly = true\) != null -> mapOf\("state" to "installed"\)/);
  assert.match(manager, /if \(listOnly && statusCache\.fresh/);
  assert.match(manager, /val file = verifyLocked\(ctx, model\)/);
  assert.doesNotMatch(manager, /else if \(available\(ctx,model\)\) "installed"/);
});

test('Android inference QA separates generated text from schedule accuracy and saved-data safety', () => {
  const verifier = read('tools/ci/verify_android_ai_real_report.py');
  const nativeQa = read('modules/push-office-native/android/src/androidTest/java/expo/modules/pushoffice/AiModelAndroidRealInferenceTest.kt');
  assert.match(verifier, /not report\.get\("koreanSchedulePassed"\)/);
  assert.match(verifier, /not report\.get\("noScheduleSavedByTest"\)/);
  assert.match(verifier, /not report\.get\("notificationCandidatePolicyPassed"\)/);
  assert.match(nativeQa, /sampleScheduleRawPreview/);
  assert.match(nativeQa, /localBriefingPassed/);
  assert.match(nativeQa, /ScheduleStore\(context\)\.use/);
  assert.match(runner, /onRawSchedule\?\.invoke\(raw\)/);
  assert.match(runner, /Copy these verified values EXACTLY/);
});

test('LiteRT model output stays bounded and accepts vetted localized JSON keys', () => {
  const nano = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/NanoClient.kt');
  const androidQa = read('modules/push-office-native/android/src/androidTest/java/expo/modules/pushoffice/AiModelAndroidRealInferenceTest.kt');
  assert.match(runner, /ConversationConfig\(/);
  assert.match(runner, /maxOutputToken = maxOutputTokens/);
  assert.match(runner, /ThinkingConfig\(enableThinking = false, thinkingTokenBudget = 0\)/);
  assert.match(runner, /AiModelFields\.text\(data, "title", "제목", "eventTitle"\)/);
  assert.match(nano, /AiModelFields\.text\(obj, "title", "제목", "eventTitle"\)/);
  assert.match(runner, /AiModelFields\.text\(response, "briefing", "요약", "summary"\)/);
  assert.match(androidQa, /sampleBriefingRawPreview/);
});
