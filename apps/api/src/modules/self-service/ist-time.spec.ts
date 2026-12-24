import { istDateStart, istDayStart, istMonthKeys, istMonthStart, istToday, round1 } from './ist-time';

describe('ist-time', () => {
  it('starts the month in IST, not UTC', () => {
    // 2026-12-31 20:00 UTC is already 2027-01-01 01:30 IST
    const now = new Date('2026-12-31T20:00:00Z');
    expect(istMonthStart(now).toISOString()).toBe('2026-12-31T18:30:00.000Z');
    expect(istMonthStart(now, 1).toISOString()).toBe('2026-11-30T18:30:00.000Z');
  });

  it('crosses the year when counting back', () => {
    const now = new Date('2027-02-10T06:00:00Z');
    expect(istMonthKeys(now, 4)).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });

  it('starts the day in IST', () => {
    const now = new Date('2026-12-24T19:00:00Z'); // 25 Dec 00:30 IST
    expect(istDayStart(now).toISOString()).toBe('2026-12-24T18:30:00.000Z');
    expect(istToday(now).toISOString()).toBe('2026-12-25T00:00:00.000Z');
  });

  it('turns an IST date into its UTC start instant', () => {
    expect(istDateStart('2026-12-01').toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(istDateStart('2026-12-31', 1).toISOString()).toBe('2026-12-31T18:30:00.000Z');
  });

  it('rounds to one decimal', () => {
    expect(round1(4.267)).toBe(4.3);
    expect(round1(null)).toBeNull();
    expect(round1(Number.NaN)).toBeNull();
  });
});
