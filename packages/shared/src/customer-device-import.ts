/** Bulk upload of a customer's products (devices) from an Excel template or a CSV file. */

export const DEVICE_IMPORT_MAX_ROWS = 1000;
export const DEVICE_IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const DEVICE_IMPORT_FILE_TYPES = ['.xlsx', '.csv'] as const;

export const DEVICE_IMPORT_COLUMNS = [
  { key: 'site', header: 'Site', required: true, hint: 'One of your saved sites, exactly as listed' },
  { key: 'category', header: 'Category', required: false, hint: 'CCTV, IAS, ACS or AFAS (optional check)' },
  { key: 'deviceType', header: 'Device type', required: true, hint: 'For example Dome Camera, NVR, Fire Alarm Panel' },
  { key: 'brand', header: 'Brand', required: false, hint: 'For example Hikvision, Honeywell' },
  { key: 'model', header: 'Model', required: false, hint: 'Up to 120 characters' },
  { key: 'serialNo', header: 'Serial number', required: false, hint: 'Duplicate serials at the same site are skipped' },
  { key: 'quantity', header: 'Quantity', required: false, hint: 'Whole number 1 to 500. Empty means 1' },
  { key: 'installDate', header: 'Install date', required: false, hint: 'YYYY-MM-DD or DD-MM-YYYY' },
  { key: 'warrantyTill', header: 'Warranty till', required: false, hint: 'YYYY-MM-DD or DD-MM-YYYY, not before install date' },
  { key: 'notes', header: 'Notes', required: false, hint: 'Up to 300 characters' },
] as const;

export type DeviceImportColumnKey = (typeof DEVICE_IMPORT_COLUMNS)[number]['key'];

/** VALID: will be (or with dryRun=false, was) saved. ERROR / DUPLICATE: skipped. */
export type DeviceImportRowStatus = 'VALID' | 'CREATED' | 'ERROR' | 'DUPLICATE';

export interface DeviceImportRowError {
  field: DeviceImportColumnKey | 'row';
  message: string;
}

export interface DeviceImportRow {
  /** Row number as the customer sees it in Excel (header is row 1). */
  rowNumber: number;
  values: Record<DeviceImportColumnKey, string>;
  status: DeviceImportRowStatus;
  errors: DeviceImportRowError[];
  /** What the row matched, for the preview table. */
  resolved?: {
    siteLabel: string;
    deviceTypeName: string;
    productLine: string | null;
    brandName: string | null;
    quantity: number;
  };
}

export interface DeviceImportResult {
  dryRun: boolean;
  fileName: string;
  totalRows: number;
  validCount: number;
  createdCount: number;
  errorCount: number;
  duplicateCount: number;
  /** How many more devices the customer can save before the limit. */
  capacityLeft: number;
  rows: DeviceImportRow[];
}
