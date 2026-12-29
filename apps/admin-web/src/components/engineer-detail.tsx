'use client';

import React from 'react';
import Link from 'next/link';
import { Building2, Clock, FileText, IdCard, Landmark, MapPin, Phone, UserCircle2 } from 'lucide-react';
import { ageOn, type AdminEngineerDetail, type EngineerRow, type TicketStatus } from '@anexticket/shared';
import { Avatar, Banner, DetailSection, InfoGrid, formatDate, formatDateTime, timeAgo } from '@/components/list-kit';
import { PRODUCT_LABEL, StatusBadge } from '@/components/ticket-ui';

/** Full engineer profile (KYC masked), shared by the admin and partner engineer drawers. */

export type EngineerVerification = EngineerRow['verificationStatus'];

export const STATUS_META: Record<EngineerVerification, { label: string; cls: string }> = {
  VERIFIED: { label: 'Verified', cls: 'bg-signalGreen-50 text-signalGreen-700' },
  PENDING: { label: 'Waiting for partner', cls: 'bg-coral-50 text-coral-600' },
  REJECTED: { label: 'Rejected', cls: 'bg-signalRed-50 text-signalRed-700' },
  SUSPENDED: { label: 'Suspended', cls: 'bg-signalRed-50 text-signalRed-700' },
};

export const DOC_LABEL: Record<string, string> = {
  PROFILE_PHOTO: 'Profile photo',
  AADHAAR_MASKED: 'Aadhaar (masked)',
  ID_CARD: 'ID card',
  POLICE_VERIFICATION: 'Police verification',
  CERTIFICATE: 'Certificate',
  DRIVING_LICENCE: 'Driving licence',
  BANK_PROOF: 'Bank proof',
};

export function EngStatus({ status }: { status: EngineerVerification }) {
  const m = STATUS_META[status] ?? STATUS_META.PENDING;
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-bold ${m.cls}`}>{m.label}</span>;
}

export function EngineerBody({ e, scope = 'admin' }: { e: AdminEngineerDetail; scope?: 'admin' | 'partner' }) {
  const age = e.dateOfBirth ? ageOn(e.dateOfBirth) : null;
  const dlExpired = e.drivingLicenceExpiry ? new Date(e.drivingLicenceExpiry) < new Date() : false;
  return (
    <>
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-canvas-card p-4">
        <Avatar name={e.fullName} tone="orange" size="lg" />
        <div className="grid flex-1 grid-cols-2 gap-2 text-center sm:grid-cols-4">
          <Mini label="Total jobs" value={e.stats.totalJobs} />
          <Mini label="Open now" value={e.stats.openJobs} />
          <Mini label="Completed" value={e.stats.completedJobs} />
          <Mini label="Last job" value={e.stats.lastJobAt ? timeAgo(e.stats.lastJobAt) : '—'} />
        </div>
      </div>

      {e.verificationStatus === 'REJECTED' && e.rejectionReason && (
        <Banner kind="err">Rejected by partner: {e.rejectionReason}</Banner>
      )}
      {e.verificationStatus === 'SUSPENDED' && e.rejectionReason && <Banner kind="err">Suspended: {e.rejectionReason}</Banner>}

      <DetailSection title="Personal & KYC" icon={IdCard}>
        <InfoGrid
          items={[
            { label: 'Date of birth', value: e.dateOfBirth ? `${formatDate(e.dateOfBirth)}${age !== null ? ` (${age} yrs)` : ''}` : null },
            { label: 'Gender', value: e.gender ? e.gender.charAt(0) + e.gender.slice(1).toLowerCase() : null },
            { label: 'Qualification', value: e.qualification },
            { label: 'Experience', value: e.experienceYears !== null ? `${e.experienceYears} years` : null },
            { label: 'Aadhaar', value: e.aadhaarMasked, mono: true },
            { label: 'Aadhaar consent', value: e.aadhaarConsentAt ? formatDateTime(e.aadhaarConsentAt) : null },
            { label: 'Driving licence', value: e.drivingLicenceNo, mono: true },
            {
              label: 'Licence valid till',
              value: e.drivingLicenceExpiry ? (
                <span className={dlExpired ? 'text-signalRed-700' : ''}>
                  {formatDate(e.drivingLicenceExpiry)}
                  {dlExpired ? ' (expired)' : ''}
                </span>
              ) : null,
            },
          ]}
        />
      </DetailSection>

      <DetailSection title="Contact & address" icon={Phone}>
        <InfoGrid
          items={[
            { label: 'Mobile', value: e.phone },
            { label: 'Email', value: e.email },
            {
              label: 'Address',
              value: [e.addressLine, e.city, e.state, e.pincode].filter(Boolean).join(', ') || null,
              wide: true,
            },
            {
              label: 'Emergency contact',
              value: e.emergencyContactName ? `${e.emergencyContactName}${e.emergencyContactPhone ? ` · ${e.emergencyContactPhone}` : ''}` : null,
              wide: true,
            },
          ]}
        />
      </DetailSection>

      <DetailSection title="Bank details" icon={Landmark}>
        <InfoGrid
          items={[
            { label: 'Account holder', value: e.bankAccountHolder },
            { label: 'Bank', value: e.bankName },
            { label: 'Account number', value: e.bankAccountMasked, mono: true },
            { label: 'IFSC', value: e.bankIfsc, mono: true },
          ]}
        />
      </DetailSection>

      {scope === 'admin' && (
        <>
      <DetailSection
        title="Partner"
        icon={Building2}
        aside={
          <Link href={`/partners/${e.partner.id}`} className="text-[11px] font-bold text-navy-900 hover:underline">
            Open partner
          </Link>
        }
      >
        <InfoGrid
          items={[
            { label: 'Works for', value: e.partner.name },
            { label: 'Tier', value: `Tier ${e.partner.tier}` },
            { label: 'Partner city', value: e.partner.city },
            { label: 'Partner phone', value: e.partner.contactPhone },
          ]}
        />
      </DetailSection>

        </>
      )}

      <DetailSection title="Verification & account" icon={UserCircle2}>
        <InfoGrid
          items={[
            { label: 'Status', value: STATUS_META[e.verificationStatus]?.label },
            { label: 'Verified by', value: e.verifiedByName ? `${e.verifiedByName}${e.verifiedAt ? ` · ${formatDate(e.verifiedAt)}` : ''}` : null },
            { label: 'Added on', value: formatDateTime(e.createdAt) },
            { label: 'Welcome email', value: e.onboardingEmailSentAt ? `Sent ${formatDateTime(e.onboardingEmailSentAt)}` : 'Not sent' },
            { label: 'App account', value: e.account ? e.account.status.toLowerCase() : 'No account' },
            { label: 'Last sign-in', value: e.account?.lastLoginAt ? timeAgo(e.account.lastLoginAt) : 'Never' },
          ]}
        />
      </DetailSection>

      <DetailSection title={`Documents (${e.documents.length})`} icon={FileText}>
        {e.documents.length === 0 ? (
          <p className="text-xs text-ink-500">The partner hasn&apos;t uploaded any documents for this engineer yet.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {e.documents.map((d) => (
              <li key={d.id} className="flex items-start gap-2.5 rounded-xl border border-line p-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-900">
                  <FileText className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-ink-950">{DOC_LABEL[d.docType] ?? d.docType}</div>
                  <div className="truncate text-[11px] text-ink-500" title={d.originalName}>
                    {d.originalName} · {Math.max(1, Math.round(d.sizeBytes / 1024))} KB
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        d.reviewStatus === 'APPROVED'
                          ? 'bg-signalGreen-50 text-signalGreen-700'
                          : d.reviewStatus === 'REJECTED'
                            ? 'bg-signalRed-50 text-signalRed-700'
                            : 'bg-coral-50 text-coral-600'
                      }`}
                    >
                      {d.reviewStatus.toLowerCase()}
                    </span>
                    {d.expiresAt && (
                      <span className="rounded-full bg-canvas-well px-2 py-0.5 text-[10px] font-semibold text-ink-500">
                        till {formatDate(d.expiresAt)}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </DetailSection>

      <DetailSection title="Recent jobs" icon={Clock}>
        {e.recentJobs.length === 0 ? (
          <p className="text-xs text-ink-500">No jobs assigned yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {e.recentJobs.map((t) => (
              <li key={t.id}>
                <Link href={scope === 'partner' ? `/partner/requests/${t.id}` : `/requests/${t.id}`} className="flex items-center gap-3 py-2.5 transition hover:bg-canvas-well">
                  <span className="font-mono text-xs font-bold text-navy-900">{t.ticketNo}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-ink-700">
                    {PRODUCT_LABEL[t.serviceCategoryCode] ?? t.serviceCategoryCode}
                    {t.siteCity ? ` · ${t.siteCity}` : ''}
                  </span>
                  <StatusBadge status={t.status as TicketStatus} />
                  <span className="hidden whitespace-nowrap text-[11px] text-ink-500 sm:inline">{formatDate(t.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </DetailSection>

      <div className="flex items-center gap-1.5 px-1 text-[11px] text-ink-500">
        <MapPin className="h-3 w-3" /> Full Aadhaar and bank account numbers are encrypted and never shown.
      </div>
    </>
  );
}

export function Mini({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-canvas-well px-2 py-2">
      <div className="truncate text-sm font-bold tabular-nums text-ink-950">{value}</div>
      <div className="text-[10px] font-semibold text-ink-500">{label}</div>
    </div>
  );
}
