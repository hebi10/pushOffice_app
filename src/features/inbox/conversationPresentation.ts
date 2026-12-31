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

/** Resolve the visible ID before either end of the inverted window shifts the native offsets. */
export function trimmedRoomAnchor(before: InboxSnapshot, after: InboxSnapshot, visibleId: string | null) {
  if (!after.accessGranted || !after.settings.enabled || !before.items.length || !after.items.length) return;
  const first = before.items[0].id;
  const next = after.items[0].id;
  if (first === next) return;
  const prepended = after.items.some(item=>item.id === first);
  if (!prepended && !before.items.some(item=>item.id === next)) return;
  if (visibleId && before.items.some(item=>item.id === visibleId) && after.items.some(item=>item.id === visibleId)) {
    return visibleId;
  }
  // A missing view token at the loading threshold must fall back to the edge we just crossed.
  const boundary = prepended ? first : before.items[before.items.length - 1].id;
  return after.items.some(item=>item.id === boundary) ? boundary : undefined;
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

/** A settled first frame can be followed by another Android layout pass. */
export function roomAnchorCheck(items: InboxItem[], anchor: number, visible: ReadonlySet<string>,
  gesture: number, motion: {gesture:number; dragging:boolean; momentum:boolean}, attempt: number) {
  const same = gesture === motion.gesture;
  const correct = same && shouldRecoverPosition(items, anchor, visible, true);
  const follow = same && attempt < 4;
  const settled = !correct && !motion.dragging && !motion.momentum && visible.size > 0;
  return {correct, follow, release: settled || !follow};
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
