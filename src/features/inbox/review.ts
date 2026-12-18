import type { InboxChoice, InboxItem } from './native';

export function homeCardHeader(item: Pick<InboxItem,'sourceApp'|'title'|'hasImage'>) {
  const title = item.title.trim() || (item.hasImage ? '사진' : '제목 없는 알림');
  const initial = Array.from(item.sourceApp.trim())[0] || '?';
  return {title, initial, label: item.sourceApp + ', ' + title};
}

export interface Draft extends InboxChoice {
  startAt: number | null;
  checked: boolean;
}

export function draftFor(item: InboxItem, now: number): Draft {
  const startAt = item.startAt != null && item.startAt > now ? item.startAt : null;
  const title = (item.suggestedTitle?.trim() || item.title.trim() || item.body.trim()).slice(0, 120);
  return {
    id: item.id, kind: item.state === 'ignore' ? 'memo' : item.kind, title, startAt,
    expectedState: item.state === 'ignore' ? 'ignore' : 'pending',
    checked: item.state !== 'ignore' && (item.kind !== 'schedule' || startAt !== null),
  };
}

export function selectedChoices(drafts: Draft[], now: number): InboxChoice[] {
  return drafts.filter(d => d.checked && !(d.expectedState === 'ignore' && d.kind === 'ignore') &&
    (d.kind === 'ignore' || d.title.trim()) &&
    (d.kind !== 'schedule' || (d.startAt != null && d.startAt > now)))
    .map(({id, kind, title, startAt, expectedState}) =>
      ({id, kind, title: title.trim(), expectedState, startAt: kind === 'schedule' ? startAt : null}));
}

export function parseStart(date: string, time: string): number | null {
  const d = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(date.trim());
  const t = /^(\d{1,2}):?(\d{2})$/.exec(time.trim());
  if (!d || !t) return null;
  const [year, month, day] = d.slice(1).map(Number);
  const [hour, minute] = t.slice(1).map(Number);
  const value = new Date(year, month-1, day, hour, minute);
  return value.getFullYear() === year && value.getMonth() === month-1 && value.getDate() === day &&
    value.getHours() === hour && value.getMinutes() === minute ? value.getTime() : null;
}

export function groupByPackage(items: InboxItem[]) {
  const groups = new Map<string, { latest: InboxItem; count: number; pending: number }>();
  for (const item of items) {
    const group = groups.get(item.packageName) ?? { latest: item, count: 0, pending: 0 };
    if (item.receivedAt > group.latest.receivedAt) group.latest = item;
    group.count++;
    if (item.state === 'pending') group.pending++;
    groups.set(item.packageName, group);
  }
  return [...groups.values()].sort((a,b) => b.latest.receivedAt - a.latest.receivedAt);
}

export const pageSizes = [10,30,50,100,200] as const;

export function readPageSize(saved: string | null) {
  return pageSizes.find(size=>String(size)===saved) ?? 30;
}

export function pageRange(total: number, requested: number, size: number) {
  const pages = Math.max(1,Math.ceil(total/size));
  const page = Math.min(Math.max(1,requested),pages);
  return { page, pages, start:total ? (page-1)*size+1 : 0, end:Math.min(total,page*size) };
}
