import type { CalendarEntryResult } from '@/modules/push-office-native';
import type { ScheduleDoc } from '@/src/types';

export type CalendarDraft = { text: string; time?: string; allDay?: boolean; pickedDate?: string };
export type DayMode = 'popup' | 'list';

export function dayView(preference: string | null, opened: boolean) {
  return preference === 'list' ? 'list' : opened ? 'popup' : 'closed';
}

export function editorAction(preview: CalendarEntryResult | undefined, selected: string) {
  switch (preview?.status) {
    case 'needsTime': return 'time';
    case 'detail':
    case 'invalid': return 'detail';
    case 'ready':
      if (!preview.date) return 'wait';
      return preview.date !== selected ? 'confirmDate' : 'save';
    default: return 'wait';
  }
}

export function moveDraft(draft: CalendarDraft, target: string) {
  return draft.text.trim() ? { ...draft, pickedDate: target } : draft;
}

export function clockValue(value: string) {
  const match = /^(\d{1,2}):?(\d{2})$/.exec(value.trim());
  if (!match || Number(match[1]) >= 24 || Number(match[2]) >= 60) return null;
  return match[1].padStart(2, '0') + ':' + match[2];
}

export function byDayTime(a: ScheduleDoc, b: ScheduleDoc) {
  return Number(!!b.isAllDay) - Number(!!a.isAllDay) || a.startAt.toMillis() - b.startAt.toMillis();
}
