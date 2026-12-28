import { extname } from 'node:path';
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import {
  customerDeviceSchema,
  DEVICE_IMPORT_COLUMNS,
  DEVICE_IMPORT_MAX_BYTES,
  DEVICE_IMPORT_MAX_ROWS,
  DeviceImportColumnKey,
  DeviceImportResult,
  DeviceImportRow,
  DeviceImportRowError,
  ProductLineOption,
} from '@anexticket/shared';
import { AppException } from '../../../common/exceptions/app-exception';
import { RequestMeta } from '../../../common/types/auth-principal';
import { newId } from '../../../common/utils/uuid';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { ProductLinesService } from '../../catalog/product-lines.service';
import { MAX_DEVICES_PER_CUSTOMER } from '../customers.service';
import { parseCsv } from './csv';

export interface UploadedImportFile {
  originalname: string;
  size: number;
  buffer: Buffer;
}

type RawRow = { rowNumber: number; values: Record<DeviceImportColumnKey, string> };

interface Catalog {
  customerId: string;
  sites: Array<{ id: string; display: string; label: string }>;
  siteByKey: Map<string, { id: string; display: string } | 'AMBIGUOUS'>;
  typeByKey: Map<string, { id: string; name: string; productLine: string | null }>;
  types: Array<{ name: string; productLine: string | null }>;
  brandByKey: Map<string, { id: string; name: string }>;
  brands: string[];
  /** Active product lines, in display order. */
  lines: ProductLineOption[];
}

const TEMPLATE_SHEET = 'Products';
const LISTS_SHEET = 'Lists';
const TEMPLATE_ROWS = DEVICE_IMPORT_MAX_ROWS + 1;

const HEADER_ALIASES: Partial<Record<DeviceImportColumnKey, string[]>> = {
  site: ['sitename', 'location'],
  category: ['productline', 'productcategory'],
  deviceType: ['type', 'product', 'producttype'],
  serialNo: ['serial', 'serialno', 'slno'],
  quantity: ['qty'],
  installDate: ['installed', 'installationdate', 'installedon'],
  warrantyTill: ['warranty', 'warrantyend', 'warrantyexpiry', 'warrantyupto'],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

function headerKey(header: string): DeviceImportColumnKey | null {
  const h = norm(header);
  if (!h) return null;
  for (const col of DEVICE_IMPORT_COLUMNS) {
    if (h === norm(col.header) || h === norm(col.key) || HEADER_ALIASES[col.key]?.includes(h)) return col.key;
  }
  return null;
}

function isoFromDate(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** Text of an exceljs cell value: rich text, formulas, hyperlinks and dates included. */
export function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return isoFromDate(value);
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((r) => r.text).join('').trim();
    if ('result' in value) return cellText((value.result ?? null) as ExcelJS.CellValue);
    if ('text' in value && typeof value.text === 'string') return value.text.trim();
  }
  return '';
}

/** YYYY-MM-DD, or Indian DD-MM-YYYY / DD/MM/YYYY / DD.MM.YYYY. */
export function parseImportDate(raw: string): { iso?: string; error?: string } {
  if (!raw) return {};
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(raw))) [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else return { error: 'Use YYYY-MM-DD or DD-MM-YYYY' };
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d || y < 1990 || y > 2100) {
    return { error: 'Not a real date' };
  }
  return { iso: isoFromDate(date) };
}

function emptyValues(): Record<DeviceImportColumnKey, string> {
  return Object.fromEntries(DEVICE_IMPORT_COLUMNS.map((c) => [c.key, ''])) as Record<DeviceImportColumnKey, string>;
}

/** Turns a table (header row first) into keyed rows; blank rows are dropped. */
export function tableToRows(table: string[][], rowNumberOffset = 1): RawRow[] {
  const headerIndex = table.findIndex((r) => r.some((c) => c.trim() !== ''));
  if (headerIndex < 0) throw new AppException('IMPORT_EMPTY', 'The file has no rows.', HttpStatus.UNPROCESSABLE_ENTITY);
  const columns = table[headerIndex].map((h) => headerKey(h));
  const missing = DEVICE_IMPORT_COLUMNS.filter((c) => c.required && !columns.includes(c.key)).map((c) => c.header);
  if (missing.length > 0) {
    throw new AppException(
      'IMPORT_MISSING_COLUMNS',
      `The first row must have the column heading(s): ${missing.join(', ')}. Download the template to see the format.`,
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  const rows: RawRow[] = [];
  for (let i = headerIndex + 1; i < table.length; i += 1) {
    const cells = table[i];
    if (!cells.some((c) => c.trim() !== '')) continue;
    const values = emptyValues();
    columns.forEach((col, idx) => {
      if (col && values[col] === '') values[col] = (cells[idx] ?? '').trim();
    });
    rows.push({ rowNumber: i + rowNumberOffset, values });
  }
  return rows;
}

/** Display names for sites: label, then "label (city)", then "label (city pincode)" when labels repeat. */
export function siteDisplayNames(sites: Array<{ id: string; label: string; city: string; pincode: string }>): Map<string, string> {
  const out = new Map<string, string>();
  const count = (names: string[], n: string) => names.filter((x) => key(x) === key(n)).length;
  const labels = sites.map((s) => s.label);
  const withCity = sites.map((s) => (count(labels, s.label) > 1 ? `${s.label} (${s.city})` : s.label));
  sites.forEach((s, i) => {
    let display = withCity[i];
    if (count(withCity, display) > 1) display = `${s.label} (${s.city} ${s.pincode})`;
    out.set(s.id, display);
  });
  return out;
}

@Injectable()
export class DeviceImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly productLines: ProductLinesService,
  ) {}

  private async requireCustomerId(userId: string): Promise<string> {
    const profile = await this.prisma.customerProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!profile) throw new AppException('CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found', HttpStatus.NOT_FOUND);
    return profile.id;
  }

  private async loadCatalog(userId: string): Promise<Catalog> {
    const customerId = await this.requireCustomerId(userId);
    const [siteRows, typeRows, brandRows] = await Promise.all([
      this.prisma.customerSite.findMany({
        where: { customerId, isActive: true },
        select: { id: true, label: true, city: true, pincode: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.deviceType.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true, serviceCategoryCode: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.brand.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    if (siteRows.length === 0) {
      throw new AppException('NO_SITES', 'Add a site first. Every product must belong to one of your sites.', HttpStatus.CONFLICT);
    }

    const displays = siteDisplayNames(siteRows);
    const sites = siteRows.map((s) => ({ id: s.id, label: s.label, display: displays.get(s.id)! }));
    const siteByKey = new Map<string, { id: string; display: string } | 'AMBIGUOUS'>();
    for (const s of sites) siteByKey.set(key(s.display), { id: s.id, display: s.display });
    // A plain label also matches when only one site has it
    for (const s of sites) {
      const k = key(s.label);
      const existing = siteByKey.get(k);
      if (!existing) siteByKey.set(k, { id: s.id, display: s.display });
      else if (existing !== 'AMBIGUOUS' && existing.id !== s.id) siteByKey.set(k, 'AMBIGUOUS');
    }

    const lines = await this.productLines.active();
    const lineCodes = lines.map((l) => l.code);
    const lineOrder = (line: string | null) => (line && lineCodes.includes(line) ? lineCodes.indexOf(line) : lineCodes.length);
    const types = typeRows
      .map((t) => ({ id: t.id, code: t.code, name: t.name, productLine: t.serviceCategoryCode && lineCodes.includes(t.serviceCategoryCode) ? t.serviceCategoryCode : null }))
      .sort((a, b) => lineOrder(a.productLine) - lineOrder(b.productLine));
    const typeByKey = new Map<string, { id: string; name: string; productLine: string | null }>();
    for (const t of types) {
      typeByKey.set(key(t.name), t);
      typeByKey.set(key(t.code), t);
    }
    const brandByKey = new Map<string, { id: string; name: string }>();
    for (const b of brandRows) {
      brandByKey.set(key(b.name), b);
      brandByKey.set(key(b.code), b);
    }
    return {
      customerId,
      sites,
      siteByKey,
      typeByKey,
      types: types.map((t) => ({ name: t.name, productLine: t.productLine })),
      brandByKey,
      brands: brandRows.map((b) => b.name),
      lines,
    };
  }

  // ---------------------------------------------------------------------------
  // Template
  // ---------------------------------------------------------------------------

  async buildTemplate(userId: string): Promise<{ fileName: string; contentBase64: string; mimeType: string }> {
    const catalog = await this.loadCatalog(userId);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'AnexSECURE';
    wb.created = new Date();

    const sheet = wb.addWorksheet(TEMPLATE_SHEET, { views: [{ state: 'frozen', ySplit: 1 }] });
    const help = wb.addWorksheet('How to fill');
    const lists = wb.addWorksheet(LISTS_SHEET);
    lists.state = 'hidden';

    sheet.columns = DEVICE_IMPORT_COLUMNS.map((c) => ({
      header: c.required ? `${c.header} *` : c.header,
      key: c.key,
      width: c.key === 'notes' ? 36 : c.key === 'site' || c.key === 'deviceType' ? 28 : 18,
    }));
    const header = sheet.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF000066' } };
    header.height = 22;
    DEVICE_IMPORT_COLUMNS.forEach((c, i) => {
      header.getCell(i + 1).note = c.hint;
    });

    // Lists for the dropdowns
    const fill = (col: string, title: string, values: string[]) => {
      lists.getCell(`${col}1`).value = title;
      values.forEach((v, i) => {
        lists.getCell(`${col}${i + 2}`).value = v;
      });
      return `${LISTS_SHEET}!$${col}$2:$${col}$${Math.max(2, values.length + 1)}`;
    };
    const siteRange = fill('A', 'Sites', catalog.sites.map((s) => s.display));
    const categoryRange = fill('B', 'Categories', catalog.lines.map((l) => l.code));
    const typeRange = fill('C', 'Device types', catalog.types.map((t) => t.name));
    const brandRange = fill('D', 'Brands', catalog.brands);

    const col = (k: DeviceImportColumnKey) => DEVICE_IMPORT_COLUMNS.findIndex((c) => c.key === k) + 1;
    const listRule = (range: string, title: string, strict: boolean): ExcelJS.DataValidation => ({
      type: 'list',
      allowBlank: true,
      formulae: [range],
      showErrorMessage: true,
      errorStyle: strict ? 'stop' : 'warning',
      errorTitle: title,
      error: strict ? `Pick a ${title.toLowerCase()} from the list.` : `This ${title.toLowerCase()} is not in our list. It will be reported in the preview.`,
    });
    for (let r = 2; r <= TEMPLATE_ROWS; r += 1) {
      const row = sheet.getRow(r);
      row.getCell(col('site')).dataValidation = listRule(siteRange, 'Site', true);
      row.getCell(col('category')).dataValidation = listRule(categoryRange, 'Category', true);
      row.getCell(col('deviceType')).dataValidation = listRule(typeRange, 'Device type', true);
      row.getCell(col('brand')).dataValidation = listRule(brandRange, 'Brand', false);
      row.getCell(col('quantity')).dataValidation = {
        type: 'whole',
        operator: 'between',
        allowBlank: true,
        formulae: [1, 500],
        showErrorMessage: true,
        errorTitle: 'Quantity',
        error: 'Enter a whole number from 1 to 500.',
      };
      row.getCell(col('model')).numFmt = '@';
      row.getCell(col('serialNo')).numFmt = '@';
      row.getCell(col('installDate')).numFmt = 'yyyy-mm-dd';
      row.getCell(col('warrantyTill')).numFmt = 'yyyy-mm-dd';
    }

    help.columns = [
      { header: 'Column', key: 'column', width: 18 },
      { header: 'Required', key: 'required', width: 10 },
      { header: 'What to enter', key: 'hint', width: 70 },
    ];
    help.getRow(1).font = { bold: true };
    for (const c of DEVICE_IMPORT_COLUMNS) help.addRow({ column: c.header, required: c.required ? 'Yes' : 'No', hint: c.hint });
    help.addRow({});
    help.addRow({ column: 'Categories', hint: catalog.lines.map((l) => `${l.code} = ${l.name}`).join('; ') });
    help.addRow({ column: 'Limits', hint: `Up to ${DEVICE_IMPORT_MAX_ROWS} rows per file, file size up to 5 MB. You can also upload this sheet saved as CSV.` });
    help.addRow({ column: 'Duplicates', hint: 'A row whose serial number is already saved at the same site, or repeats an earlier row, is skipped.' });
    help.addRow({ column: 'Errors', hint: 'Rows with errors are skipped; the rest are saved. You can download the skipped rows with reasons.' });

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return {
      fileName: 'AnexSECURE-product-upload-template.xlsx',
      contentBase64: buffer.toString('base64'),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  // ---------------------------------------------------------------------------
  // Preview / import
  // ---------------------------------------------------------------------------

  private async readFile(file: UploadedImportFile): Promise<RawRow[]> {
    if (!file?.buffer || file.size === 0) {
      throw new AppException('IMPORT_FILE_REQUIRED', 'Choose an .xlsx or .csv file to upload.', HttpStatus.BAD_REQUEST);
    }
    if (file.size > DEVICE_IMPORT_MAX_BYTES) {
      throw new AppException('IMPORT_FILE_TOO_LARGE', 'The file is larger than 5 MB.', HttpStatus.PAYLOAD_TOO_LARGE);
    }
    const ext = extname(file.originalname || '').toLowerCase();
    if (ext === '.xls') {
      throw new AppException('IMPORT_UNSUPPORTED_FILE', 'Old .xls files are not supported. Save the file as .xlsx or .csv and upload again.', HttpStatus.UNPROCESSABLE_ENTITY);
    }

    let table: string[][];
    if (ext === '.xlsx') {
      const isZip = file.buffer.length > 4 && file.buffer.readUInt32LE(0) === 0x04034b50;
      if (!isZip) throw new AppException('IMPORT_INVALID_FILE', 'This is not a valid Excel (.xlsx) file.', HttpStatus.UNPROCESSABLE_ENTITY);
      const wb = new ExcelJS.Workbook();
      try {
        await wb.xlsx.load(file.buffer as unknown as ExcelJS.Buffer);
      } catch {
        throw new AppException('IMPORT_INVALID_FILE', 'Could not read this Excel file. Save it again as .xlsx and retry.', HttpStatus.UNPROCESSABLE_ENTITY);
      }
      const ws = wb.getWorksheet(TEMPLATE_SHEET) ?? wb.worksheets.find((w) => w.state === 'visible') ?? wb.worksheets[0];
      if (!ws) throw new AppException('IMPORT_EMPTY', 'The file has no rows.', HttpStatus.UNPROCESSABLE_ENTITY);
      if (ws.actualRowCount > DEVICE_IMPORT_MAX_ROWS + 1) {
        throw new AppException('IMPORT_TOO_MANY_ROWS', `The file has more than ${DEVICE_IMPORT_MAX_ROWS} rows. Split it into smaller files.`, HttpStatus.UNPROCESSABLE_ENTITY);
      }
      table = [];
      const width = Math.min(ws.columnCount, 40);
      ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
        const cells: string[] = [];
        for (let c = 1; c <= width; c += 1) cells.push(cellText(row.getCell(c).value));
        table[rowNumber - 1] = cells;
      });
      for (let i = 0; i < table.length; i += 1) table[i] ??= [];
    } else if (ext === '.csv') {
      const text = file.buffer.toString('utf8');
      if (text.includes('\u0000')) {
        throw new AppException('IMPORT_INVALID_FILE', 'This CSV is not plain text. Save it as "CSV UTF-8" and retry.', HttpStatus.UNPROCESSABLE_ENTITY);
      }
      table = parseCsv(text);
    } else {
      throw new AppException('IMPORT_UNSUPPORTED_FILE', 'Upload an .xlsx or .csv file.', HttpStatus.UNPROCESSABLE_ENTITY);
    }

    const rows = tableToRows(table);
    if (rows.length === 0) throw new AppException('IMPORT_EMPTY', 'The file has a heading row but no products.', HttpStatus.UNPROCESSABLE_ENTITY);
    if (rows.length > DEVICE_IMPORT_MAX_ROWS) {
      throw new AppException('IMPORT_TOO_MANY_ROWS', `The file has ${rows.length} products; the limit is ${DEVICE_IMPORT_MAX_ROWS}. Split it into smaller files.`, HttpStatus.UNPROCESSABLE_ENTITY);
    }
    return rows;
  }

  async importDevices(userId: string, file: UploadedImportFile, dryRun: boolean, meta: RequestMeta): Promise<DeviceImportResult> {
    const rawRows = await this.readFile(file);
    const catalog = await this.loadCatalog(userId);
    const { customerId } = catalog;

    const [activeCount, existing] = await Promise.all([
      this.prisma.customerDevice.count({ where: { customerId, isActive: true } }),
      this.prisma.customerDevice.findMany({
        where: { customerId, isActive: true, serialNo: { not: null } },
        select: { siteId: true, serialNo: true },
      }),
    ]);
    const savedSerials = new Set(existing.map((d) => `${d.siteId}|${key(d.serialNo!)}`));
    const fileSerials = new Map<string, number>();
    let capacityLeft = Math.max(0, MAX_DEVICES_PER_CUSTOMER - activeCount);
    const capacityAtStart = capacityLeft;

    const toCreate: Array<{ rowIndex: number; data: Prisma.CustomerDeviceCreateManyInput }> = [];
    const rows: DeviceImportRow[] = rawRows.map((raw, rowIndex) => {
      const v = raw.values;
      const errors: DeviceImportRowError[] = [];

      const site = v.site ? catalog.siteByKey.get(key(v.site)) : undefined;
      if (!v.site) errors.push({ field: 'site', message: 'Site is required' });
      else if (site === 'AMBIGUOUS') errors.push({ field: 'site', message: 'More than one site has this name. Pick it from the template list.' });
      else if (!site) errors.push({ field: 'site', message: `"${v.site}" is not one of your sites` });

      const type = v.deviceType ? catalog.typeByKey.get(key(v.deviceType)) : undefined;
      if (!v.deviceType) errors.push({ field: 'deviceType', message: 'Device type is required' });
      else if (!type) errors.push({ field: 'deviceType', message: `Unknown device type "${v.deviceType}"` });

      if (v.category) {
        const cat = v.category.trim().toUpperCase();
        if (!catalog.lines.some((l) => l.code === cat)) {
          errors.push({ field: 'category', message: `Use one of: ${catalog.lines.map((l) => l.code).join(', ')}` });
        }
        else if (type?.productLine && type.productLine !== cat) {
          errors.push({ field: 'category', message: `${type.name} belongs to ${type.productLine}, not ${cat}` });
        }
      }

      const brand = v.brand ? catalog.brandByKey.get(key(v.brand)) : undefined;
      if (v.brand && !brand) errors.push({ field: 'brand', message: `Unknown brand "${v.brand}". Leave it empty or pick from the list.` });

      let quantity = 1;
      if (v.quantity) {
        const q = Number(v.quantity);
        if (!Number.isInteger(q) || q < 1 || q > 500) errors.push({ field: 'quantity', message: 'Quantity must be a whole number from 1 to 500' });
        else quantity = q;
      }

      const install = parseImportDate(v.installDate);
      if (install.error) errors.push({ field: 'installDate', message: install.error });
      const warranty = parseImportDate(v.warrantyTill);
      if (warranty.error) errors.push({ field: 'warrantyTill', message: warranty.error });
      if (install.iso && warranty.iso && warranty.iso < install.iso) {
        errors.push({ field: 'warrantyTill', message: 'Warranty end date cannot be before the install date' });
      }

      // Final guard: the same schema as the single-add form
      if (errors.length === 0 && site && site !== 'AMBIGUOUS' && type) {
        const parsed = customerDeviceSchema.safeParse({
          siteId: site.id,
          deviceTypeId: type.id,
          brandId: brand?.id,
          model: v.model || undefined,
          serialNo: v.serialNo || undefined,
          quantity,
          installDate: install.iso,
          warrantyTill: warranty.iso,
          notes: v.notes || undefined,
        });
        if (!parsed.success) {
          const fieldMap: Record<string, DeviceImportColumnKey> = { siteId: 'site', deviceTypeId: 'deviceType', brandId: 'brand' };
          for (const issue of parsed.error.issues) {
            const f = String(issue.path[0] ?? '');
            errors.push({ field: (fieldMap[f] ?? (f as DeviceImportColumnKey)) || 'row', message: issue.message });
          }
        }
      }

      const resolved =
        site && site !== 'AMBIGUOUS' && type
          ? { siteLabel: site.display, deviceTypeName: type.name, productLine: type.productLine, brandName: brand?.name ?? null, quantity }
          : undefined;
      if (errors.length > 0) return { rowNumber: raw.rowNumber, values: v, status: 'ERROR', errors, resolved };

      // Duplicate serials: already saved at this site, or repeated in the file
      const serialKey = v.serialNo && site && site !== 'AMBIGUOUS' ? `${site.id}|${key(v.serialNo)}` : null;
      if (serialKey) {
        if (savedSerials.has(serialKey)) {
          return { rowNumber: raw.rowNumber, values: v, status: 'DUPLICATE', errors: [{ field: 'serialNo', message: 'This serial number is already saved at this site' }], resolved };
        }
        const firstRow = fileSerials.get(serialKey);
        if (firstRow) {
          return { rowNumber: raw.rowNumber, values: v, status: 'DUPLICATE', errors: [{ field: 'serialNo', message: `Same serial number as row ${firstRow}` }], resolved };
        }
        fileSerials.set(serialKey, raw.rowNumber);
      }

      if (capacityLeft <= 0) {
        return {
          rowNumber: raw.rowNumber,
          values: v,
          status: 'ERROR',
          errors: [{ field: 'row', message: `Device limit reached: you can save up to ${MAX_DEVICES_PER_CUSTOMER} products` }],
          resolved,
        };
      }
      capacityLeft -= 1;

      toCreate.push({
        rowIndex,
        data: {
          id: newId(),
          customerId,
          siteId: (site as { id: string }).id,
          deviceTypeId: type!.id,
          brandId: brand?.id ?? null,
          model: v.model || null,
          serialNo: v.serialNo || null,
          quantity,
          installDate: install.iso ? new Date(`${install.iso}T00:00:00.000Z`) : null,
          warrantyTill: warranty.iso ? new Date(`${warranty.iso}T00:00:00.000Z`) : null,
          notes: v.notes || null,
        },
      });
      return { rowNumber: raw.rowNumber, values: v, status: 'VALID', errors: [], resolved };
    });

    let createdCount = 0;
    if (!dryRun && toCreate.length > 0) {
      await this.prisma.$transaction(async (tx) => {
        const count = await tx.customerDevice.count({ where: { customerId, isActive: true } });
        if (count + toCreate.length > MAX_DEVICES_PER_CUSTOMER) {
          throw new AppException('DEVICE_LIMIT', `You can save up to ${MAX_DEVICES_PER_CUSTOMER} products. Preview the file again.`, HttpStatus.CONFLICT);
        }
        const res = await tx.customerDevice.createMany({ data: toCreate.map((t) => t.data) });
        createdCount = res.count;
      });
      for (const t of toCreate) rows[t.rowIndex].status = 'CREATED';
      await this.audit.record({
        actorUserId: userId,
        action: 'CUSTOMER_DEVICES_IMPORTED',
        entity: 'customer',
        entityId: customerId,
        after: {
          fileName: (file.originalname || '').slice(0, 120),
          created: createdCount,
          skipped: rows.length - createdCount,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }

    return {
      dryRun,
      fileName: (file.originalname || '').slice(0, 200),
      totalRows: rows.length,
      validCount: toCreate.length,
      createdCount,
      errorCount: rows.filter((r) => r.status === 'ERROR').length,
      duplicateCount: rows.filter((r) => r.status === 'DUPLICATE').length,
      capacityLeft: dryRun ? capacityAtStart : capacityAtStart - createdCount,
      rows,
    };
  }
}
