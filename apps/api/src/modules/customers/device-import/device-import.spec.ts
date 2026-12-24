import { parseCsv } from './csv';
import { cellText, parseImportDate, siteDisplayNames, tableToRows } from './device-import.service';

describe('device import: CSV reader', () => {
  it('keeps values as text and handles quotes, embedded commas, newlines and a BOM', () => {
    const csv = '\uFEFFSite,Device type,Serial number,Notes\r\n"Head Office, Chennai",Dome Camera,000123,"Lobby ""north""\nwall"\r\n';
    expect(parseCsv(csv)).toEqual([
      ['Site', 'Device type', 'Serial number', 'Notes'],
      ['Head Office, Chennai', 'Dome Camera', '000123', 'Lobby "north"\nwall'],
    ]);
  });

  it('detects semicolon and tab delimiters from the header line', () => {
    expect(parseCsv('Site;Device type\nA;NVR')).toEqual([['Site', 'Device type'], ['A', 'NVR']]);
    expect(parseCsv('Site\tDevice type\nA\tNVR')).toEqual([['Site', 'Device type'], ['A', 'NVR']]);
  });
});

describe('device import: cells, dates and headers', () => {
  it('reads exceljs rich text, formulas, hyperlinks and dates as text', () => {
    expect(cellText({ richText: [{ text: 'Dome ' }, { text: 'Camera' }] })).toBe('Dome Camera');
    expect(cellText({ formula: 'A1', result: 4 } as never)).toBe('4');
    expect(cellText({ text: 'Link', hyperlink: 'https://x' })).toBe('Link');
    expect(cellText(new Date(Date.UTC(2026, 0, 5)))).toBe('2026-01-05');
    expect(cellText(null)).toBe('');
  });

  it('accepts ISO and Indian date formats and rejects impossible dates', () => {
    expect(parseImportDate('2026-01-05')).toEqual({ iso: '2026-01-05' });
    expect(parseImportDate('05-01-2026')).toEqual({ iso: '2026-01-05' });
    expect(parseImportDate('5/1/2026')).toEqual({ iso: '2026-01-05' });
    expect(parseImportDate('31-02-2026').error).toBe('Not a real date');
    expect(parseImportDate('Jan 5 2026').error).toMatch(/YYYY-MM-DD/);
    expect(parseImportDate('')).toEqual({});
  });

  it('matches headings loosely (case, asterisks, aliases) and drops blank rows', () => {
    const rows = tableToRows([
      ['', ''],
      ['Site *', 'DEVICE TYPE *', 'Qty', 'Serial No', 'Unknown column'],
      ['HQ', 'NVR', '2', 'SN-1', 'ignored'],
      ['', '', '', '', ''],
      ['HQ', 'Dome Camera', '', '', ''],
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ rowNumber: 3, values: { site: 'HQ', deviceType: 'NVR', quantity: '2', serialNo: 'SN-1', brand: '' } });
    expect(rows[1].rowNumber).toBe(5);
  });

  it('names the missing required columns', () => {
    expect(() => tableToRows([['Site', 'Brand'], ['HQ', 'Bosch']])).toThrow(/Device type/);
  });
});

describe('device import: site names', () => {
  it('keeps labels unique by adding the city, then the pincode', () => {
    const names = siteDisplayNames([
      { id: '1', label: 'Head Office', city: 'Chennai', pincode: '600001' },
      { id: '2', label: 'Branch', city: 'Madurai', pincode: '625001' },
      { id: '3', label: 'branch', city: 'Salem', pincode: '636001' },
      { id: '4', label: 'Store', city: 'Coimbatore', pincode: '641001' },
      { id: '5', label: 'Store', city: 'Coimbatore', pincode: '641002' },
    ]);
    expect([...names.values()]).toEqual([
      'Head Office',
      'Branch (Madurai)',
      'branch (Salem)',
      'Store (Coimbatore 641001)',
      'Store (Coimbatore 641002)',
    ]);
  });
});
