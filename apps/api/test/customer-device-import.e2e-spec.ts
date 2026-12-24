import { INestApplication } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, purgeCustomers, registerCustomer, setTestEnv } from './helpers/phase3';

/** Bulk product upload: Excel template, CSV/XLSX preview, import of valid rows, duplicate skipping. */
describe('Customer bulk product upload (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cust: { token: string; userId: string };
  let other: { token: string; userId: string };
  const userIds: string[] = [];
  const suffix = Date.now().toString().slice(-7);
  let siteHq = '';

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const upload = (token: string, body: Buffer | string, fileName: string, dryRun: boolean) =>
    http()
      .post(`/api/v1/customers/me/devices/import?dryRun=${dryRun}`)
      .set(auth(token))
      .attach('file', Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8'), fileName);

  const site = (label: string, pincode: string) => ({
    label,
    addressLine: '12 Second Avenue, Anna Nagar',
    city: 'Chennai',
    state: 'Tamil Nadu',
    pincode,
    latitude: 13.085,
    longitude: 80.2101,
  });

  beforeAll(async () => {
    setTestEnv();
    process.env.OUTBOX_POLL_MS = '0';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    cust = await registerCustomer(app, `+91973${suffix}`, 'Import Customer');
    other = await registerCustomer(app, `+91974${suffix}`, 'Other Customer');
    userIds.push(cust.userId, other.userId);
  });

  afterAll(async () => {
    await purgeCustomers(prisma, userIds);
    await app.close();
  });

  it('asks for a site before offering the template or accepting a file', async () => {
    const res = await http().get('/api/v1/customers/me/devices/import/template').set(auth(cust.token)).expect(409);
    expect(res.body.error.code).toBe('NO_SITES');
  });

  it('builds an Excel template with own sites, device types and brands as dropdowns', async () => {
    siteHq = (await http().post('/api/v1/customers/me/sites').set(auth(cust.token)).send(site('Head Office', '600040')).expect(201)).body.data.id;
    await http().post('/api/v1/customers/me/sites').set(auth(cust.token)).send(site('Warehouse', '600017')).expect(201);
    await http().post('/api/v1/customers/me/sites').set(auth(other.token)).send(site('Secret Site', '600001')).expect(201);

    const res = await http().get('/api/v1/customers/me/devices/import/template').set(auth(cust.token)).expect(200);
    expect(res.body.data.fileName).toMatch(/\.xlsx$/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(res.body.data.contentBase64, 'base64') as unknown as ExcelJS.Buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Products', 'How to fill', 'Lists']);
    const products = wb.getWorksheet('Products')!;
    expect(products.getRow(1).getCell(1).value).toBe('Site *');
    expect(products.getCell('A2').dataValidation?.type).toBe('list');
    const lists = wb.getWorksheet('Lists')!;
    expect(lists.state).toBe('hidden');
    const sitesInList = [lists.getCell('A2').value, lists.getCell('A3').value];
    expect(sitesInList).toEqual(['Head Office', 'Warehouse']); // never another customer's site
    expect([lists.getCell('B2').value, lists.getCell('B5').value]).toEqual(['CCTV', 'AFAS']);
  });

  it('previews a CSV without saving: per-row errors, category check and duplicate serials', async () => {
    const csv = [
      'Site,Category,Device type,Brand,Model,Serial number,Quantity,Install date,Warranty till,Notes',
      'Head Office,CCTV,IP / Dome / Bullet Camera,Hikvision,DS-2CD,SN-0001,1,2026-01-05,2028-01-05,Lobby',
      'warehouse,,dvr_nvr,,,"000123",1,05-01-2026,,',
      'Head Office,AFAS,IP / Dome / Bullet Camera,,,,1,,,',
      'Unknown Site,,Teleporter,Acme,,,0,31-02-2026,,',
      'Head Office,,ip / dome / bullet camera,,,sn-0001,1,,,',
      'Head Office,,Fire Alarm Control Panel,,,,3,2026-03-01,2026-02-01,',
      ',,,,,,,,,',
    ].join('\r\n');
    const res = await upload(cust.token, csv, 'products.csv', true).expect(200);
    const r = res.body.data;
    expect(r).toMatchObject({ dryRun: true, totalRows: 6, validCount: 2, createdCount: 0, errorCount: 3, duplicateCount: 1 });
    const byRow = Object.fromEntries(r.rows.map((row: { rowNumber: number }) => [row.rowNumber, row]));
    expect(byRow[2]).toMatchObject({ status: 'VALID', resolved: { siteLabel: 'Head Office', deviceTypeName: 'IP / Dome / Bullet Camera', productLine: 'CCTV', brandName: 'Hikvision' } });
    expect(byRow[3]).toMatchObject({ status: 'VALID', values: { serialNo: '000123' }, resolved: { deviceTypeName: 'DVR / NVR Recorder' } }); // code match, leading zeros kept
    expect(byRow[4].errors[0]).toMatchObject({ field: 'category' });
    const row5Fields = byRow[5].errors.map((e: { field: string }) => e.field).sort();
    expect(row5Fields).toEqual(['brand', 'deviceType', 'installDate', 'quantity', 'site']);
    expect(byRow[6]).toMatchObject({ status: 'DUPLICATE', errors: [{ field: 'serialNo', message: 'Same serial number as row 2' }] });
    expect(byRow[7].errors[0]).toMatchObject({ field: 'warrantyTill' });

    const devices = await http().get('/api/v1/customers/me/devices').set(auth(cust.token)).expect(200);
    expect(devices.body.data).toHaveLength(0);
  });

  it('imports the valid rows of an XLSX and skips serials already saved at the site', async () => {
    // Existing device with a serial, added one at a time
    const types = (await http().get('/api/v1/catalog').set(auth(cust.token)).expect(200)).body.data.deviceTypes as Array<{ id: string; name: string }>;
    const nvr = types.find((t) => t.name === 'DVR / NVR Recorder')!;
    await http().post('/api/v1/customers/me/devices').set(auth(cust.token)).send({ siteId: siteHq, deviceTypeId: nvr.id, serialNo: 'NVR-EXISTING' }).expect(201);

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Products');
    ws.addRow(['Site *', 'Device type *', 'Serial number', 'Quantity', 'Install date']);
    ws.addRow(['Head Office', 'DVR / NVR Recorder', 'nvr-existing', 1, null]);
    ws.addRow(['Head Office', 'IP / Dome / Bullet Camera', 'CAM-1', 4, new Date(Date.UTC(2026, 5, 1))]);
    ws.addRow(['Warehouse', 'Fire Alarm Control Panel', { richText: [{ text: 'FAP-' }, { text: '9' }] }, null, '2026-07-01']);
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());

    const res = await upload(cust.token, xlsx, 'products.xlsx', false).expect(200);
    const r = res.body.data;
    expect(r).toMatchObject({ dryRun: false, totalRows: 3, createdCount: 2, duplicateCount: 1, errorCount: 0 });
    expect(r.rows.map((row: { status: string }) => row.status)).toEqual(['DUPLICATE', 'CREATED', 'CREATED']);

    const devices = (await http().get('/api/v1/customers/me/devices').set(auth(cust.token)).expect(200)).body.data as Array<{
      serialNo: string | null;
      quantity: number;
      installDate: string | null;
      deviceType: { name: string; productLine: string | null };
    }>;
    expect(devices).toHaveLength(3);
    const cam = devices.find((d) => d.serialNo === 'CAM-1')!;
    expect(cam).toMatchObject({ quantity: 4, installDate: '2026-06-01', deviceType: { name: 'IP / Dome / Bullet Camera', productLine: 'CCTV' } });
    expect(devices.find((d) => d.serialNo === 'FAP-9')?.deviceType.productLine).toBe('AFAS');

    // Audited once for the whole file
    const audit = await prisma.auditLog.findFirst({ where: { action: 'CUSTOMER_DEVICES_IMPORTED', actorUserId: cust.userId } });
    expect(audit).not.toBeNull();
  });

  it('rejects unsupported, broken or malformed files with a clear reason', async () => {
    expect((await upload(cust.token, 'x', 'old.xls', true).expect(422)).body.error.code).toBe('IMPORT_UNSUPPORTED_FILE');
    expect((await upload(cust.token, 'not a zip', 'fake.xlsx', true).expect(422)).body.error.code).toBe('IMPORT_INVALID_FILE');
    const missing = await upload(cust.token, 'Site,Brand\nHead Office,Bosch\n', 'p.csv', true).expect(422);
    expect(missing.body.error).toMatchObject({ code: 'IMPORT_MISSING_COLUMNS' });
    expect(missing.body.error.message).toContain('Device type');
    expect((await upload(cust.token, 'Site,Device type\n', 'p.csv', true).expect(422)).body.error.code).toBe('IMPORT_EMPTY');
    const tooMany = ['Site,Device type', ...Array.from({ length: 1001 }, () => 'Head Office,NVR')].join('\n');
    expect((await upload(cust.token, tooMany, 'big.csv', true).expect(422)).body.error.code).toBe('IMPORT_TOO_MANY_ROWS');
    await http().post('/api/v1/customers/me/devices/import?dryRun=true').set(auth(cust.token)).expect(400);
  });

  it("never matches another customer's site", async () => {
    const res = await upload(cust.token, 'Site,Device type\nSecret Site,DVR_NVR\n', 'p.csv', true).expect(200);
    expect(res.body.data.rows[0]).toMatchObject({ status: 'ERROR', errors: [{ field: 'site' }] });
  });
});
