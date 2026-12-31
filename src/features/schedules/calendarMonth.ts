export type MonthSpan = { key: string; start: string; last: string; google: boolean };
export type MonthBand = { left: boolean; right: boolean; google: boolean };
export type MonthCell = { lanes: (MonthBand | null)[]; overflow: number };

export function monthCountLabel(total: number, cell?: MonthCell) {
  const more = cell?.overflow ?? 0;
  return more > 0
    ? `총 ${total}건, ${total - more}건 표시, ${more}건 더 보기`
    : `총 ${total}건`;
}

export function lastOccupiedMillis(start: number, end?: number) {
  return end !== undefined && end > start ? end - 1 : start;
}

// Work on consecutive local date keys. The caller has already converted exclusive ends
// to their final occupied day. Nothing from the title or the notification is returned.
export function monthBands(days: string[], spans: MonthSpan[]) {
  const cells = new Map<string, MonthCell>();
  if (!days.length) return cells;
  const firstWeekday = new Date(days[0] + 'T12:00:00').getDay();
  const ordered = spans.slice().sort((a, b) =>
    a.start.localeCompare(b.start) || b.last.localeCompare(a.last) || a.key.localeCompare(b.key));
  let previous: (MonthSpan | null)[] = [null, null];
  for (let i = 0; i < days.length; i++) {
    const date = days[i];
    const weekday = (firstWeekday + i) % 7;
    const active = ordered.filter(row => row.start <= date && row.last >= date);
    // Keep continuing spans in the same lane. A Sunday starts a fresh row.
    const slots = previous.map(row => weekday && row && row.last >= date ? row : null);
    for (const row of active) {
      const hole = slots.indexOf(null);
      if (hole < 0) break;
      if (!slots.includes(row)) slots[hole] = row;
    }
    const lanes = slots.map((row, lane) => row && ({
      left: weekday !== 0 && previous[lane] === row,
      right: weekday !== 6 && i + 1 < days.length && row.last > date,
      google: row.google,
    }));
    cells.set(date, { lanes, overflow: Math.max(0, active.length - 2) });
    previous = slots;
  }
  return cells;
}
