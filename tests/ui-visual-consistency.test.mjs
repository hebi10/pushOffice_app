import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('native quick entry presents branded choices without legacy list dialogs', () => {
  const native = source('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/QuickEntryActivity.kt');
  assert.match(native, /showBrandedDialog\("변경할 일정을 선택해 주세요"/);
  assert.match(native, /showBrandedDialog\(/);
  assert.doesNotMatch(native, /\.setItems\(candidates/);
  assert.doesNotMatch(native, /pairedButtons\("기기 AI로 해석"/);
});

test('both widget layouts have day and night palette references', () => {
  for (const name of ['widget_small', 'widget_agenda']) {
    const layout = source(`modules/push-office-native/android/src/main/res/layout/${name}.xml`);
    assert.match(layout, /@color\/po_widget_text/);
    assert.match(layout, /@color\/po_widget_accent/);
  }
  for (const type of ['values', 'values-night']) {
    const palette = source(`modules/push-office-native/android/src/main/res/${type}/colors.xml`);
    for (const key of ['po_widget_surface', 'po_widget_text', 'po_widget_accent', 'po_widget_border']) {
      assert.ok(palette.includes(`name="${key}"`), `Missing ${type} ${key}`);
    }
  }
});

test('calendar keeps the shared app bar and exposes the selected period as its heading', () => {
  assert.match(source('app/(tabs)/_layout.tsx'), /headerTitle: \(\) => <AppBrandHeader \/>/);
  const calendar = source('app/(tabs)/calendar.tsx');
  assert.match(calendar, /styles\.toolbar[\s\S]*?accessibilityRole="header"[^>]*>\{period\}<\/Text>/);
  assert.doesNotMatch(calendar, /<ScreenIntro/);
});

test('account, settings and detail screens retain shared headers and dialogs', () => {
  for (const page of ['my', 'settings']) {
    const route = source(`app/(tabs)/${page}.tsx`);
    assert.match(route, /ScreenIntro/);
  }
  const detail = source('app/schedule/[id].tsx');
  assert.match(detail, /AppDialog/);
  const auth = source('src/features/auth/useAuthInit.ts');
  const permission = source('src/features/notifications/permission.ts');
  assert.match(auth, /showNotice/);
  assert.match(permission, /showNotice/);
});

test('native quick-entry follows explicit app theme without altering reminder state', () => {
  const module = source('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/PushOfficeNativeModule.kt');
  const editor = source('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/QuickEntryActivity.kt');
  const settings = source('src/features/storage/nativeSettings.ts');
  assert.match(module, /AsyncFunction\("setUiTheme"\)/);
  assert.match(editor, /getString\("themeMode","system"\)/);
  assert.match(editor, /"dark" -> true[\s\S]*?"light" -> false[\s\S]*?Configuration\.UI_MODE_NIGHT_YES/);
  assert.match(editor, /setTheme\(if \(isDark\) R\.style\.PushOfficeEntryDark else R\.style\.PushOfficeEntryLight\)/);
  assert.match(editor, /isAppearanceLightStatusBars = !isDark/);
  assert.match(editor, /isAppearanceLightNavigationBars = !isDark/);
  assert.match(settings, /PushOfficeNative\.setUiTheme\(settings\.themeMode\)/);
});

test('native dark-mode chooser uses a night-specific flat PNG instead of a white-backed JPG', () => {
  const native = source('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/QuickEntryActivity.kt');
  const assetRoot = '../modules/push-office-native/android/src/main/res/';
  const light = readFileSync(new URL(assetRoot + 'drawable-nodpi/quick_entry_mono.png', import.meta.url));
  const dark = readFileSync(new URL(assetRoot + 'drawable-night/quick_entry_mono.png', import.meta.url));
  assert.match(native, /R\.drawable\.quick_entry_mono/);
  assert.doesNotMatch(native, /R\.drawable\.quick_entry_illustration/);
  assert.notDeepEqual(light, dark);
});
