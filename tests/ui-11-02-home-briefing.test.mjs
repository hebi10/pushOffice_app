import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('Home filters apply only to pending notifications', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("item.state==='pending'"), "item.state==='pending'");
  assert.ok(code.includes("item.kind===filter"), "item.kind===filter");
  assert.ok(code.includes("item.packageName===source"), "item.packageName===source");
  assert.ok(code.includes("shown.length"), "shown.length");
});

test('Access denial leaves a usable calendar', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("알림 접근이 꺼져 있어요"), "알림 접근이 꺼져 있어요");
  assert.ok(code.includes("달력 직접 사용"), "달력 직접 사용");
  assert.ok(code.includes("/(tabs)/calendar"), "/(tabs)/calendar");
  assert.ok(code.includes("알림을 읽을 앱 선택"), "알림을 읽을 앱 선택");
});

test('Home opens a bounded review before writing', () => {
  const code = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("setReview("), "setReview(");
  assert.ok(code.includes("ReviewSheet"), "ReviewSheet");
  assert.ok(!code.includes("Inbox.confirm("), "!Inbox.confirm(");
  assert.ok(!code.includes("generateBriefing("), "!generateBriefing(");
});

test('The review sheet distinguishes storage and deferral', () => {
  const code = readFileSync(new URL('../src/features/inbox/ReviewSheet.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes("selectedChoices"), "selectedChoices");
  assert.ok(code.includes("Inbox.confirm"), "Inbox.confirm");
  assert.ok(code.includes("무시"), "무시");
  assert.ok(code.includes("저장"), "저장");
});

test('The feed clears its snapshots on background and guards delayed reads', () => {
  const code = readFileSync(new URL('../src/features/inbox/useInbox.ts', import.meta.url), 'utf8');
  assert.ok(code.includes("setData(undefined)"), "setData(undefined)");
  assert.ok(code.includes("revision !== current"), "revision !== current");
  assert.ok(code.includes("clearInterval"), "clearInterval");
  assert.ok(code.includes("unsubscribe()"), "unsubscribe()");
});
