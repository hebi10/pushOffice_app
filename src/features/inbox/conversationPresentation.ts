import type { InboxItem, InboxRequest, InboxSnapshot } from './native';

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

export type RoomEdge = 'older' | 'newer';
export type PendingEdge = {side:RoomEdge; retry:boolean};

export function queueRoomEdge(previous: PendingEdge | undefined, side: RoomEdge, retry: boolean) {
  return previous?.retry && !retry ? previous : {side,retry};
}

const WINDOW_SIZE = 100;

/** Pick a retained message before replacing the data. Android may report old view tokens for new cells. */
export function trimmedRoomAnchor(before: InboxSnapshot, after: InboxSnapshot, visibleId: string | null) {
  if (!after.accessGranted || !after.settings.enabled || !after.items.length) return;
  const removed = before.items.findIndex(item=>item.id === after.items[0].id);
  if (removed <= 0) return;
  const retained = before.items.slice(removed);
  return retained.find(item=>item.id === visibleId)?.id ?? retained[retained.length-1]?.id;
}

/** A normal fling may leave the old bubble behind. A whole discarded page is a layout shift. */
export function shouldRecoverPosition(items: InboxItem[], anchor: number, visible: ReadonlySet<string>, moving: boolean) {
  if (anchor < 0 || !items[anchor] || visible.has(items[anchor].id)) return false;
  if (!moving) return true;
  let distance = Infinity;
  for (let i = 0; i < items.length; i++) {
    if (visible.has(items[i].id)) distance = Math.min(distance, Math.abs(i - anchor));
  }
  return Number.isFinite(distance) && distance > Math.max(10, 2 * visible.size);
}

export function edgeRequest(data: InboxSnapshot, direction: RoomEdge) {
  const older = direction === 'older';
  const boundary = data.items[older ? data.items.length - 1 : 0];
  if (!boundary || !(older ? data.hasOlder : data.hasNewer)) return null;
  return {anchorId: boundary.id, direction};
}

/** Preserve SQLite's order for equal timestamps. Only evict rows on the far side of the viewport. */
export function joinRoomPage(current: InboxSnapshot, next: InboxSnapshot, direction: RoomEdge): InboxSnapshot {
  if (!next.accessGranted || !next.settings.enabled || next.settings.preferredConversations === false ||
      next.anchorMissing || !next.total) return next;
  const incoming = new Map(next.items.map(row => [row.id, row]));
  const retained = current.items.map(row => {
    const updated = incoming.get(row.id);
    incoming.delete(row.id);
    return updated ?? row;
  });
  const older = direction === 'older';
  const combined = older ? [...retained, ...incoming.values()] : [...incoming.values(), ...retained];
  const trimmed = combined.length > WINDOW_SIZE;
  return {
    ...next,
    items: older ? combined.slice(-WINDOW_SIZE) : combined.slice(0, WINDOW_SIZE),
    hasOlder: older ? next.hasOlder : trimmed || current.hasOlder,
    hasNewer: older ? trimmed || current.hasNewer : next.hasNewer,
  };
}

export function roomPosition(data: InboxSnapshot, visibleId: string | null, atBottom: boolean) {
  if (!data.accessGranted || !data.settings.enabled || !data.items.length || (atBottom && !data.hasNewer)) return null;
  const middle = data.items[Math.floor(data.items.length / 2)];
  return data.items.find(row => row.id === visibleId)?.id ?? middle.id;
}

/** Re-read the entire visible window so expiration, photo enrichment and review state are authoritative. */
export function roomRefresh(data: InboxSnapshot, visibleId: string | null, atBottom: boolean):
  Pick<InboxRequest,'anchorId'|'direction'|'page'|'size'> {
  const size = data.items.length > 30 ? WINDOW_SIZE : 30;
  const anchorId = roomPosition(data, visibleId, atBottom);
  return anchorId ? {anchorId, direction:'around', size} : {page:1, size};
}
