import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const native = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/QuickEntryActivity.kt');

test('The shared mark is accessible in both themes', () => {
  const code = readFileSync(new URL('../src/components/ui/AppBrandHeader.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("push-office-mark.png"), "push-office-mark.png");
  assert.ok(code.includes("tintColor: colors.primary"), "tintColor: colors.primary");
  assert.ok(code.includes("accessibilityLabel=\"Push Office\""), "accessibilityLabel=\"Push Office\"");
});

test('Home uses neutral selected actions and a keyboard-accessible filter', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes('<InboxControls'));
  const filters = read('src/features/inbox/InboxUI.tsx');
  assert.ok(filters.includes("colors.onPrimary"), "colors.onPrimary");
  assert.ok(filters.includes("accessibilityState={{selected:"), "accessibilityState={{selected:");
  assert.ok(code.includes("앱별 필터"), "앱별 필터");
});

test('10-B native quick entry illustration is available in both system themes', () => {
  assert.match(native, /R\.drawable\.quick_entry_mono/);
  assert.match(native, /setColorFilter\(actionColor\)/);
  assert.doesNotMatch(native, /if \(!isDark\) root\.addView\(ImageView/);
  assert.match(native, /View\.IMPORTANT_FOR_ACCESSIBILITY_NO/);
});
