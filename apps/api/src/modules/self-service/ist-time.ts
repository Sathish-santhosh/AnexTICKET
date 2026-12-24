/** India Standard Time is UTC+05:30 all year (no daylight saving). */
export const IST_OFFSET_MS = 330 * 60_000;

/** Start of the IST calendar month `monthsBack` months before `now`, as a UTC instant. */
export function istMonthStart(now: Date, monthsBack = 0): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - monthsBack, 1) - IST_OFFSET_MS);
}

/** Start of the IST calendar day containing `now`, as a UTC instant. */
export function istDayStart(now: Date): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS);
}

/** Start of an IST calendar date given as YYYY-MM-DD, as a UTC instant; `plusDays` moves it. */
export function istDateStart(isoDay: string, plusDays = 0): Date {
  const [y, m, d] = isoDay.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + plusDays) - IST_OFFSET_MS);
}

/** Today's IST date as a UTC-midnight Date, matching Postgres DATE columns read by Prisma. */
export function istToday(now: Date): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}

/** YYYY-MM keys of the last `count` IST months, oldest first. */
export function istMonthKeys(now: Date, count: number): string[] {
  const keys: string[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const start = new Date(istMonthStart(now, back).getTime() + IST_OFFSET_MS);
    keys.push(`${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return keys;
}

/** Rounds to one decimal place; null stays null. */
export function round1(value: number | null | undefined): number | null {
  return value === null || value === undefined || Number.isNaN(value) ? null : Math.round(value * 10) / 10;
}
