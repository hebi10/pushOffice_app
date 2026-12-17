import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const detail = read('app/schedule/[id].tsx');
const dialog = read('src/components/ui/AppDialog.tsx');

test('Settings show system permission and preserve widgets', () => {
  const code = readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("일정 알림 권한"), "일정 알림 권한");
  assert.ok(code.includes("허용 필요"), "허용 필요");
  assert.ok(code.includes("기기 권한을 확인"), "기기 권한을 확인");
  assert.ok(code.includes("requestPinWidget(kind)"), "requestPinWidget(kind)");
  assert.ok(code.includes("PushOfficeNative.retryScheduleSync"), "PushOfficeNative.retryScheduleSync");
  assert.ok(code.includes("InboxSettings"), "InboxSettings");
});

test('UI-11-04 distinguishes editable details, repeat confirmation and destructive deletion', () => {
  for (const phrase of ['일정 제목 수정', '날짜와 시간', '반복과 알림', '변경 사항 저장',
    '재알림', '일정 삭제', '전체 반복 일정 삭제', '연결된 알림도 삭제되며 되돌릴 수 없습니다.']) {
    assert.ok(detail.includes(phrase), phrase);
  }
  for (const phrase of ['await update.mutateAsync', 'repeatType: repeat, notificationEnabled: notification',
    "pendingDialog === 'repeat'", "pendingDialog === 'delete'",
    'PushOfficeNative.snoozeSchedule(id, 10)', 'remove.mutateAsync(id)']) {
    assert.ok(detail.includes(phrase), phrase);
  }
});

test('UI-11-04 preserves cancellable and accessible modal actions', () => {
  for (const phrase of ['onRequestClose={onDismiss}', 'onPress={onDismiss}', 'onPress={onConfirm}',
    'minHeight: uiSizes.touchMinHeight', 'keyboardShouldPersistTaps="handled"',
    'accessibilityViewIsModal', 'accessibilityRole="header"', 'destructive ? colors.danger : colors.primary']) {
    assert.ok(dialog.includes(phrase), phrase);
  }
});
