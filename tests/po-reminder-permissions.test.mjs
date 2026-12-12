import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {retryPendingSource} from '../src/features/storage/recoveryPolicy.ts';
import {effectiveSchedulingSettings} from '../src/features/storage/settingsRecoveryPolicy.ts';

test('manual retry cannot create a legacy source or disable local reminders', async () => {
  for (const current of [null, {pending:false, message:'done'}]) {
    const after = await retryPendingSource(async()=>current, async()=>assert.fail('unexpected import'));
    assert.deepEqual(after, current);
    assert.equal(effectiveSchedulingSettings({}, Boolean(after?.pending), 'Asia/Seoul').pushEnabled, true);
  }
  const pending = {pending:true, uid:'existing', message:'offline'};
  let calls = 0;
  assert.equal(await retryPendingSource(async()=>pending, async()=>{calls++;return pending;}),pending);
  assert.equal(calls,1);
  assert.equal(effectiveSchedulingSettings({}, true, 'Asia/Seoul').pushEnabled,false);
  assert.equal(effectiveSchedulingSettings({pushEnabled:true}, true, 'Asia/Seoul').pushEnabled,true);
});
test('quick entry only presents optional delivery assistance after committing a schedule', () => {
  const text = readFileSync('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/QuickEntryActivity.kt','utf8');
  assert.match(text,/ScheduleRuntime.save\(this,draft\)[\s\S]+afterScheduleSave\(draft,message\)/);
  assert.match(text,/ReminderNotifications.allowed\(this\)/);
  assert.match(text,/Manifest.permission.POST_NOTIFICATIONS/);
  assert.match(text,/ACTION_CHANNEL_NOTIFICATION_SETTINGS/);
});
