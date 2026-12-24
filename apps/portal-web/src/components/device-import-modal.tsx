'use client';

import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, RotateCcw, Upload } from 'lucide-react';
import {
  DEVICE_IMPORT_COLUMNS,
  DEVICE_IMPORT_MAX_BYTES,
  DEVICE_IMPORT_MAX_ROWS,
  type DeviceImportResult,
  type DeviceImportRow,
  type DeviceImportRowStatus,
} from '@anexticket/shared';
import { ErrorNote, Modal, Spinner } from '@/components/portal-ui';
import { downloadDeviceImportTemplate, saveBlob, useCommitDeviceImport, usePreviewDeviceImport } from '@/lib/customer-api';

const STATUS_META: Record<DeviceImportRowStatus, { label: string; tone: string }> = {
  VALID: { label: 'Ready', tone: 'bg-tealBrand-50 text-tealBrand-700' },
  CREATED: { label: 'Saved', tone: 'bg-tealBrand-50 text-tealBrand-700' },
  ERROR: { label: 'Error', tone: 'bg-signalRed-50 text-signalRed-700' },
  DUPLICATE: { label: 'Duplicate', tone: 'bg-coral-50 text-coral-700' },
};

type Filter = 'ALL' | 'READY' | 'SKIPPED';

const isSkipped = (r: DeviceImportRow) => r.status === 'ERROR' || r.status === 'DUPLICATE';

/** CSV cell, with spreadsheet formula injection neutralised (=, +, -, @ at the start). */
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function skippedRowsCsv(rows: DeviceImportRow[]): Blob {
  const header = ['Row', ...DEVICE_IMPORT_COLUMNS.map((c) => c.header), 'Status', 'Reason'];
  const lines = rows.filter(isSkipped).map((r) =>
    [
      String(r.rowNumber),
      ...DEVICE_IMPORT_COLUMNS.map((c) => r.values[c.key]),
      STATUS_META[r.status].label,
      r.errors.map((e) => e.message).join('; '),
    ]
      .map(csvCell)
      .join(','),
  );
  // BOM so Excel opens UTF-8 correctly
  return new Blob(['\uFEFF' + [header.map(csvCell).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

function Tile({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-2xl border border-line bg-canvas-card p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">{label}</p>
      <p className={`mt-1 text-xl font-bold ${tone}`}>{value}</p>
    </div>
  );
}

export function DeviceImportModal({ onClose }: { onClose: () => void }) {
  const preview = usePreviewDeviceImport();
  const commit = useCommitDeviceImport();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [dragOver, setDragOver] = useState(false);

  const result: DeviceImportResult | undefined = commit.data ?? preview.data;
  const saved = Boolean(commit.data);
  const rows = useMemo(() => {
    const all = result?.rows ?? [];
    if (filter === 'READY') return all.filter((r) => !isSkipped(r));
    if (filter === 'SKIPPED') return all.filter(isSkipped);
    return all;
  }, [result, filter]);
  const skippedCount = (result?.errorCount ?? 0) + (result?.duplicateCount ?? 0);

  function choose(f: File | null) {
    setFileError(null);
    preview.reset();
    commit.reset();
    setFilter('ALL');
    if (!f) return setFile(null);
    const name = f.name.toLowerCase();
    if (!name.endsWith('.xlsx') && !name.endsWith('.csv')) {
      setFile(null);
      return setFileError(name.endsWith('.xls') ? 'Old .xls files are not supported. Save as .xlsx or .csv.' : 'Choose an .xlsx or .csv file.');
    }
    if (f.size > DEVICE_IMPORT_MAX_BYTES) {
      setFile(null);
      return setFileError('The file is larger than 5 MB. Split it into smaller files.');
    }
    setFile(f);
    preview.mutate(f);
  }

  async function getTemplate() {
    setTemplateError(null);
    setTemplateBusy(true);
    try {
      await downloadDeviceImportTemplate();
    } catch (err) {
      setTemplateError(err instanceof Error ? err.message : 'Could not download the template');
    } finally {
      setTemplateBusy(false);
    }
  }

  const busy = preview.isPending || commit.isPending;

  return (
    <Modal open onClose={busy ? () => undefined : onClose} title="Bulk upload products" description="Add many devices at once from Excel or CSV." wide>
      <div className="space-y-4">
        {/* Step 1: template + file */}
        {!saved && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                choose(e.dataTransfer.files?.[0] ?? null);
              }}
              className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-5 text-center transition ${
                dragOver ? 'border-navy-700 bg-navy-50' : 'border-line bg-canvas-muted'
              }`}
            >
              <FileSpreadsheet className="h-7 w-7 text-navy-700" aria-hidden />
              <p className="text-sm font-semibold text-ink-950">{file ? file.name : 'Drop your .xlsx or .csv file here'}</p>
              <p className="text-xs text-ink-500">
                Up to {DEVICE_IMPORT_MAX_ROWS} rows, 5 MB. Columns: Site and Device type are required.
              </p>
              <input
                ref={inputRef}
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                className="sr-only"
                aria-label="Choose file to upload"
                onChange={(e) => {
                  choose(e.target.files?.[0] ?? null);
                  e.target.value = '';
                }}
              />
              <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className="btn-outline mt-1 text-xs">
                <Upload className="h-4 w-4" /> {file ? 'Choose another file' : 'Choose file'}
              </button>
            </div>
            <div className="flex flex-col justify-center gap-2 rounded-2xl border border-line bg-canvas-card p-4 text-xs text-ink-700 sm:w-56">
              <p className="font-semibold text-ink-950">First time?</p>
              <p>Use our Excel template. Your sites, device types and brands are ready as dropdowns.</p>
              <button type="button" onClick={getTemplate} disabled={templateBusy} className="btn-outline text-xs">
                {templateBusy ? <Spinner /> : <Download className="h-4 w-4" />} Download template
              </button>
              {templateError && <p className="text-signalRed-700">{templateError}</p>}
            </div>
          </div>
        )}

        {fileError && <ErrorNote message={fileError} />}
        {preview.isPending && (
          <p className="flex items-center gap-2 text-sm text-ink-700">
            <Spinner /> Checking every row…
          </p>
        )}
        {preview.isError && <ErrorNote message={preview.error.message} />}
        {commit.isError && <ErrorNote message={commit.error.message} />}

        {/* Step 2: preview or result */}
        {result && (
          <>
            {saved && (
              <div className="flex items-start gap-3 rounded-2xl border border-tealBrand-600/30 bg-tealBrand-50 p-4 text-tealBrand-700" role="status">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                <div className="text-sm">
                  <p className="font-bold">
                    {result.createdCount} product{result.createdCount === 1 ? '' : 's'} saved.
                  </p>
                  {skippedCount > 0 && <p>{skippedCount} row(s) were skipped. Download them, fix the reasons and upload again.</p>}
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Tile label="Rows in file" value={result.totalRows} tone="text-ink-950" />
              <Tile label={saved ? 'Saved' : 'Ready to save'} value={saved ? result.createdCount : result.validCount} tone="text-tealBrand-700" />
              <Tile label="Errors" value={result.errorCount} tone={result.errorCount ? 'text-signalRed-700' : 'text-ink-950'} />
              <Tile label="Duplicates" value={result.duplicateCount} tone={result.duplicateCount ? 'text-coral-700' : 'text-ink-950'} />
            </div>
            {!saved && result.validCount > 0 && result.capacityLeft < result.totalRows && (
              <p className="text-xs text-ink-500">You can save {result.capacityLeft} more product(s) before reaching the limit.</p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <div role="tablist" aria-label="Filter rows" className="inline-flex rounded-xl border border-line p-0.5 text-xs">
                {(['ALL', 'READY', 'SKIPPED'] as Filter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="tab"
                    aria-selected={filter === f}
                    onClick={() => setFilter(f)}
                    className={`rounded-lg px-3 py-1 font-semibold ${filter === f ? 'bg-navy-900 text-white' : 'text-ink-700'}`}
                  >
                    {f === 'ALL' ? 'All' : f === 'READY' ? (saved ? 'Saved' : 'Ready') : `Skipped (${skippedCount})`}
                  </button>
                ))}
              </div>
              {skippedCount > 0 && (
                <button
                  type="button"
                  onClick={() => saveBlob(skippedRowsCsv(result.rows), `skipped-rows-${(result.fileName || 'upload').replace(/\.[^.]+$/, '')}.csv`)}
                  className="btn-outline ml-auto text-xs"
                >
                  <Download className="h-4 w-4" /> Download skipped rows
                </button>
              )}
            </div>

            <div className="max-h-80 overflow-auto rounded-2xl border border-line">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="sticky top-0 bg-canvas-muted text-[11px] uppercase tracking-wide text-ink-500">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Site</th>
                    <th className="px-3 py-2">Device type</th>
                    <th className="px-3 py-2">Brand / model</th>
                    <th className="px-3 py-2">Serial</th>
                    <th className="px-3 py-2">Qty</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((r) => (
                    <tr key={r.rowNumber} className="align-top">
                      <td className="px-3 py-2 font-mono text-ink-500">{r.rowNumber}</td>
                      <td className="px-3 py-2 text-ink-950">{r.resolved?.siteLabel ?? r.values.site ?? ''}</td>
                      <td className="px-3 py-2 text-ink-950">
                        {r.resolved?.deviceTypeName ?? r.values.deviceType}
                        {r.resolved?.productLine && <span className="ml-1 text-[10px] font-bold text-ink-500">{r.resolved.productLine}</span>}
                      </td>
                      <td className="px-3 py-2 text-ink-700">{[r.resolved?.brandName ?? r.values.brand, r.values.model].filter(Boolean).join(' · ')}</td>
                      <td className="px-3 py-2 font-mono text-ink-700">{r.values.serialNo}</td>
                      <td className="px-3 py-2 text-ink-700">{r.resolved?.quantity ?? (r.values.quantity || 1)}</td>
                      <td className="px-3 py-2">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_META[r.status].tone}`}>
                          {STATUS_META[r.status].label}
                        </span>
                        {r.errors.length > 0 && (
                          <ul className="mt-1 space-y-0.5 text-[11px] text-signalRed-700">
                            {r.errors.map((e, i) => (
                              <li key={i}>
                                {e.field !== 'row' && <span className="font-semibold">{DEVICE_IMPORT_COLUMNS.find((c) => c.key === e.field)?.header}: </span>}
                                {e.message}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-3 py-6 text-center text-ink-500">
                        No rows in this view.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
          {saved ? (
            <>
              <button type="button" onClick={() => choose(null)} className="btn-outline">
                <RotateCcw className="h-4 w-4" /> Upload another file
              </button>
              <button type="button" onClick={onClose} className="btn-royal">
                Done
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={onClose} disabled={busy} className="btn-outline">
                Cancel
              </button>
              <button
                type="button"
                disabled={!file || !preview.data || preview.data.validCount === 0 || busy}
                onClick={() => file && commit.mutate(file)}
                className="btn-royal"
              >
                {commit.isPending && <Spinner />}
                {preview.data && preview.data.validCount > 0
                  ? `Save ${preview.data.validCount} product${preview.data.validCount === 1 ? '' : 's'}${skippedCount ? `, skip ${skippedCount}` : ''}`
                  : 'Save products'}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
