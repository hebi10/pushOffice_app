import { Timestamp } from 'firebase/firestore';
import type { NativeSchedule } from '../../../modules/push-office-native';
import type { ScheduleDoc } from '../../types';
import { normalizeScheduleCategory } from './scheduleCategories.mjs';
import { normalizeReminderOffsets, normalizeCompletedAt } from './scheduleReminders.mjs';
import { normalizeExcludedStarts } from './scheduleOccurrences.mjs';
type TimestampInput = number | Date | {
    seconds: number;
    nanoseconds?: number;
} | {
    toMillis(): number;
};
export function epoch(value: unknown, fallback = 0): number {
    if (typeof value === 'number' && Number.isFinite(value))
        return value;
    if (value instanceof Date)
        return value.getTime();
    if (value && typeof value === 'object') {
        const input = value as Exclude<TimestampInput, number | Date>;
        if ('toMillis' in input)
            return input.toMillis();
        if ('seconds' in input)
            return input.seconds * 1000 + (input.nanoseconds ?? 0) / 1e6;
    }
    return fallback;
}
export function toNativeSchedule(value: object): NativeSchedule {
    const s = value as Partial<ScheduleDoc> & {timezone?:string};
    const anchorZone = s.anchorZone ?? s.timezone;
    return {
        ...(anchorZone ? { anchorZone } : {}),
        id: s.id ?? '', userId: s.userId ?? 'local', type: s.type ?? 'schedule', title: s.title ?? '',
        startAt: epoch(s.startAt), endAt: s.endAt == null ? null : epoch(s.endAt), isAllDay: s.isAllDay ?? false,
        ...(s.location === undefined ? {} : { location: s.location ?? null }),
        ...(s.meetingUrl === undefined ? {} : { meetingUrl: s.meetingUrl ?? null }),
        ...(s.notes === undefined ? {} : { notes: s.notes ?? null }),
        ...(s.category === undefined ? {} : { category: normalizeScheduleCategory(s.category) }),
        ...(s.reminderOffsets === undefined ? {} : { reminderOffsets: normalizeReminderOffsets(s.reminderOffsets) }),
        ...(s.completedAt === undefined ? {} : { completedAt: normalizeCompletedAt(s.completedAt) }),
        ...(s.originId != null && s.originAt != null ? {originId: s.originId, originAt: s.originAt} : {}),
        ...(s.excludedStarts === undefined ? {} : { excludedStarts: normalizeExcludedStarts(s.excludedStarts) }),
        repeatType: s.repeatType ?? 'none', notificationEnabled: s.notificationEnabled ?? false,
        notificationId: s.notificationId ?? null, sourceText: s.sourceText ?? '',
        createdAt: epoch(s.createdAt, Date.now()), updatedAt: epoch(s.updatedAt, Date.now()),
    };
}
export function hydrateSchedule(s: NativeSchedule): ScheduleDoc {
    return { ...s, type: s.type === 'reminder' || s.type === 'memo' ? s.type : 'schedule',
        startAt: Timestamp.fromMillis(s.startAt), endAt: s.endAt == null ? null : Timestamp.fromMillis(s.endAt),
        createdAt: Timestamp.fromMillis(s.createdAt), updatedAt: Timestamp.fromMillis(s.updatedAt) };
}
type WallTime = { year: number; month: number; day: number; hour: number; minute: number; second: number; millisecond: number };
const zoneFormats = new Map<string, Intl.DateTimeFormat>();
function zonedFields(epochMs: number, zone: string): WallTime {
    let format = zoneFormats.get(zone);
    if (!format) {
        format = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
        zoneFormats.set(zone, format);
    }
    const parts = Object.fromEntries(format.formatToParts(epochMs).map(p => [p.type, p.value]));
    return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second), millisecond: ((epochMs % 1000) + 1000) % 1000 };
}
/** Civil-day math avoids device timezone and daylight-saving offsets. */
function civilDay(wall: WallTime): number {
    return Math.floor(Date.UTC(wall.year, wall.month - 1, wall.day) / 86400000);
}
function wallEpoch(wall: WallTime): number {
    return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second, wall.millisecond);
}
/** Match java.time.atZone: earlier instant in overlaps; shift forward by the actual gap. */
function zonedEpoch(wall: WallTime, zone: string): number {
    const nominal = wallEpoch(wall);
    const offsets = new Set<number>();
    for (let hours = -48; hours <= 48; hours += 12) {
        const sample = nominal + hours * 3600000;
        offsets.add(wallEpoch(zonedFields(sample, zone)) - sample);
    }
    const candidates = [...offsets].map(offset => nominal - offset);
    const exact = candidates.filter(candidate => wallEpoch(zonedFields(candidate, zone)) === nominal);
    if (exact.length) return Math.min(...exact);
    // A missing wall time maps forward using the pre-transition offset, as ZonedDateTime does.
    const shifted = candidates.map(candidate => ({ candidate, delta: wallEpoch(zonedFields(candidate, zone)) - nominal })).filter(x => x.delta > 0).sort((a, b) => a.delta - b.delta);
    if (!shifted.length) throw new Error(`시간대를 변환할 수 없습니다: ${zone}`);
    return shifted[0].candidate;
}
/** Projection changes only view copies. Native canonical anchor zones remain unchanged. End is exclusive. */
export function projectOccurrences(records: NativeSchedule[], start: Date, end: Date, calendar = false): NativeSchedule[] {
    const result: NativeSchedule[] = [];
    const rangeStart = start.getTime();
    const rangeEnd = end.getTime();
    if (rangeStart >= rangeEnd) return result;
    const instants = new Map<string,number>();
    function instant(wall: WallTime, zone: string) {
        const key = zone + '/' + wallEpoch(wall);
        const cached = instants.get(key);
        if (cached !== undefined) return cached;
        const value = zonedEpoch(wall, zone);
        instants.set(key, value);
        return value;
    }
    for (const record of records) {
        // Only calendars include ongoing events. A midnight end is exclusive.
        const duration = calendar && record.endAt != null ? Math.max(0,record.endAt-record.startAt-1) : 0;
        // A repeating span can outlast its cycle. Include the latest ongoing occurrence
        // without expanding decades of overlaps from an imported long-running series.
        const cycle = {none: Infinity, daily: 2, weekly: 8, monthly: 32, yearly: 367}[record.repeatType];
        const from = Math.max(record.startAt, rangeStart-Math.min(duration, cycle*86400000));
        const excluded = new Set(record.excludedStarts ?? []);
        const until = record.repeatType !== 'none' && record.completedAt != null
            ? Math.min(rangeEnd, Math.max(record.startAt, record.completedAt) + 1) : rangeEnd;
        if (from >= until) continue;
        if (record.repeatType === 'none') {
            if (record.startAt >= from && record.startAt < until) result.push({ ...record });
            continue;
        }
        // Only old records without zone metadata fall back to the actual device zone, never an inferred location.
        const zone = record.anchorZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
        const anchor = zonedFields(record.startAt, zone);
        const first = zonedFields(from, zone);
        const last = zonedFields(until, zone);
        if (record.repeatType === 'daily' || record.repeatType === 'weekly') {
            const anchorDay = civilDay(anchor);
            const firstDay = Math.max(anchorDay, civilDay(first) - 1);
            const lastDay = civilDay(last) + 1;
            for (let day = firstDay; day <= lastDay; day++) {
                if (record.repeatType === 'weekly' && (day - anchorDay) % 7 !== 0) continue;
                const candidateDay = new Date(day * 86400000);
                const occurrence = instant({
                    ...anchor,
                    year: candidateDay.getUTCFullYear(),
                    month: candidateDay.getUTCMonth() + 1,
                    day: candidateDay.getUTCDate(),
                }, zone);
                if (occurrence >= record.startAt && occurrence >= from && occurrence < until && !excluded.has(occurrence)) {
                    result.push({ ...record, startAt: occurrence,
                        endAt: record.endAt == null ? null : occurrence + record.endAt - record.startAt });
                }
            }
            continue;
        }
        const firstMonth = first.year * 12 + first.month - 1;
        const lastMonth = last.year * 12 + last.month - 1;
        for (let index = firstMonth; index <= lastMonth; index++) {
            const year = Math.floor(index / 12); const month = index % 12 + 1;
            if (record.repeatType === 'yearly' && month !== anchor.month) continue;
            const day = Math.min(anchor.day, new Date(Date.UTC(year, month, 0)).getUTCDate());
            const occurrence = instant({ ...anchor, year, month, day }, zone);
            if (occurrence >= record.startAt && occurrence >= from && occurrence < until && !excluded.has(occurrence)) {
                result.push({ ...record, startAt: occurrence, endAt: record.endAt == null ? null : occurrence + record.endAt - record.startAt });
            }
        }
    }
    return result.sort((a, b) => a.startAt - b.startAt);
}

/** Next card has no view horizon: calculate one occurrence per immutable series anchor. */
export function nextOccurrence(record: NativeSchedule, now: number): NativeSchedule | null {
    if (record.completedAt != null) return null;
    const excluded = new Set(record.excludedStarts ?? []);
    if (record.startAt >= now && !excluded.has(record.startAt)) return { ...record };
    if (record.repeatType === 'none') return null;
    const zone = record.anchorZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    const anchor = zonedFields(record.startAt, zone);
    const reference = zonedFields(Math.max(now, record.startAt), zone);
    if (record.repeatType === 'daily' || record.repeatType === 'weekly') {
        const daysPerStep = record.repeatType === 'weekly' ? 7 : 1;
        const anchorDay = civilDay(anchor);
        let step = Math.max(0, Math.floor((civilDay(reference) - anchorDay) / daysPerStep));
        for (;;) {
            const candidateDay = new Date((anchorDay + step * daysPerStep) * 86400000);
            const startAt = zonedEpoch({ ...anchor, year: candidateDay.getUTCFullYear(),
                month: candidateDay.getUTCMonth() + 1, day: candidateDay.getUTCDate() }, zone);
            if (startAt > 253402300799999) return null;
            if (startAt >= now && startAt >= record.startAt && !excluded.has(startAt)) return { ...record, startAt,
                endAt: record.endAt == null ? null : startAt + record.endAt - record.startAt };
            step++;
        }
    }
    let monthIndex = record.repeatType === 'yearly' ? reference.year * 12 + anchor.month - 1 : reference.year * 12 + reference.month - 1;
    const step = record.repeatType === 'yearly' ? 12 : 1;
    for (;;) {
        const year = Math.floor(monthIndex / 12); const month = monthIndex % 12 + 1;
        const day = Math.min(anchor.day, new Date(Date.UTC(year, month, 0)).getUTCDate());
        const startAt = zonedEpoch({ ...anchor, year, month, day }, zone);
        if (startAt > 253402300799999) return null;
        if (startAt >= now && startAt >= record.startAt && !excluded.has(startAt)) return { ...record, startAt, endAt: record.endAt == null ? null : startAt + record.endAt - record.startAt };
        monthIndex += step;
    }
}
export function nextSchedule(records: NativeSchedule[], now: number): NativeSchedule | null {
    return records.map(record => nextOccurrence(record, now)).filter((record): record is NativeSchedule => record !== null).sort((a, b) => a.startAt - b.startAt)[0] ?? null;
}

/** Query refreshes replace object references even if the persisted row did not change. */
export function refreshDraft(sameTarget: boolean, sameVersion: boolean, dirty: boolean) {
    return !sameTarget || (!sameVersion && !dirty);
}
