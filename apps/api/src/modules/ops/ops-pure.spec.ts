import { DEFAULT_SCORECARD_RULES, ScorecardMetrics } from '@anexticket/shared';
import { csvCell, istStamp, toCsv } from './reports.service';
import { scoreFor } from './scorecard.service';

const base: ScorecardMetrics = {
  completed: 20,
  onTimePct: 100,
  ratingAvg: 5,
  ratedCount: 20,
  firstVisitFixPct: 100,
  complaints: 0,
  complaintRatePct: 0,
  moves: 0,
  movesRatePct: 0,
};

describe('scoreFor', () => {
  it('gives 100 / TOP for a perfect partner', () => {
    expect(scoreFor(base, DEFAULT_SCORECARD_RULES)).toEqual({ score: 100, band: 'TOP' });
  });

  it('shows NEW below the minimum completed', () => {
    expect(scoreFor({ ...base, completed: 9 }, DEFAULT_SCORECARD_RULES)).toEqual({ score: null, band: 'NEW' });
  });

  it('weights each measure and picks the band', () => {
    // 30*0.5 + 25*0.75 + 15*0.5 + 15*0.5 + 15*1 = 63.75
    const m = { ...base, onTimePct: 50, ratingAvg: 4, firstVisitFixPct: 50, complaintRatePct: 50 };
    expect(scoreFor(m, DEFAULT_SCORECARD_RULES)).toEqual({ score: 64, band: 'GOOD' });
    expect(scoreFor({ ...m, onTimePct: 0, ratingAvg: 1 }, DEFAULT_SCORECARD_RULES).band).toBe('ACTION');
  });

  it('drops a measure with no data and shares its weight', () => {
    // No ratings: the other four (all perfect) carry the whole score
    expect(scoreFor({ ...base, ratingAvg: null, ratedCount: 0 }, DEFAULT_SCORECARD_RULES).score).toBe(100);
    expect(scoreFor({ ...base, ratingAvg: null, onTimePct: 0 }, DEFAULT_SCORECARD_RULES).score).toBe(60); // 30/75 lost
  });
});

describe('report helpers', () => {
  it('neutralises spreadsheet formulas and quotes CSV specials', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+91 98765')).toBe("'+91 98765");
    expect(csvCell('-5')).toBe("'-5");
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell(null)).toBe('');
  });

  it('writes a BOM, a header and CRLF rows', () => {
    const buf = toCsv({ columns: [{ header: 'Name', key: 'n', width: 5 }], rows: [{ n: 'Tamil — தமிழ்' }] });
    const text = buf.toString('utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text.slice(1)).toBe('Name\r\nTamil — தமிழ்\r\n');
  });

  it('formats IST timestamps', () => {
    expect(istStamp(new Date('2026-12-22T18:45:00Z'))).toBe('2026-12-23 00:15');
    expect(istStamp(null)).toBe('');
  });
});
