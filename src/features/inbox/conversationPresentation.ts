import type { InboxItem } from './native';

export function initialFor(name: string) {
  return Array.from(name.trim())[0] || '?';
}

function senderOf(item: InboxItem) {
  const title = item.title.trim();
  if (!title || title===item.sourceApp.trim()) return '';
  // A room heading is not evidence that two consecutive messages have the same author.
  if (title===item.roomName?.trim() && !item.roomKey?.startsWith('name:')) return '';
  return title;
}

// The inverted list keeps the native newest-first order, including rowid ties and home jump indexes.
export function bubbleInfo(items: InboxItem[], index: number) {
  const item = items[index];
  const older = items[index + 1];
  const sender = senderOf(item);
  const showDate = !older || new Date(older.receivedAt).toDateString() !== new Date(item.receivedAt).toDateString();
  const showSender = showDate || !sender || sender !== senderOf(older) ||
    item.receivedAt - older.receivedAt > 5 * 60_000;
  return { sender: sender || '보낸 사람 미상', showSender, showDate,
    body: item.body.trim() || (item.hasImage ? '사진' : item.title.trim() || '내용 없는 알림') };
}

export function roomPageLinks(page: number, total: number, size: number) {
  return { older: page * size < total ? page + 1 : null, newer: page > 1 ? page - 1 : null };
}
