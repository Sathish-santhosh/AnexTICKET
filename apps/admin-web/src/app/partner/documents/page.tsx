'use client';

import React, { useState } from 'react';
import { AlarmClock, CheckCircle2, CircleAlert, Clock3, Download, FileText, FileUp, Files, RefreshCw, Search, XCircle } from 'lucide-react';
import { getRequiredPartnerDocTypes, partnerDocumentTypes, type PartnerDocumentRow } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { useCountUp } from '@/components/command-visuals';
import { Banner, FilterSelect, PageHeader, StatTiles, type StatTile } from '@/components/list-kit';
import { PartnerCertificateCard } from '@/components/partner-certificate-card';
import { Skeleton } from '@/components/skeleton';
import { getPartnerSelfDocDownloadUrl, partnerUploadDocument, usePartnerSelfDossierQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';

const DAY_MS = 24 * 60 * 60 * 1000;

function expiryState(expiresAt: string | null): { label: string; tone: string } | null {
  if (!expiresAt) return null;
  const days = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / DAY_MS);
  if (days < 0) return { label: `Expired ${-days} day(s) ago`, tone: 'bg-signalRed-50 text-signalRed-700' };
  if (days <= 30) return { label: `Expires in ${days} day(s)`, tone: 'bg-coral-50 text-coral-700' };
  return { label: `Valid till ${expiresAt.slice(0, 10)}`, tone: 'bg-canvas-muted text-ink-700' };
}

const typeLabel = (t: string) => t.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

function daysLeft(expiresAt: string | null): number | null {
  return expiresAt ? Math.ceil((new Date(expiresAt).getTime() - Date.now()) / DAY_MS) : null;
}

type DocFilter = 'ALL' | 'APPROVED' | 'PENDING' | 'REJECTED' | 'EXPIRING' | 'EXPIRED';

function matchesFilter(d: PartnerDocumentRow, f: DocFilter): boolean {
  const left = daysLeft(d.expiresAt);
  if (f === 'APPROVED') return d.reviewStatus === 'APPROVED';
  if (f === 'PENDING') return d.reviewStatus === 'PENDING';
  if (f === 'REJECTED') return d.reviewStatus === 'REJECTED';
  if (f === 'EXPIRING') return left !== null && left >= 0 && left <= 30;
  if (f === 'EXPIRED') return left !== null && left < 0;
  return true;
}

const REVIEW_CHIP: Record<PartnerDocumentRow['reviewStatus'], { label: string; cls: string }> = {
  APPROVED: { label: 'Approved', cls: 'chip-teal' },
  PENDING: { label: 'Waiting for review', cls: 'bg-canvas-muted text-ink-700' },
  REJECTED: { label: 'Rejected', cls: 'bg-signalRed-50 text-signalRed-700' },
};

function Num({ value }: { value: number }) {
  return <>{useCountUp(value)}</>;
}

export default function PartnerDocumentsPage() {
  const { user, hasPermission } = useAuth();
  const isPartner = Boolean(user && user.userType === 'PARTNER_USER');
  const canUpload = isPartner && hasPermission('partner:manage_own');
  const dossierQuery = usePartnerSelfDossierQuery(isPartner);
  const dossier = dossierQuery.data;

  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [docType, setDocType] = useState<string>('INSURANCE_POLICY');
  const [docExpiresAt, setDocExpiresAt] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<DocFilter>('ALL');
  const [q, setQ] = useState('');

  const allDocs = dossier?.documents ?? [];
  const countOf = (f: DocFilter) => allDocs.filter((d) => matchesFilter(d, f)).length;
  const needle = q.trim().toLowerCase();
  const docs = allDocs.filter(
    (d) =>
      (!typeFilter || d.docType === typeFilter) &&
      matchesFilter(d, statusFilter) &&
      (!needle || d.originalName.toLowerCase().includes(needle) || d.docType.toLowerCase().replace(/_/g, ' ').includes(needle)),
  );

  // Latest file per type decides whether a required document is in place
  const latestByType = new Map<string, PartnerDocumentRow>();
  for (const d of allDocs) {
    const prev = latestByType.get(d.docType);
    if (!prev || d.createdAt > prev.createdAt) latestByType.set(d.docType, d);
  }
  const required = dossier ? getRequiredPartnerDocTypes(dossier.partner.entityType, Boolean(dossier.partner.gstin)) : [];
  // Renew list: the newest file of each type that has expired or expires within 30 days
  const renew = [...latestByType.values()]
    .map((d) => ({ d, left: daysLeft(d.expiresAt) }))
    .filter((x): x is { d: PartnerDocumentRow; left: number } => x.left !== null && x.left <= 30)
    .sort((a, b) => a.left - b.left);

  function startUpload(type: string) {
    setDocType(type);
    document.getElementById('upload')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const tiles: StatTile[] = [
    { key: 'ALL', label: 'On file', value: <Num value={allDocs.length} />, hint: 'every upload', icon: Files, tone: 'navy' },
    { key: 'APPROVED', label: 'Approved', value: <Num value={countOf('APPROVED')} />, hint: 'checked by AnexSECURE', icon: CheckCircle2, tone: 'green' },
    { key: 'PENDING', label: 'Waiting for review', value: <Num value={countOf('PENDING')} />, hint: 'usually within 2 working days', icon: Clock3, tone: 'teal' },
    { key: 'REJECTED', label: 'Rejected', value: <Num value={countOf('REJECTED')} />, hint: 'upload again', icon: XCircle, tone: countOf('REJECTED') ? 'red' : 'ink' },
    { key: 'EXPIRING', label: 'Expiring in 30 days', value: <Num value={countOf('EXPIRING')} />, hint: 'renew early', icon: AlarmClock, tone: countOf('EXPIRING') ? 'orange' : 'ink' },
    { key: 'EXPIRED', label: 'Expired', value: <Num value={countOf('EXPIRED')} />, hint: 'stops new requests if required', icon: CircleAlert, tone: countOf('EXPIRED') ? 'red' : 'ink' },
  ];

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!docFile) return;
    setBanner(null);
    setUploading(true);
    try {
      const uploaded = await partnerUploadDocument(docFile, { docType, expiresAt: docExpiresAt || undefined });
      await dossierQuery.refetch();
      setDocFile(null);
      setDocExpiresAt('');
      setBanner({ kind: uploaded.scanStatus === 'CLEAN' ? 'ok' : 'err', text: `Document uploaded (${uploaded.scanStatus}).` });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setUploading(false);
    }
  }

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <PageHeader
          icon={FileText}
          title="Documents"
          subtitle="Compliance documents AnexSECURE checks. Expired mandatory documents stop new allocations."
          badge={
            dossier ? (
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${dossier.partner.documentsValid ? 'chip-teal' : 'bg-signalRed-50 text-signalRed-700'}`}>
                {dossier.partner.documentsValid ? 'Documents valid' : 'Action needed'}
              </span>
            ) : undefined
          }
          primary={
            canUpload ? (
              <a href="#upload" className="btn-teal py-2 text-xs">
                <FileUp className="h-3.5 w-3.5" aria-hidden="true" /> Upload document
              </a>
            ) : undefined
          }
          actions={[{ label: 'Refresh', icon: RefreshCw, onClick: () => void dossierQuery.refetch() }]}
        />
        {dossierQuery.isError && <Banner kind="err">{dossierQuery.error.message}</Banner>}
        {dossier && !dossier.partner.documentsValid && (
          <Banner kind="err">A mandatory compliance document has expired. Upload the renewed document now.</Banner>
        )}
        {banner && (
          <Banner kind={banner.kind} onClose={() => setBanner(null)}>
            {banner.text}
          </Banner>
        )}

        <StatTiles items={tiles} loading={dossierQuery.isPending && isPartner} active={statusFilter} onSelect={(k) => setStatusFilter(k as DocFilter)} />

        {dossier && (
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="at-card rounded-2xl p-4 text-xs" aria-labelledby="required-title">
              <h2 id="required-title" className="text-sm font-bold text-ink-950">Required for your company</h2>
              <p className="text-[11px] text-ink-500">Based on your entity type{dossier.partner.gstin ? ' and GST registration' : ''}.</p>
              <ul className="mt-3 space-y-2">
                {required.map((t) => {
                  const d = latestByType.get(t);
                  const left = daysLeft(d?.expiresAt ?? null);
                  const ok = d && d.reviewStatus !== 'REJECTED' && (left === null || left >= 0);
                  return (
                    <li key={t} className="flex items-center justify-between gap-2 rounded-xl bg-canvas-well px-3 py-2">
                      <span className="flex min-w-0 items-center gap-2">
                        {ok ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-tealBrand-600" aria-hidden="true" />
                        ) : (
                          <CircleAlert className="h-4 w-4 shrink-0 text-signalRed-600" aria-hidden="true" />
                        )}
                        <span className="truncate font-semibold text-ink-950">{typeLabel(t)}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className={`text-[11px] font-semibold ${ok ? 'text-ink-500' : 'text-signalRed-700'}`}>
                          {!d ? 'Missing' : d.reviewStatus === 'REJECTED' ? 'Rejected' : left !== null && left < 0 ? 'Expired' : REVIEW_CHIP[d.reviewStatus].label}
                        </span>
                        {canUpload && !ok && (
                          <button type="button" onClick={() => startUpload(t)} className="btn-ghost px-2 py-1 text-[11px]">
                            Upload
                          </button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="at-card rounded-2xl p-4 text-xs" aria-labelledby="renew-title">
              <h2 id="renew-title" className="flex items-center gap-1.5 text-sm font-bold text-ink-950">
                <AlarmClock className="h-4 w-4 text-coral-600" aria-hidden="true" /> Renew soon
              </h2>
              <p className="text-[11px] text-ink-500">Expired or expiring in the next 30 days. Upload the new copy before the date.</p>
              {renew.length === 0 ? (
                <p className="mt-3 rounded-xl bg-canvas-well p-3 text-ink-700">Nothing to renew right now.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {renew.map(({ d, left }) => (
                    <li key={d.id} className="flex items-center justify-between gap-2 rounded-xl bg-canvas-well px-3 py-2">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-ink-950">{typeLabel(d.docType)}</span>
                        <span className={`text-[11px] font-semibold ${left < 0 ? 'text-signalRed-700' : 'text-coral-700'}`}>
                          {left < 0 ? `Expired ${-left} day(s) ago` : left === 0 ? 'Expires today' : `Expires in ${left} day(s)`}
                        </span>
                      </span>
                      {canUpload && (
                        <button type="button" onClick={() => startUpload(d.docType)} className="btn-ghost shrink-0 px-2 py-1 text-[11px]">
                          <FileUp className="h-3.5 w-3.5" aria-hidden="true" /> Renew
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {isPartner && (
          <PartnerCertificateCard scope={{ kind: 'partner' }} approved={dossier?.partner.approvalStatus === 'APPROVED'} />
        )}

        {canUpload && (
          <section id="upload" className="glass-panel scroll-mt-24 p-5 text-xs">
            <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
              <FileUp className="h-4 w-4 text-navy-900" /> Upload or renew a document
            </h2>
            <form onSubmit={handleUpload} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
              <select aria-label="Document type" value={docType} onChange={(e) => setDocType(e.target.value)} className="input-light text-xs">
                {partnerDocumentTypes.map((dt) => (
                  <option key={dt} value={dt}>
                    {dt.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
              <input type="date" aria-label="Expiry date" value={docExpiresAt} onChange={(e) => setDocExpiresAt(e.target.value)} className="input-light text-xs" />
              <input
                type="file"
                aria-label="Document file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                className="input-light py-1.5 text-xs"
              />
              <button type="submit" disabled={uploading || !docFile} className="btn-teal py-2 text-xs disabled:opacity-50">
                <FileUp className="h-3.5 w-3.5" /> {uploading ? 'Uploading…' : 'Upload'}
              </button>
            </form>
          </section>
        )}

        <section className="at-card overflow-hidden rounded-2xl text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 p-4">
            <h2 className="text-sm font-bold text-ink-950">
              On file <span className="font-semibold text-ink-500">({docs.length} of {allDocs.length})</span>
            </h2>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <FilterSelect
                label="Type"
                value={typeFilter}
                onChange={setTypeFilter}
                options={partnerDocumentTypes.map((dt) => ({ value: dt, label: typeLabel(dt), count: allDocs.filter((d) => d.docType === dt).length }))}
              />
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" aria-hidden="true" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="File name or type" aria-label="Search documents" className="input-light w-full pl-8 text-xs" />
              </div>
            </div>
          </div>
          {dossierQuery.isPending && <Skeleton className="m-4 h-24 rounded-xl" />}
          {dossier && docs.length === 0 && (
            <div className="p-6 text-center text-ink-500">{allDocs.length ? 'No documents match these filters.' : 'No documents here yet.'}</div>
          )}
          <ul className="divide-y divide-line">
            {docs.map((d) => {
              const exp = expiryState(d.expiresAt);
              return (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div>
                    <div className="font-bold text-ink-950">{typeLabel(d.docType)}</div>
                    <div className="text-[11px] text-ink-500">
                      {d.originalName} · {Math.max(1, Math.round(d.sizeBytes / 1024))} KB · uploaded {d.createdAt.slice(0, 10)}
                      {d.docNumberMasked ? ` · No. ${d.docNumberMasked}` : ''}
                    </div>
                    {d.reviewStatus === 'REJECTED' && d.rejectionReason && (
                      <div className="mt-0.5 text-[11px] font-semibold text-signalRed-700">Rejected: {d.rejectionReason}</div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {exp && <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${exp.tone}`}>{exp.label}</span>}
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${REVIEW_CHIP[d.reviewStatus].cls}`}>{REVIEW_CHIP[d.reviewStatus].label}</span>
                    {d.scanStatus !== 'CLEAN' && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${d.scanStatus === 'QUARANTINED' ? 'bg-signalRed-50 text-signalRed-700' : 'bg-canvas-muted text-ink-700'}`}
                        title={d.scanStatus === 'QUARANTINED' ? 'The virus scan blocked this file. Upload a clean copy.' : 'Virus scan running'}
                      >
                        {d.scanStatus === 'QUARANTINED' ? 'Blocked by scan' : 'Scanning'}
                      </span>
                    )}
                    {d.scanStatus === 'CLEAN' && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await getPartnerSelfDocDownloadUrl(d.id);
                            window.open(res.url, '_blank', 'noopener,noreferrer');
                          } catch (err) {
                            setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Download failed' });
                          }
                        }}
                        className="btn-ghost px-2 py-1 text-[11px]"
                      >
                        <Download className="h-3.5 w-3.5" /> View
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </AdminShell>
  );
}
