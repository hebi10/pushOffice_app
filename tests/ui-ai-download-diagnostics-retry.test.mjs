import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const nano = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/NanoClient.kt');
const diagnostics = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/NanoDownloadDiagnostics.kt');

test('Gemini Nano download retains actual ML Kit failure code and never treats failure as success', () => {
  assert.match(nano, /DownloadStatus\.DownloadFailed/);
  assert.match(nano, /NanoDownloadDiagnostics\.from\(progress\.e\)/);
  assert.match(nano, /NanoDownloadDiagnostics\.from\(e\)\.asResult\(\)/);
  assert.match(nano, /NanoDownloadDiagnostics\.from\(e\)\.asResult\("기기 AI 상태 확인 오류"\)/);
  assert.match(nano, /"errorCode" to diagnostic\.code/);
  for (const code of ['AICORE_BINDING_601', 'AICORE_FEATURE_606', 'AICORE_NETWORK',
    'AICORE_FOREGROUND_REQUIRED', 'AICORE_DOWNLOAD_UNKNOWN', 'AICORE_NOT_READY']) {
    assert.ok(diagnostics.includes(code), code);
  }
  assert.doesNotMatch(diagnostics, /"message" to .*\.message/);
});

test('Model download callbacks are not registered by the bridge', () => {
  const code = readFileSync(new URL('../modules/push-office-native/android/src/main/java/expo/modules/pushoffice/PushOfficeNativeModule.kt', import.meta.url), 'utf8');
  assert.ok(!code.includes("aiDownloadProgress"), "!aiDownloadProgress");
  assert.ok(!code.includes("downloadAiModel"), "!downloadAiModel");
  assert.ok(code.includes("schedulesChanged"), "schedulesChanged");
});

test('Widget recovery does not depend on model status', () => {
  const code = readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("retryScheduleSync"), "retryScheduleSync");
  assert.ok(code.includes("result.alarmsReady"), "result.alarmsReady");
  assert.ok(code.includes("result.widgetsReady"), "result.widgetsReady");
  assert.ok(!code.includes("getAiStatus"), "!getAiStatus");
});
