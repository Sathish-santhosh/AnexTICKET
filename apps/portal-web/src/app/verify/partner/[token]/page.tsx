import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle, BadgeCheck, Clock, ShieldCheck, ShieldX } from 'lucide-react';
import type { PartnerCertificateStatus, PublicPartnerCertificateView } from '@anexticket/shared';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Verify partner certificate | AnexSECURE',
  robots: { index: false, follow: false },
};

type Lookup = { kind: 'found'; cert: PublicPartnerCertificateView } | { kind: 'missing' } | { kind: 'error' };

async function lookup(token: string): Promise<Lookup> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return { kind: 'missing' };
  const base = (process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1').replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/verify/partner-certificates/${encodeURIComponent(token)}`, { cache: 'no-store' });
    if (res.status === 404) return { kind: 'missing' };
    if (!res.ok) return { kind: 'error' };
    const json = (await res.json()) as { success: boolean; data?: PublicPartnerCertificateView };
    return json.success && json.data ? { kind: 'found', cert: json.data } : { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}

const VERDICT: Record<PartnerCertificateStatus, { title: string; body: string; tone: string; Icon: typeof BadgeCheck }> = {
  VALID: {
    title: 'Genuine and valid',
    body: 'AnexSECURE issued this certificate and the partner is currently authorized.',
    tone: 'border-signalGreen-600/30 bg-signalGreen-50 text-signalGreen-700',
    Icon: BadgeCheck,
  },
  EXPIRED: {
    title: 'Genuine, but expired',
    body: 'AnexSECURE issued this certificate, but its validity period has ended.',
    tone: 'border-coral-600/30 bg-coral-50 text-coral-700',
    Icon: Clock,
  },
  SUPERSEDED: {
    title: 'Replaced by a newer certificate',
    body: 'This certificate was genuine but has been replaced. Ask the partner for their current certificate.',
    tone: 'border-coral-600/30 bg-coral-50 text-coral-700',
    Icon: AlertTriangle,
  },
  REVOKED: {
    title: 'Revoked',
    body: 'AnexSECURE has withdrawn this certificate. The partner is not authorized on its basis.',
    tone: 'border-signalRed-600/30 bg-signalRed-50 text-signalRed-700',
    Icon: ShieldX,
  },
  PARTNER_INACTIVE: {
    title: 'Partner not currently active',
    body: 'The certificate is genuine, but this partner is not active with AnexSECURE right now.',
    tone: 'border-coral-600/30 bg-coral-50 text-coral-700',
    Icon: AlertTriangle,
  },
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'long', year: 'numeric' });
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-3 py-2 text-sm">
      <dt className="text-ink-500">{label}</dt>
      <dd className="font-semibold text-ink-950">{value}</dd>
    </div>
  );
}

export default async function VerifyPartnerCertificatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const result = await lookup(token);
  const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@anexticket.local';

  return (
    <main className="min-h-screen bg-canvas px-4 py-10">
      <div className="mx-auto max-w-xl">
        <div className="mb-6 flex items-center gap-2">
          <ShieldCheck className="h-6 w-6 text-navy-900" aria-hidden />
          <span className="text-lg font-extrabold tracking-tight text-navy-900">AnexSECURE</span>
          <span className="ml-auto text-xs font-semibold uppercase tracking-wide text-ink-500">Certificate check</span>
        </div>

        {result.kind === 'found' ? (
          (() => {
            const { cert } = result;
            const verdict = VERDICT[cert.status];
            const place = [cert.city, cert.state].filter(Boolean).join(', ');
            return (
              <div className="space-y-4">
                <div className={`flex items-start gap-3 rounded-2xl border p-4 ${verdict.tone}`} role="status">
                  <verdict.Icon className="mt-0.5 h-6 w-6 shrink-0" aria-hidden />
                  <div>
                    <h1 className="text-base font-bold">{verdict.title}</h1>
                    <p className="mt-0.5 text-sm">{verdict.body}</p>
                  </div>
                </div>

                <section className="rounded-2xl border border-ink-300/40 bg-canvas-card p-5 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Authorized Service Partner</p>
                  <h2 className="mt-1 text-xl font-bold text-navy-900">{cert.partnerName}</h2>
                  {cert.tradeName && <p className="text-sm text-ink-700">Trading as {cert.tradeName}</p>}
                  <dl className="mt-4 divide-y divide-ink-300/30">
                    <Row label="Certificate No." value={<span className="font-mono">{cert.certificateNo}</span>} />
                    {place && <Row label="Location" value={place} />}
                    {cert.gstin && <Row label="GSTIN" value={<span className="font-mono">{cert.gstin}</span>} />}
                    <Row
                      label="Product lines"
                      value={
                        <div className="flex flex-wrap gap-1.5">
                          {cert.productLines.map((p) => (
                            <span key={p.code} className="rounded-full border border-navy-900/15 px-2 py-0.5 text-xs font-semibold text-navy-900">
                              {p.label}
                            </span>
                          ))}
                        </div>
                      }
                    />
                    <Row label="Partner tier" value={`Tier ${cert.tier}`} />
                    <Row label="Issued on" value={formatDate(cert.issuedAt)} />
                    <Row label="Valid until" value={formatDate(cert.validUntil)} />
                    <Row label="Signature" value={cert.signed ? `Digitally signed by ${cert.signerName ?? 'AnexSECURE'}` : 'Issued electronically (not signed)'} />
                  </dl>
                  <p className="mt-4 break-all rounded-lg bg-canvas-muted p-3 font-mono text-[11px] text-ink-700">
                    <span className="font-sans font-semibold">PDF SHA-256:</span> {cert.sha256}
                  </p>
                  <p className="mt-2 text-xs text-ink-500">
                    The details above come from AnexSECURE records. If the PDF you were shown has different details, it was altered.
                  </p>
                </section>
              </div>
            );
          })()
        ) : (
          <div
            className={`flex items-start gap-3 rounded-2xl border p-4 ${
              result.kind === 'missing' ? 'border-signalRed-600/30 bg-signalRed-50 text-signalRed-700' : 'border-coral-600/30 bg-coral-50 text-coral-700'
            }`}
            role="status"
          >
            {result.kind === 'missing' ? <ShieldX className="mt-0.5 h-6 w-6 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0" aria-hidden />}
            <div>
              <h1 className="text-base font-bold">{result.kind === 'missing' ? 'Certificate not recognised' : 'Could not check right now'}</h1>
              <p className="mt-0.5 text-sm">
                {result.kind === 'missing'
                  ? 'AnexSECURE has no certificate for this link. Do not rely on the document you were shown.'
                  : 'The verification service did not respond. Try again in a few minutes.'}
              </p>
            </div>
          </div>
        )}

        <p className="mt-6 text-center text-xs text-ink-500">
          Questions? Write to{' '}
          <a href={`mailto:${supportEmail}`} className="font-semibold text-navy-900 underline">
            {supportEmail}
          </a>
          {' · '}
          <Link href="/welcome" className="font-semibold text-navy-900 underline">
            About AnexSECURE
          </Link>
        </p>
      </div>
    </main>
  );
}
