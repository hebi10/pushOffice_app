import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

const intro = read('src/components/ui/ScreenIntro.tsx');
const tokens = read('src/lib/designTokens.ts');
const shared = read('src/components/AssistantUI.tsx');

test('Five ordered tabs retain the app header', () => {
  const code = readFileSync(new URL('../app/(tabs)/_layout.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("<AppBrandHeader"), "<AppBrandHeader");
  assert.ok(code.includes("borderTopWidth: 1"), "borderTopWidth: 1");
  assert.ok(code.includes("tabBarInactiveTintColor: colors.textSecondary"), "tabBarInactiveTintColor: colors.textSecondary");
  assert.ok(code.includes("focused ?"), "focused ?");
});

test('Inbox header has a real filter control', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("setOptions({headerRight"), "setOptions({headerRight");
  assert.ok(code.includes("setChoosing(true)"), "setChoosing(true)");
  assert.ok(code.includes("알림 수집 설정"), "알림 수집 설정");
});

test('screen introductions use compact shared typography and artwork spacing', () => {
  assert.match(tokens, /brandMark: 32/);
  assert.match(tokens, /introMinHeight: 88/);
  assert.match(tokens, /introArtworkWidth: 88/);
  assert.match(tokens, /introArtworkHeight: 74/);
  assert.match(tokens, /screenTitle: \{ fontFamily: APP_FONT_FAMILY, fontSize: 25, lineHeight: 32/);
  assert.match(intro, /minHeight: uiSizes\.introMinHeight/);
  assert.match(intro, /width: uiSizes\.introArtworkWidth/);
  assert.match(intro, /height: uiSizes\.introArtworkHeight/);
  assert.match(intro, /artwork && !compact && !isDark/);
  assert.match(shared, /paddingTop: uiSpacing\.sm/);
  assert.match(shared, /gap: uiSpacing\.sm/);
});

test('My has a distinct user heading and summary', () => {
  const code = readFileSync(new URL('../app/(tabs)/my.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("마이페이지"), "마이페이지");
  assert.ok(code.includes("정리한 알림"), "정리한 알림");
  assert.ok(code.includes("등록 일정"), "등록 일정");
  assert.ok(code.includes("저장 메모"), "저장 메모");
});
