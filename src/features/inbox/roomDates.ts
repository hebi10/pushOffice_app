export type RoomDates = { fromDay: string; throughDay: string };
type Draft = Partial<RoomDates> & { mode: 'day' | 'period' };

export function dateDraft(value?: RoomDates): Draft {
  return { mode: value && value.fromDay !== value.throughDay ? 'period' : 'day', ...value };
}

// Calendar emits local YYYY-MM-DD strings. Keep them as calendar dates until the native query.
export function chooseRoomDay(draft: Draft, day: string): Draft {
  const { mode, fromDay, throughDay } = draft;
  if (mode === 'day') return { mode, fromDay: day, throughDay: day };
  if (!fromDay || throughDay || day < fromDay) return { mode, fromDay: day };
  return { mode, fromDay, throughDay: day };
}

export function selectedRoomDates({ fromDay, throughDay }: Draft): RoomDates | undefined {
  return fromDay && throughDay && throughDay >= fromDay ? { fromDay, throughDay } : undefined;
}
