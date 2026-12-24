'use client';

import React, { useState } from 'react';
import { Award, Download, ExternalLink, RefreshCw, ShieldCheck, ShieldAlert } from 'lucide-react';
import {
  PARTNER_CERTIFICATE_STATUS_LABELS,
  productLineLabel,
  type PartnerCertificateDto,
  type PartnerCertificateStatus,
} from '@anexticket/shared';
import { Notice } from '@/components/partner-desk-ui';
import { Skeleton } from '@/components/skeleton';
import {
  getPartnerCertificateDownloadUrl,
  usePartnerCertificatesQuery,
  useReissuePartnerCertificate,
  type CertificateScope,
} from '@/lib/partner-certificate-hooks';

const STATUS_TONE: Record<PartnerCertificateStatus, string> = {
  VALID: 'bg-signalGreen-50 text-signalGreen-700',
  EXPIRED: 'bg-coral-50 text-coral-700',
  SUPERSEDED: 'bg-canvas-muted text-ink-700',
  REVOKED: 'bg-signalRed-50 text-signalRed-700',
  PARTNER_INACTIVE: 'bg-coral-50 text-coral-700',
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function StatusChip({ status }: { status: PartnerCertificateStatus }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_TONE[status]}`}>
      {PARTNER_CERTIFICATE_STATUS_LABELS[status]}
    </span>
  );
}

interface Props {
  scope: CertificateScope;
  /** Certificates exist only once the partner is approved. */
  approved: boolean;
  /** Admin with partner:approve can issue a replacement. */
  canReissue?: boolean;
}

/**
 * The partner's digitally signed "Authorized Service Partner" certificate: current one with
 * download and public verify link, plus earlier (replaced) certificates.
 */
export function PartnerCertificateCard({ scope, approved, canReissue = false }: Props) {
  const query = usePartnerCertificatesQuery(scope, approved);
  const reissue = useReissuePartnerCertificate(scope.kind === 'admin' ? scope.partnerId : '');
  const [confirming, setConfirming] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  const certificates = query.data ?? [];
  const current = certificates.find((c) => c.status !== 'SUPERSEDED' && c.status !== 'REVOKED') ?? null;
  const earlier = certificates.filter((c) => c !== current);

  async function download(cert: PartnerCertificateDto) {
    setBanner(null);
    setDownloading(cert.id);
    try {
      const res = await getPartnerCertificateDownloadUrl(scope, cert.id);
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Download failed' });
    } finally {
      setDownloading(null);
    }
  }

  async function issue() {
    setBanner(null);
    try {
      const cert = await reissue.mutateAsync();
      setConfirming(false);
      setBanner({ kind: 'ok', text: `Certificate ${cert.certificateNo} issued. The earlier one is marked as replaced.` });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Could not issue the certificate' });
    }
  }

  return (
    <section className="glass-panel p-5 text-xs" aria-labelledby="partner-cert-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="partner-cert-heading" className="flex items-center gap-2 text-sm font-bold text-ink-950">
            <Award className="h-4 w-4 text-navy-900" /> Authorized Partner Certificate
          </h2>
          <p className="mt-0.5 text-[11px] text-ink-500">
            Digitally signed PDF issued on approval. Anyone can check it by scanning its QR code.
          </p>
        </div>
        {canReissue && approved && !confirming && (
          <button type="button" onClick={() => setConfirming(true)} className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-[11px]">
            <RefreshCw className="h-3.5 w-3.5" /> {current ? 'Issue new certificate' : 'Issue certificate'}
          </button>
        )}
      </div>

      {confirming && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-navy-900/15 bg-navy-50 p-3 text-[11px] text-ink-700">
          <span className="flex-1">
            {current
              ? 'A new certificate replaces the current one. The old QR code will show "Replaced".'
              : 'Issue a signed certificate for this partner now?'}
          </span>
          <button type="button" onClick={issue} disabled={reissue.isPending} className="btn-royal px-3 py-1.5 text-[11px]">
            {reissue.isPending ? 'Issuing…' : 'Issue'}
          </button>
          <button type="button" onClick={() => setConfirming(false)} disabled={reissue.isPending} className="btn-ghost px-3 py-1.5 text-[11px]">
            Cancel
          </button>
        </div>
      )}

      {banner && (
        <div className="mt-3">
          <Notice kind={banner.kind} text={banner.text} />
        </div>
      )}

      <div className="mt-4">
        {!approved ? (
          <p className="text-ink-500">The certificate is issued when the partner is approved.</p>
        ) : query.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : query.isError ? (
          <Notice kind="err" text="Could not load certificates. Refresh the page to try again." />
        ) : !current ? (
          <p className="text-ink-500">
            No active certificate.{canReissue ? ' Use “Issue certificate” to create one.' : ' Contact AnexSECURE support to get one issued.'}
          </p>
        ) : (
          <div className="rounded-xl border border-ink-300/40 bg-canvas-card p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-navy-900">{current.certificateNo}</span>
              <StatusChip status={current.status} />
              {current.signed ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-navy-50 px-2 py-0.5 text-[10px] font-bold text-navy-700" title={current.signerName ?? undefined}>
                  <ShieldCheck className="h-3 w-3" /> Digitally signed
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-coral-50 px-2 py-0.5 text-[10px] font-bold text-coral-700">
                  <ShieldAlert className="h-3 w-3" /> Not signed
                </span>
              )}
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-ink-500">Issued</dt>
                <dd className="font-semibold text-ink-900">{formatDate(current.issuedAt)}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-ink-500">Valid until</dt>
                <dd className="font-semibold text-ink-900">{formatDate(current.validUntil)}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-ink-500">Tier</dt>
                <dd className="font-semibold text-ink-900">Tier {current.tier}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-ink-500">Size</dt>
                <dd className="font-semibold text-ink-900">{Math.max(1, Math.round(current.sizeBytes / 1024))} KB</dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {current.productLines.map((code) => (
                <span key={code} className="rounded-full border border-navy-900/15 px-2 py-0.5 text-[10px] font-semibold text-navy-900">
                  {productLineLabel(code)}
                </span>
              ))}
            </div>
            <p className="mt-3 truncate font-mono text-[10px] text-ink-500" title={current.sha256}>
              SHA-256 {current.sha256}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => download(current)}
                disabled={downloading === current.id}
                className="btn-royal flex items-center gap-1.5 px-3 py-1.5 text-[11px]"
              >
                <Download className="h-3.5 w-3.5" /> {downloading === current.id ? 'Preparing…' : 'Download PDF'}
              </button>
              <a href={current.verifyUrl} target="_blank" rel="noopener noreferrer" className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-[11px]">
                <ExternalLink className="h-3.5 w-3.5" /> Open verify page
              </a>
            </div>
          </div>
        )}

        {approved && earlier.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-[11px] font-semibold text-ink-700">Earlier certificates ({earlier.length})</summary>
            <ul className="mt-2 divide-y divide-ink-300/30">
              {earlier.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="font-mono text-[11px] text-ink-900">{c.certificateNo}</span>
                  <StatusChip status={c.status} />
                  <span className="text-[11px] text-ink-500">
                    {formatDate(c.issuedAt)} to {formatDate(c.validUntil)}
                  </span>
                  <button
                    type="button"
                    onClick={() => download(c)}
                    disabled={downloading === c.id}
                    className="btn-ghost ml-auto px-2 py-1 text-[11px]"
                    aria-label={`Download certificate ${c.certificateNo}`}
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}
