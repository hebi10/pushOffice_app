import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const settings = source('app/(tabs)/settings.tsx');
const rows = source('src/components/settings/SettingsUI.tsx');
const dialog = source('src/components/ui/AppDialog.tsx');
const capture = source('tools/ui/capture_android.py');
const verify = source('tools/ui/verify_captures.py');

test('Theme, font and capture are on the same settings page', () => {
  const code = readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("폰트 및 글자 크기"), "폰트 및 글자 크기");
  assert.ok(code.includes("DISPLAY_SETTINGS"), "DISPLAY_SETTINGS");
  assert.ok(code.includes("InboxSettings"), "InboxSettings");
  assert.ok(code.includes("시스템 테마"), "시스템 테마");
  assert.ok(code.includes("어두운 테마"), "어두운 테마");
});

test('precision stage 4 shows concise sections with accessible status and selected options', () => {
  assert.match(rows, /paddingHorizontal: uiSpacing\.sm,\s*paddingVertical: uiSpacing\.xs/);
  assert.match(rows, /groupContent: \{ paddingHorizontal: uiSpacing\.xs, paddingVertical: uiSpacing\.xxs, gap: 0 \}/);
  assert.match(rows, /minHeight: 56/);
  assert.match(rows, /width: 34,\s*height: 34/);
  assert.match(rows, /statusBadge/);
  assert.match(rows, /accessibilityValue=\{status \? \{ text: status \} : undefined\}/);
  assert.match(rows, /accessibilityRole="radio"/);
  assert.match(rows, /accessibilityState=\{\{ checked: selected \}\}/);
  assert.match(rows, /accessibilityLabel=\{title\}/);
});

test('Scheduling and access controls remain reachable', () => {
  const code = readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("saveAssistantSettings(patch)"), "saveAssistantSettings(patch)");
  assert.ok(code.includes("requestNotificationPermission()"), "requestNotificationPermission()");
  assert.ok(code.includes("requestPinWidget(kind)"), "requestPinWidget(kind)");
  assert.ok(code.includes("requestAddTile()"), "requestAddTile()");
  assert.ok(code.includes("Linking.openSettings()"), "Linking.openSettings()");
  assert.ok(code.includes("개인정보처리방침"), "개인정보처리방침");
  assert.ok(code.includes("지원 문의"), "지원 문의");
});

test('precision stage 4 aligns title and icon inside one scroll-safe accessible modal', () => {
  assert.match(dialog, /<View style=\{styles\.heading\}>/);
  assert.match(dialog, /accessibilityRole="header"/);
  assert.match(dialog, /heading: \{ flexDirection: 'row', alignItems: 'center'/);
  assert.match(dialog, /width: 40,\s*height: 40/);
  assert.match(dialog, /maxHeight: '88%'/);
  assert.match(dialog, /maxWidth: uiSizes\.dialogMaxWidth/);
  assert.match(dialog, /accessibilityViewIsModal/);
  assert.match(dialog, /onRequestClose=\{onDismiss\}/);
  assert.match(dialog, /ScrollView style=\{styles\.messageScroll\}/);
  assert.match(dialog, /destructive \? colors\.onDanger : colors\.onPrimary/);
  assert.match(dialog, /minHeight: uiSizes\.touchMinHeight/);
  assert.match(dialog, /showCancel \?/);
});

test('precision stage 4 captures retention and filter controls and actual save notice', () => {
  for (const name of [
    '03-settings',
    '03c-settings-time-expanded',
    '03d-settings-save-notice',
    '04-settings-retention',
    '04a-settings-keywords',
    '03b-settings-basic-dark',
    '04b-settings-collection-dark',
  ]) {
    assert.ok(capture.includes(name), 'Missing capture path: ' + name);
    assert.ok(verify.includes(name + '.png'), 'Required capture verification missing: ' + name);
  }
  assert.match(capture, /if find\("안내 시간을 저장했습니다\."\) is None:/);
  assert.match(settings, /accessibilityRole="alert"/);
  assert.match(settings, /setSaveFeedback\(success\)/);
});
