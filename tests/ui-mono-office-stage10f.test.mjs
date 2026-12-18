import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const home = read('app/(tabs)/index.tsx');
const calendar = read('app/(tabs)/calendar.tsx');
const settings = read('app/(tabs)/settings.tsx');
const detail = read('app/schedule/[id].tsx');
const capture = read('tools/ui/capture_android.py');
const verify = read('tools/ui/verify_captures.py');
const workflow = read('.github/workflows/ui-native-instrumentation.yml');
const run = read('tools/ui/run_mono_office_native_qa.sh');
const native = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/QuickEntryActivity.kt');
const widgets = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/ScheduleWidgetViews.kt');

test('10-F retains all schedule actions and inbox consent', () => {
  for (const [file, required] of [
    [home, ['ReviewSheet', 'PlayUpdateDialog', 'PushOfficeNative.openQuickEntry()', '<InboxControls']],
    [read('src/features/inbox/InboxUI.tsx'), ['일정 후보', '메모 후보']],
    [calendar, ['markingType="multi-dot"', 'onDayPress={date => setSelected(date.dateString)}', 'styles.agendaSection', 'accessibilityLabel="일정 추가"', 'schedules.isError']],
    [settings, ['saveAssistantSettings(patch)', 'InboxSettings', 'PushOfficeNative.requestPinWidget(kind)']],
    [detail, ['await update.mutateAsync', 'remove.mutateAsync(id)', "visible={pendingDialog === 'delete'}", "visible={pendingDialog === 'repeat'}", 'PushOfficeNative.snoozeSchedule(id, 10)']],
  ]) for (const symbol of required) assert.ok(file.includes(symbol), symbol);
});

test('10-F screenshot suite covers real dark native surfaces and 70-screen responsive QA', () => {
  // Sample the same unobstructed header area with the keyboard open and closed.
  assert.match(capture, /check_keyboard_entry\(\)\s*screenshot\("11-quick-entry-dark"/);
  assert.match(capture, /assert_native_mono_surface\("11-quick-entry-dark", 10, 90\)/);
  assert.match(capture, /tap\("키보드 내리기"\)\s*screenshot\("12-native-editor-dark"/);
  assert.match(capture, /assert_native_mono_surface\("12-native-editor-dark", 10, 90\)/);
  assert.match(capture, /expected = \(28, 31, 34\)/);
  assert.match(capture, /"settings", "put", "system", "font_scale", "1\.3"/);
  assert.match(capture, /"wm", "size", "1440x2160"/);
  assert.match(capture, /"wm", "size", "640x1360"/);
  for (const name of [
    '01-home', '02-calendar', '03-settings', '11-schedule-detail',
    '10-home-dark', '02b-calendar-dark', '11a-schedule-detail-dark',
    '11-quick-entry-dark', '12-native-editor-dark',
    '20a-large-font-home', '20c-large-font-settings',
    '21a-tablet-home', '21c-tablet-settings',
    '22a-calendar-week-one', '22b-calendar-week-three',
    '23b-calendar-today-three', '23c-calendar-today-three-list',
  ]) assert.ok(verify.includes('"' + name + '.png"'), name);
  assert.match(verify, /widget_providers_registered/);
  assert.match(verify, /elif warnings:/);
});

test('10-F native widget integration includes both widget sizes, 0-3 events, resize, font and intent checks', () => {
  assert.match(workflow, /reactivecircus\/android-emulator-runner@v2/);
  assert.match(workflow, /api-level: 29/);
  assert.match(workflow, /timeout-minutes: 80/);
  assert.match(run, /:push-office-native:connectedDebugAndroidTest/);
  assert.match(run, /ScheduleWidgetViewsTest,expo\.modules\.pushoffice\.QuickEntryActivityUiTest/);
  for (const symbol of ['eventIntent(context, event.id)', 'entryIntent(context, "voice")', 'setOnClickPendingIntent(R.id.widget_text', 'setOnClickPendingIntent(R.id.widget_voice']) {
    assert.ok(widgets.includes(symbol), symbol);
  }
  assert.match(native, /"dark" -> true[\s\S]*?"light" -> false/);
  assert.match(native, /setTheme\(if \(isDark\) R\.style\.PushOfficeEntryDark else R\.style\.PushOfficeEntryLight\)/);
});

test('10-F native device QA is manual and never publishes Play assets', () => {
  const events = workflow.split('permissions:', 1)[0];
  assert.ok(events.includes('workflow_call:'));
  assert.ok(events.includes('workflow_dispatch:'));
  assert.ok(events.includes('expected_main_sha:'));
  assert.ok(!events.includes('  pull_request:'));
  assert.ok(!events.includes('  push:'));
  assert.ok(workflow.includes('refs/heads/main'));
  for (const forbidden of ['edits.commit', 'publish-to-play', 'upload-aab', 'play-store']) {
    assert.ok(!workflow.includes(forbidden), forbidden);
  }
  assert.ok(workflow.includes('contents: read'));
});

test('10-F full-screen editor, bounded chooser and enlarged widget text preserve usable widths', () => {
  const form = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/QuickEntryForm.kt');
  assert.doesNotMatch(native, /coerceAtMost\(dp\(440\)\)/);
  assert.match(native, /private fun boundedEntryWidth[\s\S]*?QuickEntryViewport\.width\([\s\S]*?dp\(400\)/);
  assert.match(native, /window\.setLayout\(WindowManager\.LayoutParams\.MATCH_PARENT, WindowManager\.LayoutParams\.MATCH_PARENT\)/);
  assert.match(native, /FrameLayout\.LayoutParams\(boundedEntryWidth\(full = true\)/);
  assert.match(native, /override fun onConfigurationChanged[\s\S]*?if \(chooserVisible\) chooser\(\)/);
  assert.match(form, /width = \(right - left\)\.coerceAtMost\(dp\(640\)\)/);
  assert.match(form, /FrameLayout\.LayoutParams\(width, -1, Gravity\.CENTER_HORIZONTAL\)/);
  assert.match(native, /dialog\.window\?\.setLayout\([\s\S]*?boundedEntryWidth\(full = true, inset = dp\(32\)\)/);
  assert.match(widgets, /fontScale >= 1\.5f && height <= 160/);
  assert.match(widgets, /if \(availableHeight - padding \* 2 - actionHeight - gap < rowHeight\) padding = minimumPadding/);
});
