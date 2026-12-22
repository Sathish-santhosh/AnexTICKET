/**
 * SLA clock maths (pure, no I/O).
 * - ALWAYS_24X7: plain wall-clock minutes.
 * - BUSINESS_HOURS: only minutes inside the working window (IST, from the
 *   `business_hours` app setting) on working days that are not holidays count.
 * India has no DST, so IST is a fixed UTC+05:30 offset.
 */

export type SlaCalendar = 'ALWAYS_24X7' | 'BUSINESS_HOURS';

export interface BusinessHours {
  /** Local hour the window opens (0–23). */
  startHour: number;
  /** Local hour the window closes (1–24), after startHour. */
  endHour: number;
  /** ISO weekdays that are working days: 1 = Monday … 7 = Sunday. */
  workingDays: number[];
}

export const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  startHour: 8,
  endHour: 20,
  workingDays: [1, 2, 3, 4, 5, 6],
};

const IST_OFFSET_MS = 330 * 60_000;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Safety stop: a year of days (a calendar with no working days would loop forever). */
const MAX_DAYS = 400;

/** IST day key (YYYY-MM-DD) of a local-ms instant. */
function dayKey(localMs: number): string {
  return new Date(localMs).toISOString().slice(0, 10);
}

function isoWeekday(localMs: number): number {
  const d = new Date(localMs).getUTCDay();
  return d === 0 ? 7 : d;
}

function dayStart(localMs: number): number {
  return Math.floor(localMs / DAY) * DAY;
}

function isWorkingDay(localMs: number, hours: BusinessHours, holidays: ReadonlySet<string>): boolean {
  return hours.workingDays.includes(isoWeekday(localMs)) && !holidays.has(dayKey(localMs));
}

/** Adds SLA minutes to `start` on the given calendar. */
export function addSlaMinutes(
  start: Date,
  minutes: number,
  calendar: SlaCalendar,
  hours: BusinessHours = DEFAULT_BUSINESS_HOURS,
  holidays: ReadonlySet<string> = new Set(),
): Date {
  if (calendar === 'ALWAYS_24X7' || minutes <= 0) return new Date(start.getTime() + Math.max(0, minutes) * MINUTE);
  let cursor = start.getTime() + IST_OFFSET_MS;
  let remaining = minutes * MINUTE;
  for (let i = 0; i < MAX_DAYS; i++) {
    const day = dayStart(cursor);
    const open = day + hours.startHour * 60 * MINUTE;
    const close = day + hours.endHour * 60 * MINUTE;
    if (!isWorkingDay(cursor, hours, holidays) || cursor >= close) {
      cursor = day + DAY + hours.startHour * 60 * MINUTE;
      continue;
    }
    if (cursor < open) cursor = open;
    const available = close - cursor;
    if (remaining <= available) return new Date(cursor + remaining - IST_OFFSET_MS);
    remaining -= available;
    cursor = day + DAY + hours.startHour * 60 * MINUTE;
  }
  throw new Error('SLA calendar has no working time');
}

/** SLA minutes elapsed between `from` and `to` on the given calendar (0 if to <= from). */
export function slaMinutesBetween(
  from: Date,
  to: Date,
  calendar: SlaCalendar,
  hours: BusinessHours = DEFAULT_BUSINESS_HOURS,
  holidays: ReadonlySet<string> = new Set(),
): number {
  if (to.getTime() <= from.getTime()) return 0;
  if (calendar === 'ALWAYS_24X7') return Math.floor((to.getTime() - from.getTime()) / MINUTE);
  const end = to.getTime() + IST_OFFSET_MS;
  let cursor = from.getTime() + IST_OFFSET_MS;
  let total = 0;
  for (let i = 0; i < MAX_DAYS && cursor < end; i++) {
    const day = dayStart(cursor);
    if (isWorkingDay(cursor, hours, holidays)) {
      const open = day + hours.startHour * 60 * MINUTE;
      const close = day + hours.endHour * 60 * MINUTE;
      const a = Math.max(cursor, open);
      const b = Math.min(end, close);
      if (b > a) total += b - a;
    }
    cursor = day + DAY;
  }
  return Math.floor(total / MINUTE);
}
