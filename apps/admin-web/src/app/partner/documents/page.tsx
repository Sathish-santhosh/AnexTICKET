'use client';

import React, { useState } from 'react';
import { Download, FileText, FileUp } from 'lucide-react';
import { partnerDocumentTypes } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { PartnerCertificateCard } from '@/components/partner-certificate-card';
import { Notice, PartnerPageHeader } from '@/components/partner-desk-ui';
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
  const [typeFilter, setTypeFilter] = useState('ALL');

  const docs = (dossier?.documents ?? []).filter((d) => typeFilter === 'ALL' || d.docType === typeFilter);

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
        <PartnerPageHeader
          icon={FileText}
          title="Documents"
          subtitle="Compliance documents AnexSECURE checks. Expired mandatory documents stop new allocations."
        />
        {dossier && !dossier.partner.documentsValid && (
          <Notice kind="err" text="A mandatory compliance document has expired. Upload the renewed document now." />
        )}
        {dossier && dossier.partner.documentsValid && dossier.expiringDocsCount > 0 && (
          <Notice kind="warn" text={`${dossier.expiringDocsCount} document(s) expire within 30 days.`} />
        )}
        {banner && <Notice kind={banner.kind} text={banner.text} />}

        {isPartner && (
          <PartnerCertificateCard scope={{ kind: 'partner' }} approved={dossier?.partner.approvalStatus === 'APPROVED'} />
        )}

        {canUpload && (
          <section className="glass-panel p-5 text-xs">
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
            <h2 className="text-sm font-bold text-ink-950">On file ({dossier?.documents.length ?? 0})</h2>
            <select aria-label="Filter by type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="input-light w-auto text-xs">
              <option value="ALL">All types</option>
              {partnerDocumentTypes.map((dt) => (
                <option key={dt} value={dt}>
                  {dt.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>
          {dossierQuery.isPending && <Skeleton className="m-4 h-24 rounded-xl" />}
          {dossier && docs.length === 0 && <div className="p-6 text-center text-ink-500">No documents here yet.</div>}
          <ul className="divide-y divide-line">
            {docs.map((d) => {
              const exp = expiryState(d.expiresAt);
              return (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div>
                    <div className="font-bold text-ink-950">{d.docType.replace(/_/g, ' ')}</div>
                    <div className="text-[11px] text-ink-500">
                      {d.originalName} · uploaded {d.createdAt.slice(0, 10)}
                    </div>
                    {d.reviewStatus === 'REJECTED' && d.rejectionReason && (
                      <div className="mt-0.5 text-[11px] font-semibold text-signalRed-700">Rejected: {d.rejectionReason}</div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {exp && <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${exp.tone}`}>{exp.label}</span>}
                    <span className="rounded-full bg-canvas-muted px-2 py-0.5 text-[10px] font-bold text-ink-700">
                      Scan {d.scanStatus.toLowerCase()} · Review {d.reviewStatus.toLowerCase()}
                    </span>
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
