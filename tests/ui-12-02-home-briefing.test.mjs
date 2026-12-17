import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('Network briefings stay out of the inbox', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(!code.includes("useGenerateDigest"), "!useGenerateDigest");
  assert.ok(!code.includes("runForegroundRequest"), "!runForegroundRequest");
  assert.ok(!code.includes("external.mutate"), "!external.mutate");
  assert.ok(!code.includes("getAiStatus"), "!getAiStatus");
  assert.ok(code.includes("useInbox"), "useInbox");
});

test('Home does not pass the notification stream to network services', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(!code.includes("fetch("), "!fetch(");
  assert.ok(!code.includes("firebase"), "!firebase");
  assert.ok(!code.includes("googleapis"), "!googleapis");
  assert.ok(code.includes("NotificationCard"), "NotificationCard");
});

test('The new consent step discloses background access and opt-out effects', () => {
  const code = readFileSync(new URL('../src/features/inbox/InboxSettings.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("앱이 닫혀 있어도"), "앱이 닫혀 있어도");
  assert.ok(code.includes("동의하고 수집 시작"), "동의하고 수집 시작");
  assert.ok(code.includes("저장된 일정과 메모는 남아요"), "저장된 일정과 메모는 남아요");
});

test('Update notice and manual entry survive the redesign', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("PlayUpdateDialog"), "PlayUpdateDialog");
  assert.ok(code.includes("PushOfficeNative.openQuickEntry"), "PushOfficeNative.openQuickEntry");
  assert.ok(code.includes("앱별 필터"), "앱별 필터");
});
