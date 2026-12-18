import assert from 'node:assert/strict';
import test from 'node:test';
import { conversationGroupingEnabled, optionDraft, retentionLabel, storageLabel } from '../src/features/inbox/retention.ts';

test('grouping existing notifications defaults on without enabling extra data collection', () => {
  const legacy = Object.freeze({ images: false, conversations: false });
  assert.equal(conversationGroupingEnabled(legacy), true);
  assert.equal(conversationGroupingEnabled({ ...legacy, optionsConfirmed: false }), true);
  assert.equal(conversationGroupingEnabled({ ...legacy, optionsConfirmed: true }), false);
  assert.equal(conversationGroupingEnabled({ ...legacy, preferredConversations: false }), false);
  assert.equal(conversationGroupingEnabled({ ...legacy, optionsConfirmed: true, preferredConversations: true }), true);
  assert.equal(legacy.conversations, false);
  assert.equal(legacy.images, false);
});

test('new and upgraded users see both suggestions on without turning collection on before save', () => {
  const current = Object.freeze({ images: false, conversations: false, optionsConfirmed: false });
  assert.deepEqual(optionDraft(current), { images: true, conversations: true });
  assert.equal(current.images, false);
  assert.equal(current.conversations, false);
});

test('explicit choices survive stopping and reopening the consent form', () => {
  const current = { images: false, conversations: false, optionsConfirmed: false,
    preferredImages: false, preferredConversations: true };
  assert.deepEqual(optionDraft(current), { images: false, conversations: true });
  assert.deepEqual(optionDraft({ ...current, preferredImages: true, preferredConversations: false }),
    { images: true, conversations: false });
});

test('days and decimal MB limits are independent, only two zeroes mean unlimited', () => {
  assert.equal(retentionLabel({ days: 7, maxMB: 0 }), '7일');
  assert.equal(retentionLabel({ days: 0, maxMB: 10 }), '10MB');
  assert.equal(retentionLabel({ days: 90, maxMB: 50 }), '90일 · 50MB');
  assert.equal(retentionLabel({ days: 0, maxMB: 0 }), '무제한');
});

test('usage never rounds small nonempty records down to zero', () => {
  assert.equal(storageLabel(0), '0MB');
  assert.equal(storageLabel(1), '0.1MB 미만');
  assert.equal(storageLabel(100_000), '약 0.1MB');
  assert.equal(storageLabel(12_000_000), '약 12MB');
  assert.equal(storageLabel(10_550_000), '약 10.6MB');
});
