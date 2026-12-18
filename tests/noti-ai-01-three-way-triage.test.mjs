import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const listener = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/ScheduleNotificationListener.kt');
const store = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/NotificationSuggestionStore.kt');
const classifier = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/NotificationIntentPolicy.kt');
const activity = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/QuickEntryActivity.kt');
const settings = read('app/(tabs)/settings.tsx');
const ts = read('modules/push-office-native/index.ts');
const inbox = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/InboxStore.kt');
const inboxSettings = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/InboxSettings.kt');
const review = read('src/features/inbox/ReviewSheet.tsx');
const cases = read('modules/push-office-native/android/src/test/resources/noti-ai-01-triage-cases.tsv');

test('NOTI-AI-01 retains real notification listener, opt-in, no background AI and bounded records', () => {
  for (const symbol of ['InboxSettings.read(this)', 'InboxSettings.read(context).session != item.session',
    'NotificationSuggestionStore.accessGranted(context)', 'InboxPolicy.classify(title, body, now)',
    'InboxPolicy.accepts(title, body, settings.keywords)', 'InboxStore.capture(context, item.session']) {
    assert.ok(listener.includes(symbol), symbol);
  }
  const capture = inbox.slice(inbox.indexOf('fun capture('), inbox.indexOf('private fun Cursor.row'));
  assert.match(capture, /settings\.session != session/);
  assert.match(capture, /!settings\.allows\(pkg, receivedAt\)/);
  assert.match(capture, /!InboxPolicy\.accepts\(title, body, settings\.keywords\)/);
  assert.match(capture, /!NotificationSuggestionStore\.accessGranted\(context\)/);
  assert.doesNotMatch(capture, /createEvent|insertFromInbox|ScheduleRuntime|inbox_memos/);
  const retention = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/InboxRetention.kt');
  assert.match(retention, /days in setOf\(0, 7, 14, 30, 90, 180, 365\)/);
  assert.match(retention, /maxMB in setOf\(0, 10, 50, 100, 500\)/);
  assert.match(inboxSettings, /db\.delete\("inbox_items", "receivedAt<=\?"/);
  assert.doesNotMatch(inboxSettings, /db\.delete\("(inbox_memos|schedules)"/);
  assert.doesNotMatch(listener, /NanoClient\.parse|AiModelRunner\.parse|http(s)?:\/\/|ScheduleRuntime\.save/);
  for (const symbol of ['private const val LIMIT = 24', 'private const val RETAIN_MS = 48L',
    'prefs(context).edit().clear().commit()', 'require(accessGranted(context))',
    'seen = (readSeen(context) + suggestion.id).takeLast(SEEN_LIMIT)']) {
    assert.ok(store.includes(symbol), symbol);
  }
});

test('NOTI-AI-01 exposes three-way decisions and never fills a missing date/time', () => {
  assert.match(classifier, /enum class NotificationTriage \{ CONFIRMED_CANDIDATE, NEEDS_CONFIRMATION, DISCARD \}/);
  assert.match(classifier, /NotificationSuggestionPolicy\.isSensitive\(title, body\)/);
  assert.match(classifier, /irrelevant\.containsMatchIn\(combined\)/);
  assert.match(classifier, /ScheduleLanguage\.hasTime\(combined\)/);
  assert.match(classifier, /ScheduleParser\.parse\(source, now\)/);
  assert.match(classifier, /NotificationTriage\.NEEDS_CONFIRMATION/);
  assert.match(classifier, /startAt = null/);
  assert.match(store, /val startAt: Long\?/);
  assert.match(store, /val triage: String = "confirmed_candidate"/);
  assert.match(store, /if \(value\.has\("startAt"\) && !value\.isNull\("startAt"\)\)/);
  assert.match(store, /value\.optString\("triage", "confirmed_candidate"\)/);
  assert.match(store, /suggestion\.triage == "needs_confirmation" && start != null/);
  assert.match(store, /existing\.triage == "confirmed_candidate"/);
  assert.match(store, /private const val CURRENT_CONSENT_VERSION = 2/);
  assert.match(store, /getInt\(CONSENT_VERSION, 0\) == CURRENT_CONSENT_VERSION/);
  assert.match(store, /putInt\(CONSENT_VERSION, CURRENT_CONSENT_VERSION\)/);
  assert.match(ts, /startAt: number \| null/);
  assert.match(ts, /triage: 'confirmed_candidate' \| 'needs_confirmation'/);
});

test('NOTI-AI-01 requires manual review for incomplete candidates and preserves safe schedule save', () => {
  const form = read('modules/push-office-native/android/src/main/java/expo/modules/pushoffice/QuickEntryForm.kt');
  assert.match(activity, /val date = suggestion\.startAt\?\.let/);
  assert.match(activity, /entry\.chooseDate = suggestion\.triage == "needs_confirmation" \|\| date == null/);
  assert.match(activity, /날짜와 시간을 직접 선택해 주세요/);
  assert.match(activity, /entry\.draft\.seed\(entry\.input, if \(entry\.chooseDate\) null else date/);
  assert.match(form, /if \(state\.chooseDate\) "날짜 선택 필요"/);
  assert.match(form, /state\.chooseDate = false\s+draft\.pickDate\(chosen\)/);
  assert.match(activity, /if \(entry\.chooseDate\) \{ form\.pickDate\(false\); return \}/);
  assert.match(activity, /!model\.allDay && model\.time == null\) \{ form\.pickTime\(false\); return \}/);
  assert.match(activity, /ScheduleTime\.validate\(draft,now\)/);
  assert.match(activity, /ScheduleSerial\.withLock/);
  assert.match(activity, /require\(NotificationSuggestionStore\.get\(this, suggestionId\) != null\)/);
  assert.match(activity, /row\.title == draft\.title && row\.startAt == draft\.startAt/);
  assert.match(activity, /require\(!duplicate\)[\s\S]*ScheduleRuntime\.save[\s\S]*NotificationSuggestionStore\.dismiss/);
  assert.match(activity, /ScheduleRuntime\.save\(this,draft\)/);
  assert.match(activity, /if \(suggestionId != null\) NotificationSuggestionStore\.dismiss\(this, suggestionId\)/);
  assert.match(settings, /reviewSuggestion\(item\.id\)/);
  assert.match(settings, /dismissSuggestion\(item\.id\)/);
  assert.doesNotMatch(settings, /refineNotificationSuggestion/);
  assert.match(review, /Inbox\.confirm\(rows\)/);
  assert.match(review, /selectedChoices\(drafts,/);
  assert.match(review, /needsTime/);
  assert.match(inbox, /ScheduleOccurrences\.epoch\(choice\["startAt"\]\)/);
  assert.match(inbox, /require\(startAt > now/);
  assert.doesNotMatch(settings, /new Date\(item\.startAt\s*\|\|\s*0\)/);
});

test('NOTI-AI-01 keeps all 60 synthetic benchmark cases and expected classifications', () => {
  const lines = cases.trimEnd().split('\n');
  assert.equal(lines.length, 61);
  assert.equal(lines[0],
    'id\tgroup\tapp\ttitle\tbody\texpected_local_start\texpected_repeat\texpected_triage');
  const data = lines.slice(1).map(s => s.split('\t'));
  assert.ok(data.every(d => d.length === 8));
  assert.equal(new Set(data.map(d => d[0])).size, 60);
  for (const [group, kind, count] of [
    ['complete', 'confirmed_candidate', 24], ['incomplete', 'needs_confirmation', 12],
    ['unrelated', 'discard', 14], ['sensitive', 'discard', 10],
  ]) {
    assert.equal(data.filter(d => d[1] === group && d[7] === kind).length, count);
  }
});
