import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const settings = read('app/(tabs)/settings.tsx');

test('UI-12-06 never presents unqueried quick-tile status as enabled or disabled', () => {
  assert.ok(settings.includes('const [tileEnabled, setTileEnabled] = useState<boolean | null>(null)'));
  assert.ok(settings.includes('PushOfficeNative.getQuickTileEnabled().then(setTileEnabled).catch(() => setTileEnabled(null))'));
  assert.ok(settings.includes("tileEnabled === null ? '사용 상태를 확인하고 있습니다.'"));
  assert.ok(settings.includes('value={tileEnabled === true}'));
  assert.ok(settings.includes('disabled={tileEnabled === null}'));
  assert.ok(settings.includes("status={tileEnabled === null ? '확인 중' : tileEnabled ? undefined : '꺼짐'}"));
  assert.ok(settings.includes('busy={tileEnabled === null}'));
  assert.ok(settings.includes('if (tileEnabled === true) void addTile()'));
  assert.ok(settings.includes('setTileEnabled(enabled)'));
});

test('No granted status before permission lookup resolves', () => {
  const code = readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("cap ? (cap.notificationsAllowed"), "cap ? (cap.notificationsAllowed");
  assert.ok(code.includes("확인 중"), "확인 중");
  assert.ok(code.includes("requestNotificationPermission()"), "requestNotificationPermission()");
});

test('Capture permission and collection consent stay distinct', () => {
  const code = readFileSync(new URL('../src/features/inbox/InboxSettings.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("알림 접근 권한"), "알림 접근 권한");
  assert.ok(code.includes("알림 수집 동의"), "알림 수집 동의");
  assert.ok(code.includes("시스템 설정 열기"), "시스템 설정 열기");
  assert.ok(code.includes("동의하고 수집 시작"), "동의하고 수집 시작");
});

test('Settings no longer offer remote briefing preferences', () => {
  const code = readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8');
  assert.ok(!code.includes("digestTypes"), "!digestTypes");
  assert.ok(!code.includes("FUNCTIONS_BASE_URL"), "!FUNCTIONS_BASE_URL");
  assert.ok(!code.includes("newsKeywords"), "!newsKeywords");
  assert.ok(!code.includes("downloadAi"), "!downloadAi");
  assert.ok(code.includes("설치 버전"), "설치 버전");
});

test('Backup and legacy recovery now live in My', () => {
  const code = readFileSync(new URL('../app/(tabs)/my.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("retryLegacyRecovery()"), "retryLegacyRecovery()");
  assert.ok(code.includes("getLegacyCloudState()"), "getLegacyCloudState()");
  assert.ok(code.includes("복원 취소"), "복원 취소");
  assert.ok(code.includes("legacy?.pending"), "legacy?.pending");
  assert.ok(code.includes("GoogleAccountPanel"), "GoogleAccountPanel");
});
