import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const ui = source('src/components/settings/SettingsUI.tsx');
const capture = source('tools/ui/capture_android.py');

test('Settings retain reminders and separate app access', () => {
  const code = readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("전체 일정 알림"), "전체 일정 알림");
  assert.ok(code.includes("일정 알림 권한"), "일정 알림 권한");
  assert.ok(code.includes("시스템 앱 설정 열기"), "시스템 앱 설정 열기");
  assert.ok(code.includes("빠른 설정과 홈 위젯"), "빠른 설정과 홈 위젯");
  assert.ok(code.includes("개인정보와 지원"), "개인정보와 지원");
});

test('PO-UI-04 settings rows are accessible and support long descriptions', () => {
  assert.match(ui, /accessibilityRole="button"/);
  assert.match(ui, /accessibilityState=\{\{ disabled: busy, busy, expanded \}\}/);
  assert.match(ui, /accessibilityLabel=\{title\}/);
  assert.match(ui, /accessibilityRole="radio"/);
  assert.match(ui, /accessibilityState=\{\{ checked: selected \}\}/);
  assert.match(ui, /accessibilityLabel=\{title\}/);
  assert.match(ui, /minWidth: 0/);
  assert.match(ui, /minHeight: 56/);
  assert.match(ui, /colors\.surfaceBorder/);
});

test('Local morning reminder settings validate hours and minutes', () => {
  const code = readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("dailyBriefingTime: { hour: h, minute: m }"), "dailyBriefingTime: { hour: h, minute: m }");
  assert.ok(code.includes("h > 23 || m > 59"), "h > 23 || m > 59");
  assert.ok(code.includes("dailyBriefingEnabled: v"), "dailyBriefingEnabled: v");
  assert.ok(code.includes("pushEnabled: v"), "pushEnabled: v");
});

test('Backup requires explicit password and restore choices', () => {
  const code = readFileSync(new URL('../app/(tabs)/my.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("secureTextEntry"), "secureTextEntry");
  assert.ok(code.includes("setBackupPassword('')"), "setBackupPassword('')");
  assert.ok(code.includes("setRestoreSettings(false)"), "setRestoreSettings(false)");
  assert.ok(code.includes("setRestoreMemos(false)"), "setRestoreMemos(false)");
  assert.ok(code.includes("선택한 항목 복원"), "선택한 항목 복원");
});

test('PO-UI-04 visual capture includes excluded keywords and dark theme settings', () => {
  assert.match(capture, /04a-settings-keywords/);
  assert.match(capture, /04b-settings-collection-dark/);
  assert.match(capture, /03b-settings-basic-dark/);
});
