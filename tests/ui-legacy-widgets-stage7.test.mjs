import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const widgetSmall = source('modules/push-office-native/android/src/main/res/layout/widget_small.xml');
const widgetAgenda = source('modules/push-office-native/android/src/main/res/layout/widget_agenda.xml');
const widgetNight = source('modules/push-office-native/android/src/main/res/values-night/colors.xml');
const theme = source('src/lib/theme.ts');

test('Legacy briefing links redirect to the local calendar', () => {
  const code = readFileSync(new URL('../app/(tabs)/briefing.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("/(tabs)/calendar"), "/(tabs)/calendar");
  assert.ok(!code.includes("Share.share"), "!Share.share");
});

test('Legacy chat links redirect to app history', () => {
  const code = readFileSync(new URL('../app/(tabs)/chatHistory.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("/(tabs)/apps"), "/(tabs)/apps");
  assert.ok(!code.includes("getDocs"), "!getDocs");
});

test('PO-UI-07 uses the same dark surfaces, accent and text palette in both widget sizes', () => {
  for (const widget of [widgetSmall, widgetAgenda]) {
    assert.match(widget, /@drawable\/widget_background/);
    assert.match(widget, /@drawable\/widget_action_background/);
    assert.match(widget, /@color\/po_widget_accent/);
    assert.match(widget, /android:contentDescription="텍스트로 일정 입력"/);
    assert.match(widget, /android:contentDescription="음성 입력 선택 화면 열기"/);
  }
  for (const [name, themeName] of [
    ['po_widget_surface', 'surface'],
    ['po_widget_text', 'text'],
    ['po_widget_accent', 'primary'],
    ['po_widget_border', 'surfaceBorder'],
    ['po_widget_action_surface', 'inputBackground'],
  ]) {
    const xmlKey = '<color name="' + name + '">';
    const color = widgetNight.split(xmlKey)[1]?.split('</color>')[0];
    assert.ok(color, 'Missing Android widget color: ' + name);
    const darkTheme = theme.split('export const darkColors')[1];
    assert.ok(darkTheme.includes(themeName + ": '" + color + "'"), name + ' does not match the app dark theme');
  }
});
