'use client';

import React from 'react';
import Link from 'next/link';
import { BadgeCheck, Building2, FileText, Mail, Phone, Settings, ShieldAlert, Wrench } from 'lucide-react';
import { ErrorNote, formatDate, PRODUCT_LINE_META } from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';
import { useEngineerProfile } from '@/lib/engineer-api';

const DOC_LABELS: Record<string, string> = {
  PROFILE_PHOTO: 'Profile photo',
  AADHAAR_MASKED: 'Aadhaar (masked)',
  ID_CARD: 'ID card',
  POLICE_VERIFICATION: 'Police verification',
  CERTIFICATE: 'Certificate',
};

const REVIEW_TONE: Record<string, string> = {
  APPROVED: 'bg-tealBrand-50 text-tealBrand-700',
  PENDING: 'bg-brandOrange-50 text-brandOrange',
  REJECTED: 'bg-signalRed-50 text-signalRed-700',
};

function Row({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-900">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <div className="text-xs font-semibold text-ink-500">{label}</div>
        <div className="break-words text-sm font-semibold text-ink-950">{value || '—'}</div>
      </div>
    </div>
  );
}

/** The engineer's own identity card: read-only, because the service desk and AnexSECURE own it. */
export function EngineerProfileView({ enabled }: { enabled: boolean }) {
  const q = useEngineerProfile(enabled);
  const p = q.data;

  if (q.isError) return <ErrorNote message={q.error.message} />;
  if (!p) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-48 rounded-xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }
  const verified = p.verificationStatus === 'VERIFIED' && p.isActive;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-950">My profile</h1>
          <p className="mt-0.5 text-sm text-ink-500">Your service desk keeps these details. Ask them to correct anything.</p>
        </div>
        <Link href="/settings" className="chrome-btn self-start">
          <Settings className="h-4 w-4" /> Settings
        </Link>
      </div>

      <section className="glass-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-50 text-xl font-extrabold text-navy-900">
            {p.fullName
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0])
              .join('')
              .toUpperCase()}
          </span>
          <div className="min-w-0">
            <div className="text-lg font-bold text-ink-950">{p.fullName}</div>
            <div className="font-mono text-xs font-semibold text-ink-500">
              {p.anexEngineerId}
              {p.employeeCode ? ` · ${p.employeeCode}` : ''}
            </div>
          </div>
          <span
            className={`ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              verified ? 'bg-tealBrand-50 text-tealBrand-700' : 'bg-brandOrange-50 text-brandOrange'
            }`}
          >
            {verified ? <BadgeCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
            {!p.isActive ? 'Inactive' : p.verificationStatus.charAt(0) + p.verificationStatus.slice(1).toLowerCase()}
          </span>
        </div>
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Row icon={Phone} label="Mobile (sign-in)" value={<span className="font-mono">{p.phone}</span>} />
          <Row icon={Mail} label="Email" value={p.email} />
          <Row icon={Building2} label="Service desk" value={`${p.partner.name}${p.partner.city ? `, ${p.partner.city}` : ''}`} />
          <Row
            icon={Phone}
            label="Desk contact"
            value={[p.partner.contactPhone, p.partner.contactEmail].filter(Boolean).join(' · ')}
          />
          <Row icon={BadgeCheck} label="Joined" value={formatDate(p.joinedAt)} />
          <Row icon={BadgeCheck} label="Verified on" value={p.verifiedAt ? formatDate(p.verifiedAt) : null} />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="glass-panel p-5 sm:p-6" aria-labelledby="skills-title">
          <h2 id="skills-title" className="flex items-center gap-2 text-base font-bold text-ink-950">
            <Wrench className="h-4 w-4 text-navy-900" /> Skills
          </h2>
          {p.skills.length === 0 ? (
            <p className="mt-3 text-sm text-ink-500">No skills on file.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {p.skills.map((s) => {
                const meta = PRODUCT_LINE_META[s.productLine];
                const Icon = meta?.icon ?? Wrench;
                return (
                  <li key={s.productLine} className="flex items-center gap-3">
                    <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${meta?.tile ?? 'bg-navy-50 text-navy-900'}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="text-sm font-semibold text-ink-950">{meta?.label ?? s.productLine}</span>
                    <span className="ml-auto text-xs font-semibold text-ink-500">{s.level.charAt(0) + s.level.slice(1).toLowerCase()}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="glass-panel p-5 sm:p-6" aria-labelledby="docs-title">
          <h2 id="docs-title" className="flex items-center gap-2 text-base font-bold text-ink-950">
            <FileText className="h-4 w-4 text-navy-900" /> Documents
          </h2>
          {p.documents.length === 0 ? (
            <p className="mt-3 text-sm text-ink-500">No documents yet. Your service desk uploads them for verification.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {p.documents.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <div className="text-sm font-semibold text-ink-950">{DOC_LABELS[d.docType] ?? d.docType}</div>
                    <div className="text-xs text-ink-500">
                      Uploaded {formatDate(d.uploadedAt)}
                      {d.expiresAt ? ` · expires ${formatDate(d.expiresAt)}` : ''}
                    </div>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${REVIEW_TONE[d.reviewStatus] ?? 'bg-canvas-muted text-ink-700'}`}>
                    {d.reviewStatus.charAt(0) + d.reviewStatus.slice(1).toLowerCase()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
