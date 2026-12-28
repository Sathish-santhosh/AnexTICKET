'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  Ban,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Hourglass,
  IdCard,
  Landmark,
  MapPin,
  Phone,
  RefreshCw,
  UserCircle2,
  Wrench,
  XCircle,
} from 'lucide-react';
import { AdminEngineerDetail, EngineerRow, TicketStatus, ageOn } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, DataTableColumn } from '@/components/data-table';
import {
  Avatar,
  Banner,
  DetailDrawer,
  DetailSection,
  FilterSelect,
  InfoGrid,
  PageHeader,
  StatTiles,
  ViewButton,
  formatDate,
  formatDateTime,
  timeAgo,
} from '@/components/list-kit';
import { PRODUCT_LABEL, StatusBadge } from '@/components/ticket-ui';
import { useAdminEngineerDetailQuery, useAdminEngineersQuery, useVerifyEngineerMutation } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useProductLines } from '@/lib/product-lines';

type Status = EngineerRow['verificationStatus'];

const STATUS_META: Record<Status, { label: string; cls: string }> = {
  VERIFIED: { label: 'Verified', cls: 'bg-signalGreen-50 text-signalGreen-700' },
  PENDING: { label: 'Waiting for partner', cls: 'bg-coral-50 text-coral-600' },
  REJECTED: { label: 'Rejected', cls: 'bg-signalRed-50 text-signalRed-700' },
  SUSPENDED: { label: 'Suspended', cls: 'bg-signalRed-50 text-signalRed-700' },
};

const DOC_LABEL: Record<string, string> = {
  PROFILE_PHOTO: 'Profile photo',
  AADHAAR_MASKED: 'Aadhaar (masked)',
  ID_CARD: 'ID card',
  POLICE_VERIFICATION: 'Police verification',
  CERTIFICATE: 'Certificate',
  DRIVING_LICENCE: 'Driving licence',
  BANK_PROOF: 'Bank proof',
};

function EngStatus({ status }: { status: Status }) {
  const m = STATUS_META[status] ?? STATUS_META.PENDING;
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-bold ${m.cls}`}>{m.label}</span>;
}

export default function AdminEngineersPage() {
  const { user, hasPermission } = useAuth();
  const canView = hasPermission('partner:read_all');
  const productLines = useProductLines();

  const [status, setStatus] = useState<string>('');
  const [partner, setPartner] = useState('');
  const [skill, setSkill] = useState('');
  const [city, setCity] = useState('');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  // Deep links: /engineers?tab=PENDING, /engineers?view=<engineerId>
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get('tab');
    if (t && t in STATUS_META) setStatus(t);
    const v = sp.get('view');
    if (v) setOpenId(v);
  }, []);

  const engineersQuery = useAdminEngineersQuery('ALL', Boolean(user && canView));
  const all = useMemo(() => engineersQuery.data ?? [], [engineersQuery.data]);

  const counts = useMemo(() => {
    const c = { ALL: all.length, VERIFIED: 0, PENDING: 0, REJECTED: 0, SUSPENDED: 0, BUSY: 0 };
    for (const e of all) {
      c[e.verificationStatus] += 1;
      if ((e.openJobs ?? 0) > 0) c.BUSY += 1;
    }
    return c;
  }, [all]);

  const partnerOptions = useMemo(() => {
    const m = new Map<string, { label: string; count: number }>();
    for (const e of all) {
      const cur = m.get(e.partnerId) ?? { label: e.partnerName ?? 'Partner', count: 0 };
      cur.count += 1;
      m.set(e.partnerId, cur);
    }
    return [...m.entries()].map(([value, v]) => ({ value, label: v.label, count: v.count })).sort((a, b) => a.label.localeCompare(b.label));
  }, [all]);

  const cityOptions = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of all) if (e.city) m.set(e.city, (m.get(e.city) ?? 0) + 1);
    return [...m.entries()].map(([value, count]) => ({ value, label: value, count })).sort((a, b) => a.label.localeCompare(b.label));
  }, [all]);

  const skillOptions = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of all) for (const s of e.skills) m.set(s, (m.get(s) ?? 0) + 1);
    return [...m.entries()].map(([value, count]) => ({ value, label: productLines.shortLabel(value), count }));
  }, [all, productLines]);

  const rows = useMemo(
    () =>
      all.filter(
        (e) =>
          (!status || (status === 'BUSY' ? (e.openJobs ?? 0) > 0 : e.verificationStatus === status)) &&
          (!partner || e.partnerId === partner) &&
          (!skill || e.skills.includes(skill)) &&
          (!city || e.city === city),
      ),
    [all, status, partner, skill, city],
  );

  const activeFilterCount = [status, partner, skill, city].filter(Boolean).length + (search ? 1 : 0);

  function exportCsv() {
    const header = ['AXE ID', 'Name', 'Phone', 'Email', 'Partner', 'City', 'Skills', 'Experience (yrs)', 'Status', 'Open jobs', 'Added'];
    const lines = rows.map((e) =>
      [
        e.anexEngineerId,
        e.fullName,
        e.phone,
        e.email ?? '',
        e.partnerName ?? '',
        e.city ?? '',
        e.skills.join(' '),
        e.experienceYears ?? '',
        STATUS_META[e.verificationStatus]?.label ?? e.verificationStatus,
        e.openJobs ?? 0,
        formatDate(e.createdAt),
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(','),
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'engineers.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns = useMemo<DataTableColumn<EngineerRow>[]>(
    () => [
      {
        key: 'engineer',
        header: 'Engineer',
        sortValue: (e) => e.fullName,
        render: (e) => (
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar name={e.fullName} tone="orange" size="sm" />
            <div className="min-w-0">
              <div className="truncate font-bold text-ink-950">{e.fullName}</div>
              <div className="truncate font-mono text-[11px] text-navy-900">
                {e.anexEngineerId} · {e.phone}
              </div>
            </div>
          </div>
        ),
      },
      {
        key: 'partner',
        header: 'Partner',
        sortValue: (e) => e.partnerName ?? '',
        render: (e) => <span className="text-ink-900">{e.partnerName || '—'}</span>,
      },
      {
        key: 'skills',
        header: 'Skills',
        render: (e) => (
          <div className="flex flex-wrap gap-1">
            {e.skills.length === 0 && <span className="text-ink-400">—</span>}
            {e.skills.map((s) => (
              <span key={s} className="rounded bg-navy-50 px-1.5 py-0.5 text-[10px] font-bold text-navy-900">
                {productLines.shortLabel(s)}
              </span>
            ))}
          </div>
        ),
      },
      {
        key: 'city',
        header: 'Based in',
        sortValue: (e) => e.city ?? '',
        render: (e) => (
          <div>
            <div className="text-ink-900">{e.city ?? '—'}</div>
            {e.experienceYears !== null && e.experienceYears !== undefined && (
              <div className="text-[11px] text-ink-500">{e.experienceYears} yrs experience</div>
            )}
          </div>
        ),
      },
      {
        key: 'jobs',
        header: 'Open jobs',
        align: 'center',
        sortValue: (e) => e.openJobs ?? 0,
        render: (e) =>
          (e.openJobs ?? 0) > 0 ? (
            <span className="rounded-full bg-tealBrand-50 px-2 py-0.5 text-[11px] font-bold text-tealBrand-700">{e.openJobs}</span>
          ) : (
            <span className="text-ink-400">0</span>
          ),
      },
      {
        key: 'status',
        header: 'Status',
        sortValue: (e) => e.verificationStatus,
        render: (e) => <EngStatus status={e.verificationStatus} />,
      },
      {
        key: 'view',
        header: '',
        align: 'right',
        render: (e) => <ViewButton onClick={() => setOpenId(e.id)} />,
      },
    ],
    [productLines],
  );

  return (
    <AdminShell>
      <div className="space-y-5">
        <PageHeader
          icon={Wrench}
          title="Field engineers"
          subtitle="Every engineer partners have added. Partners verify or reject their own engineers; here you can see each engineer's full profile, KYC, documents and job history."
          actions={[
            { label: 'Download list (CSV)', icon: Download, onClick: exportCsv, disabled: rows.length === 0 },
            { label: 'Refresh', icon: RefreshCw, onClick: () => void engineersQuery.refetch() },
          ]}
        />

        <StatTiles
          loading={Boolean(user && canView) && engineersQuery.isPending}
          active={status || 'ALL'}
          onSelect={(k) => setStatus(k === 'ALL' || status === k ? '' : k)}
          items={[
            { key: 'ALL', label: 'All engineers', value: counts.ALL, hint: `${partnerOptions.length} partners`, icon: Wrench, tone: 'ink' },
            { key: 'VERIFIED', label: 'Verified', value: counts.VERIFIED, hint: 'Can take jobs', icon: BadgeCheck, tone: 'green' },
            { key: 'PENDING', label: 'Waiting', value: counts.PENDING, hint: 'Partner to verify', icon: Hourglass, tone: 'orange' },
            { key: 'REJECTED', label: 'Rejected', value: counts.REJECTED, hint: 'By their partner', icon: XCircle, tone: 'red' },
            { key: 'SUSPENDED', label: 'Suspended', value: counts.SUSPENDED, hint: 'Blocked from jobs', icon: Ban, tone: 'red' },
            { key: 'BUSY', label: 'On a job', value: counts.BUSY, hint: 'Has open jobs now', icon: Briefcase, tone: 'teal' },
          ]}
        />

        {!canView && user && <Banner kind="info">You don&apos;t have access to engineer profiles.</Banner>}
        {engineersQuery.isError && <Banner kind="err">Couldn&apos;t load engineers. Please retry.</Banner>}

        <DataTable
          rows={rows}
          columns={columns}
          getRowId={(e) => e.id}
          onRowClick={(e) => setOpenId(e.id)}
          loading={!user || (canView && engineersQuery.isPending)}
          skeletonRows={6}
          minWidthClass="min-w-[960px]"
          defaultPageSize={20}
          pageSizeOptions={[10, 20, 50, 100]}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search name, AXE ID, phone or partner"
          searchFilter={(e, q) =>
            e.fullName.toLowerCase().includes(q) ||
            e.anexEngineerId.toLowerCase().includes(q) ||
            e.phone.toLowerCase().includes(q) ||
            (e.email ?? '').toLowerCase().includes(q) ||
            (e.partnerName ?? '').toLowerCase().includes(q)
          }
          filters={
            <>
              <FilterSelect label="Partner" value={partner} onChange={setPartner} options={partnerOptions} />
              <FilterSelect label="Skill" value={skill} onChange={setSkill} options={skillOptions} />
              <FilterSelect label="City" value={city} onChange={setCity} options={cityOptions} />
            </>
          }
          activeFilterCount={activeFilterCount}
          onClearFilters={() => {
            setStatus('');
            setPartner('');
            setSkill('');
            setCity('');
            setSearch('');
          }}
          emptyTitle="No engineers match"
          emptyDescription="Try another search, or clear the filters."
        />
      </div>

      <EngineerDrawer engineerId={openId} onClose={() => setOpenId(null)} />
    </AdminShell>
  );
}

/* ───────────────────────── Engineer detail ───────────────────────── */

function EngineerDrawer({ engineerId, onClose }: { engineerId: string | null; onClose: () => void }) {
  const { hasPermission } = useAuth();
  const canAct = hasPermission('engineer:verify');
  const detail = useAdminEngineerDetailQuery(engineerId);
  const verify = useVerifyEngineerMutation();
  const [suspending, setSuspending] = useState(false);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  if (!engineerId) return null;
  const e = detail.data;

  const decide = async (decision: 'SUSPENDED' | 'VERIFIED', why?: string) => {
    if (!e) return;
    setMsg(null);
    try {
      await verify.mutateAsync({ engineerId: e.id, decision, rejectionReason: why });
      setMsg({ kind: 'ok', text: decision === 'SUSPENDED' ? `${e.fullName} is suspended from jobs.` : `${e.fullName} can take jobs again.` });
      setSuspending(false);
      setReason('');
      void detail.refetch();
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    }
  };

  const close = () => {
    setSuspending(false);
    setReason('');
    setMsg(null);
    onClose();
  };

  const footer =
    e && canAct && (e.verificationStatus === 'VERIFIED' || e.verificationStatus === 'SUSPENDED') ? (
      suspending ? (
        <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3">
          <label htmlFor="eng-suspend" className="text-xs font-bold text-signalRed-700">
            Why suspend {e.fullName}?
          </label>
          <p className="mt-0.5 text-[11px] text-signalRed-700">
            Use this for safety or compliance only. Day-to-day verification stays with the partner.
          </p>
          <textarea
            id="eng-suspend"
            rows={2}
            value={reason}
            onChange={(ev) => setReason(ev.target.value)}
            placeholder="e.g. Customer safety complaint under review"
            className="input-light mt-2 text-xs"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setSuspending(false)} className="btn-ghost py-1.5 text-xs">
              Cancel
            </button>
            <button
              type="button"
              disabled={reason.trim().length < 3 || verify.isPending}
              onClick={() => void decide('SUSPENDED', reason.trim())}
              className="rounded-xl bg-signalRed-600 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
            >
              Suspend from jobs
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] text-ink-500">Verify and reject are done by the partner.</p>
          {e.verificationStatus === 'VERIFIED' ? (
            <button
              type="button"
              onClick={() => setSuspending(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-signalRed-600 px-3.5 py-2 text-xs font-bold text-white"
            >
              <Ban className="h-3.5 w-3.5" /> Suspend
            </button>
          ) : (
            <button type="button" disabled={verify.isPending} onClick={() => void decide('VERIFIED')} className="btn-royal rounded-xl py-2 text-xs">
              <CheckCircle2 className="h-3.5 w-3.5" /> Lift suspension
            </button>
          )}
        </div>
      )
    ) : undefined;

  return (
    <DetailDrawer
      open
      onClose={close}
      title={e?.fullName ?? 'Loading…'}
      subtitle={e ? `${e.anexEngineerId}${e.employeeCode ? ` · Employee code ${e.employeeCode}` : ''}` : undefined}
      header={
        e && (
          <div className="flex flex-wrap items-center gap-2">
            <EngStatus status={e.verificationStatus} />
            {!e.isActive && (
              <span className="rounded-full bg-canvas-well px-2.5 py-0.5 text-[10px] font-bold text-ink-500">Inactive</span>
            )}
            {e.skills.map((s) => (
              <span key={s} className="chip-navy rounded-full px-2.5 py-0.5 text-[10px] font-bold">
                {PRODUCT_LABEL[s] ?? s}
              </span>
            ))}
          </div>
        )
      }
      footer={footer}
    >
      {msg && <Banner kind={msg.kind}>{msg.text}</Banner>}
      {detail.isPending && (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton h-28 rounded-2xl" />
          ))}
        </div>
      )}
      {detail.isError && <Banner kind="err">{detail.error.message}</Banner>}
      {e && <EngineerBody e={e} />}
    </DetailDrawer>
  );
}

function EngineerBody({ e }: { e: AdminEngineerDetail }) {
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
                <Link href={`/requests/${t.id}`} className="flex items-center gap-3 py-2.5 transition hover:bg-canvas-well">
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

function Mini({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-canvas-well px-2 py-2">
      <div className="truncate text-sm font-bold tabular-nums text-ink-950">{value}</div>
      <div className="text-[10px] font-semibold text-ink-500">{label}</div>
    </div>
  );
}
