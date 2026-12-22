import { addSlaMinutes, slaMinutesBetween } from './sla-calendar';

/** IST wall time -> Date. */
const ist = (s: string) => new Date(`${s}+05:30`);

describe('SLA calendar', () => {
  it('adds plain minutes on the 24x7 calendar', () => {
    expect(addSlaMinutes(ist('2026-12-26T23:30:00'), 60, 'ALWAYS_24X7')).toEqual(ist('2026-12-27T00:30:00'));
  });

  it('counts only business hours (Mon–Sat 8–20 IST)', () => {
    // Monday 10:00 + 4 h = 14:00 the same day
    expect(addSlaMinutes(ist('2026-12-21T10:00:00'), 240, 'BUSINESS_HOURS')).toEqual(ist('2026-12-21T14:00:00'));
    // Monday 19:00 + 2 h -> 1 h left Monday, 1 h Tuesday -> Tuesday 09:00
    expect(addSlaMinutes(ist('2026-12-21T19:00:00'), 120, 'BUSINESS_HOURS')).toEqual(ist('2026-12-22T09:00:00'));
    // Before opening: clock starts at 08:00
    expect(addSlaMinutes(ist('2026-12-21T06:00:00'), 30, 'BUSINESS_HOURS')).toEqual(ist('2026-12-21T08:30:00'));
  });

  it('skips Sundays and holidays', () => {
    // Saturday 19:30 + 60 min -> 30 min Saturday, Sunday skipped -> Monday 08:30
    expect(addSlaMinutes(ist('2026-12-26T19:30:00'), 60, 'BUSINESS_HOURS')).toEqual(ist('2026-12-28T08:30:00'));
    // Christmas (Friday) as a holiday: Thursday 19:00 + 2 h -> Saturday 09:00
    const holidays = new Set(['2026-12-25']);
    expect(
      addSlaMinutes(ist('2026-12-24T19:00:00'), 120, 'BUSINESS_HOURS', undefined, holidays),
    ).toEqual(ist('2026-12-26T09:00:00'));
  });

  it('measures elapsed SLA minutes, consistent with adding', () => {
    expect(slaMinutesBetween(ist('2026-12-21T19:00:00'), ist('2026-12-22T09:00:00'), 'BUSINESS_HOURS')).toBe(120);
    expect(slaMinutesBetween(ist('2026-12-26T19:30:00'), ist('2026-12-28T08:30:00'), 'BUSINESS_HOURS')).toBe(60);
    expect(slaMinutesBetween(ist('2026-12-21T10:00:00'), ist('2026-12-21T09:00:00'), 'BUSINESS_HOURS')).toBe(0);
    expect(slaMinutesBetween(ist('2026-12-21T10:00:00'), ist('2026-12-21T11:30:00'), 'ALWAYS_24X7')).toBe(90);
    const start = ist('2026-12-23T15:10:00');
    const due = addSlaMinutes(start, 1440, 'BUSINESS_HOURS');
    expect(slaMinutesBetween(start, due, 'BUSINESS_HOURS')).toBe(1440);
  });
});
