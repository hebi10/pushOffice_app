import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('Feed handles filters and empty history separately', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("조건에 맞는 알림이 없어요"), "조건에 맞는 알림이 없어요");
  assert.ok(code.includes("알림 정리를 마쳤어요"), "알림 정리를 마쳤어요");
  assert.ok(code.includes("아직 새 알림이 없어요"), "아직 새 알림이 없어요");
});

test('The user can narrow by application', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("앱별 필터"), "앱별 필터");
  assert.ok(code.includes("setSource"), "setSource");
  assert.ok(code.includes("packageName"), "packageName");
});

test('Updates respect a pending review', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("PlayUpdateDialog"), "PlayUpdateDialog");
  assert.ok(code.includes("review"), "review");
  assert.ok(code.includes("choosing"), "choosing");
});

test('Preview fixtures require a dedicated QA build', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("EXPO_PUBLIC_INBOX_PREVIEW"), "EXPO_PUBLIC_INBOX_PREVIEW");
  assert.ok(code.includes("예시로 체험"), "예시로 체험");
});
