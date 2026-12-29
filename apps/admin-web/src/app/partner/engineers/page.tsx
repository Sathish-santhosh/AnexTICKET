'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  CheckCircle2,
  ClipboardList,
  Download,
  FileUp,
  Hourglass,
  KeyRound,
  Loader2,
  Mail,
  RefreshCw,
  Truck,
  UserPlus,
  UserX,
  Users,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { ApiClientError } from '@anexticket/api-client';
import { engineerDocumentTypes, type PartnerDashboardEngineerRow } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, type DataTableColumn } from '@/components/data-table';
import { EngineerBody, EngStatus } from '@/components/engineer-detail';
import { Avatar, Banner, DetailDrawer, FilterSelect, PageHeader, StatTiles, ViewButton, type StatTile } from '@/components/list-kit';
import { Stars, VerificationChip } from '@/components/partner-desk-ui';
import { PRODUCT_LABEL } from '@/components/ticket-ui';
import { partnerUploadEngineerDocument, usePartnerSelfDossierQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import {
  usePartnerDashboardQuery,
  usePartnerEngineerDetailQuery,
  usePartnerVerifyEngineer,
  useResendEngineerOnboarding,
} from '@/lib/partner-self-hooks';
import { useProductLines } from '@/lib/product-lines';

type EngFilter = 'ALL' | 'VERIFIED' | 'PENDING' | 'BUSY' | 'LOGIN' | 'INCOMPLETE' | 'INACTIVE';
const FILTER_LABELS: Record<EngFilter, string> = {
  ALL: 'All',
  VERIFIED: 'Verified',
  PENDING: 'Waiting for you to verify',
  BUSY: 'On a job',
  LOGIN: 'Login pending',
  INCOMPLETE: 'Profile incomplete',
  INACTIVE: 'Inactive',
};

const DOC_LABELS: Record<string, string> = {
  PROFILE_PHOTO: 'Photo',
  AADHAAR_MASKED: 'Aadhaar card (masked)',
  ID_CARD: 'ID card',
  POLICE_VERIFICATION: 'Police verification',
  CERTIFICATE: 'Training certificate',
  DRIVING_LICENCE: 'Driving licence',
  BANK_PROOF: 'Bank proof (cheque / passbook)',
};
const UPLOAD_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

function matchesFilter(e: PartnerDashboardEngineerRow, f: EngFilter): boolean {
  if (f === 'VERIFIED') return e.isActive && e.verificationStatus === 'VERIFIED';
  if (f === 'PENDING') return e.verificationStatus === 'PENDING';
  if (f === 'BUSY') return e.activeJobs > 0;
  if (f === 'LOGIN') return e.loginPending;
  if (f === 'INCOMPLETE') return !e.profileComplete;
  if (f === 'INACTIVE') return !e.isActive || e.verificationStatus === 'SUSPENDED' || e.verificationStatus === 'REJECTED';
  return true;
}

export default function PartnerEngineersPage() {
  const { user, hasPermission } = useAuth();
  const isPartner = Boolean(user && user.userType === 'PARTNER_USER');
  const canManage = isPartner && hasPermission('engineer:manage_own_partner');
  const productLines = useProductLines();

  const dossierQuery = usePartnerSelfDossierQuery(isPartner);
  const dash = usePartnerDashboardQuery(isPartner && hasPermission('dashboard:partner_read'));
  const d = dash.data;
  const docsCount = useMemo(
    () => new Map(dossierQuery.data?.engineers.map((e) => [e.id, e.documentsCount]) ?? []),
    [dossierQuery.data],
  );

  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<EngFilter>('ALL');
  const [skill, setSkill] = useState('');
  const [viewId, setViewId] = useState<string | null>(null);
  const [uploadFor, setUploadFor] = useState<PartnerDashboardEngineerRow | null>(null);
  const resendInvite = useResendEngineerOnboarding();
  const [inviteNote, setInviteNote] = useState<{ ok: boolean; text: string } | null>(null);

  // Deep links: ?tab=PENDING opens a filter, ?view=<id> opens one engineer
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const tab = sp.get('tab');
    if (tab && tab in FILTER_LABELS) setFilter(tab as EngFilter);
    const view = sp.get('view');
    if (view && /^[0-9a-f-]{36}$/i.test(view)) setViewId(view);
  }, []);

  async function resend(e: { id: string; fullName: string }) {
    setInviteNote(null);
    try {
      const r = await resendInvite.mutateAsync(e.id);
      setInviteNote(
        r.sent
          ? { ok: true, text: `Onboarding email sent to ${r.email} for ${e.fullName}.` }
          : { ok: false, text: `The email to ${r.email} could not be sent. Try again in a minute.` },
      );
    } catch (err) {
      setInviteNote({ ok: false, text: err instanceof ApiClientError ? err.message : 'Could not resend the email.' });
    }
  }

  const allRows = useMemo(() => d?.engineerRows ?? [], [d]);
  const counts = useMemo(
    () => Object.fromEntries((Object.keys(FILTER_LABELS) as EngFilter[]).map((f) => [f, allRows.filter((e) => matchesFilter(e, f)).length])) as Record<EngFilter, number>,
    [allRows],
  );
  const rows = useMemo(
    () => allRows.filter((e) => matchesFilter(e, filter) && (!skill || e.skills.includes(skill as never))),
    [allRows, filter, skill],
  );

  const tiles: StatTile[] = [
    { key: 'ALL', label: 'All engineers', value: d ? counts.ALL : '-', hint: d ? `${d.engineers.verified} verified and active` : undefined, icon: Users, tone: 'navy' },
    { key: 'VERIFIED', label: 'Verified', value: d ? counts.VERIFIED : '-', hint: d ? `${d.engineers.free} free now` : undefined, icon: BadgeCheck, tone: 'green' },
    { key: 'BUSY', label: 'On a job', value: d ? counts.BUSY : '-', hint: 'Have a request in hand', icon: Truck, tone: 'teal' },
    { key: 'PENDING', label: 'To verify', value: d ? counts.PENDING : '-', hint: counts.PENDING ? 'Check KYC and approve' : 'Nothing waiting', icon: Hourglass, tone: counts.PENDING ? 'orange' : 'ink' },
    { key: 'LOGIN', label: 'Login pending', value: d ? counts.LOGIN : '-', hint: 'Not signed in yet', icon: KeyRound, tone: 'ink' },
    { key: 'INACTIVE', label: 'Inactive', value: d ? counts.INACTIVE : '-', hint: 'Rejected, suspended or off', icon: UserX, tone: counts.INACTIVE ? 'red' : 'ink' },
  ];

  function downloadCsv() {
    const cell = (v: unknown) => {
      const t = v === null || v === undefined ? '' : String(v);
      return `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;
    };
    const head = ['Name', 'AXE ID', 'Phone', 'Status', 'Active', 'Skills', 'Jobs in hand', 'Done this month', 'Done total', 'Rating', 'Profile complete', 'Login pending', 'Added'];
    const lines = rows.map((e) =>
      [e.fullName, e.anexEngineerId, e.phone, e.verificationStatus, e.isActive ? 'yes' : 'no', e.skills.map((x) => PRODUCT_LABEL[x] ?? x).join(' / '), e.activeJobs, e.completedThisMonth, e.completedTotal, e.ratingAvg ?? '', e.profileComplete ? 'yes' : 'no', e.loginPending ? 'yes' : 'no', e.createdAt.slice(0, 10)]
        .map(cell)
        .join(','),
    );
    const blob = new Blob([`\uFEFF${[head.map(cell).join(','), ...lines].join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'engineers.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  const columns = useMemo<DataTableColumn<PartnerDashboardEngineerRow>[]>(
    () => [
      {
        key: 'engineer',
        header: 'Engineer',
        sortValue: (e) => e.fullName.toLowerCase(),
        render: (e) => (
          <div className="flex min-w-[200px] items-center gap-2.5">
            <Avatar name={e.fullName} tone={e.activeJobs ? 'teal' : 'navy'} size="sm" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 font-bold text-ink-950">
                {e.fullName}
                {!e.profileComplete && <span className="rounded-full bg-coral-50 px-2 py-0.5 text-[10px] font-bold text-coral-700">Profile incomplete</span>}
                {e.loginPending && (
                  <span
                    className="rounded-full bg-navy-50 px-2 py-0.5 text-[10px] font-bold text-navy-700"
                    title={e.onboardingEmailSentAt ? `Invite emailed ${new Date(e.onboardingEmailSentAt).toLocaleString('en-IN')}` : 'No invite emailed yet'}
                  >
                    Login pending
                  </span>
                )}
              </div>
              <div className="font-mono text-[10px] text-ink-500">
                {e.anexEngineerId} · {e.phone}
              </div>
            </div>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        sortValue: (e) => (e.isActive ? e.verificationStatus : 'ZZ_INACTIVE'),
        render: (e) => <VerificationChip status={e.verificationStatus} active={e.isActive} />,
      },
      {
        key: 'skills',
        header: 'Skills',
        render: (e) => (
          <div className="flex max-w-[220px] flex-wrap gap-1">
            {e.skills.length ? (
              e.skills.map((x) => (
                <span key={x} className="chip-navy rounded-full px-2 py-0.5 text-[10px] font-bold">
                  {PRODUCT_LABEL[x] ?? x}
                </span>
              ))
            ) : (
              <span className="text-ink-400">None</span>
            )}
          </div>
        ),
      },
      {
        key: 'docs',
        header: 'Docs',
        align: 'right',
        sortValue: (e) => docsCount.get(e.id) ?? 0,
        render: (e) => {
          const n = docsCount.get(e.id) ?? 0;
          return <span className={`tabular-nums ${n ? 'text-ink-950' : 'font-bold text-coral-700'}`}>{dossierQuery.data ? n : '-'}</span>;
        },
      },
      {
        key: 'active',
        header: 'Jobs in hand',
        align: 'right',
        sortValue: (e) => e.activeJobs,
        render: (e) =>
          e.activeJobs ? (
            <span className="font-bold tabular-nums text-coral-600">{e.activeJobs}</span>
          ) : (
            <span className="text-[11px] font-bold text-tealBrand-700">Free</span>
          ),
      },
      {
        key: 'done',
        header: 'Done (month / total)',
        align: 'right',
        sortValue: (e) => e.completedTotal,
        render: (e) => (
          <span className="tabular-nums text-ink-950">
            {e.completedThisMonth} <span className="text-ink-400">/ {e.completedTotal}</span>
          </span>
        ),
      },
      {
        key: 'rating',
        header: 'Rating',
        align: 'right',
        sortValue: (e) => e.ratingAvg ?? -1,
        render: (e) => <Stars value={e.ratingAvg} count={e.ratingCount || undefined} />,
      },
      {
        key: 'view',
        header: '',
        align: 'right',
        render: (e) => <ViewButton onClick={() => setViewId(e.id)} label={e.verificationStatus === 'PENDING' && canManage ? 'Review' : 'View'} />,
      },
    ],
    [canManage, docsCount, dossierQuery.data],
  );

  const viewRow = allRows.find((e) => e.id === viewId) ?? null;

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <PageHeader
          icon={Wrench}
          title="Engineers"
          subtitle="Your field team: who is free, who is on a job, and how each one is doing. Open an engineer to see their full profile, check their KYC and approve them for jobs."
          primary={
            canManage ? (
              <Link href="/partner/engineers/new" className="btn-royal inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold">
                <UserPlus className="h-4 w-4" /> Add engineer
              </Link>
            ) : undefined
          }
          actions={[
            { label: 'Engineers to verify', icon: Hourglass, onClick: () => setFilter('PENDING') },
            { label: 'Download CSV', icon: Download, onClick: downloadCsv, disabled: rows.length === 0 },
            { label: 'Refresh', icon: RefreshCw, onClick: () => { void dash.refetch(); void dossierQuery.refetch(); } },
          ]}
        />

        {dash.isError && <Banner kind="err">{dash.error.message}</Banner>}
        {inviteNote && (
          <Banner kind={inviteNote.ok ? 'ok' : 'err'} onClose={() => setInviteNote(null)}>
            {inviteNote.text}
          </Banner>
        )}

        <StatTiles
          items={tiles}
          loading={!d && !dash.isError}
          active={filter}
          onSelect={(key) => setFilter((cur) => (cur === key ? 'ALL' : (key as EngFilter)))}
        />

        {uploadFor && (
          <DocUploadPanel engineer={uploadFor} onClose={() => setUploadFor(null)} onUploaded={() => void dossierQuery.refetch()} />
        )}

        <DataTable
          rows={rows}
          columns={columns}
          getRowId={(e) => e.id}
          loading={!d && !dash.isError}
          onRowClick={(e) => setViewId(e.id)}
          searchValue={q}
          onSearchChange={setQ}
          searchPlaceholder="Search name, AXE ID or phone"
          searchFilter={(e, needle) => `${e.fullName} ${e.anexEngineerId} ${e.phone}`.toLowerCase().includes(needle)}
          filters={
            <>
              <FilterSelect
                label="Status"
                value={filter === 'ALL' ? '' : filter}
                onChange={(v) => setFilter((v || 'ALL') as EngFilter)}
                options={(Object.keys(FILTER_LABELS) as EngFilter[])
                  .filter((f) => f !== 'ALL')
                  .map((f) => ({ value: f, label: FILTER_LABELS[f], count: d ? counts[f] : undefined }))}
              />
              <FilterSelect
                label="Skill"
                value={skill}
                onChange={setSkill}
                options={productLines.lines.map((l) => ({ value: l.code, label: l.name, count: allRows.filter((e) => e.skills.includes(l.code as never)).length }))}
              />
            </>
          }
          activeFilterCount={(filter !== 'ALL' ? 1 : 0) + (skill ? 1 : 0) + (q ? 1 : 0)}
          onClearFilters={() => {
            setFilter('ALL');
            setSkill('');
            setQ('');
          }}
          pageSizeOptions={[10, 25, 50]}
          defaultPageSize={10}
          minWidthClass="min-w-[960px]"
          emptyTitle={allRows.length === 0 ? 'No engineers yet' : 'No engineers match'}
          emptyDescription={
            allRows.length === 0
              ? canManage
                ? 'Use "Add engineer" to add your first field engineer.'
                : 'Your owner account can add field engineers.'
              : 'Try another filter or search.'
          }
        />

        <PartnerEngineerDrawer
          engineerId={viewId}
          row={viewRow}
          canManage={canManage}
          resending={resendInvite.isPending}
          onResend={(e) => void resend(e)}
          onUpload={(r) => {
            setViewId(null);
            setUploadFor(r);
          }}
          onClose={() => setViewId(null)}
        />
      </div>
    </AdminShell>
  );
}

function PartnerEngineerDrawer({
  engineerId,
  row,
  canManage,
  resending,
  onResend,
  onUpload,
  onClose,
}: {
  engineerId: string | null;
  row: PartnerDashboardEngineerRow | null;
  canManage: boolean;
  resending: boolean;
  onResend: (e: { id: string; fullName: string }) => void;
  onUpload: (r: PartnerDashboardEngineerRow) => void;
  onClose: () => void;
}) {
  const detail = usePartnerEngineerDetailQuery(engineerId);
  const verify = usePartnerVerifyEngineer();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  if (!engineerId) return null;
  const e = detail.data;
  const profileComplete = row?.profileComplete ?? false;

  const decide = async (decision: 'VERIFIED' | 'REJECTED') => {
    if (!e) return;
    setMsg(null);
    try {
      await verify.mutateAsync({ engineerId: e.id, decision, rejectionReason: decision === 'REJECTED' ? reason.trim() : undefined });
      setMsg({
        kind: 'ok',
        text: decision === 'VERIFIED' ? `${e.fullName} is verified and can take jobs now.` : `${e.fullName} was rejected. They can't take jobs.`,
      });
      setRejecting(false);
      setReason('');
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    }
  };

  const close = () => {
    setRejecting(false);
    setReason('');
    setMsg(null);
    onClose();
  };

  const canDecide = canManage && e && (e.verificationStatus === 'PENDING' || e.verificationStatus === 'REJECTED');

  const footer = e ? (
    <div className="space-y-2">
      {rejecting ? (
        <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3">
          <label htmlFor="eng-reject" className="text-xs font-bold text-signalRed-700">
            Why reject {e.fullName}?
          </label>
          <textarea
            id="eng-reject"
            rows={2}
            value={reason}
            onChange={(ev) => setReason(ev.target.value)}
            placeholder="e.g. Aadhaar photo is not readable, please upload again"
            className="input-light mt-2 text-xs"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setRejecting(false)} className="btn-ghost py-1.5 text-xs">
              Cancel
            </button>
            <button
              type="button"
              disabled={reason.trim().length < 3 || verify.isPending}
              onClick={() => void decide('REJECTED')}
              className="rounded-xl bg-signalRed-600 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
            >
              Reject engineer
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Link href={`/partner/requests?engineerId=${e.id}&status=ALL`} className="btn-ghost mr-auto py-2 text-xs">
            <ClipboardList className="h-3.5 w-3.5" /> Their requests
          </Link>
          {canManage && row && (
            <button type="button" onClick={() => onUpload(row)} className="btn-ghost py-2 text-xs">
              <FileUp className="h-3.5 w-3.5" /> Upload document
            </button>
          )}
          {canManage && row?.loginPending && row.isActive && (
            <button type="button" disabled={resending} onClick={() => onResend(e)} className="btn-ghost py-2 text-xs disabled:opacity-50">
              <Mail className="h-3.5 w-3.5" /> Resend invite
            </button>
          )}
          {canDecide && (
            <>
              {e.verificationStatus === 'PENDING' && (
                <button
                  type="button"
                  onClick={() => setRejecting(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-signalRed-500/40 px-3.5 py-2 text-xs font-bold text-signalRed-700 hover:bg-signalRed-50"
                >
                  <XCircle className="h-3.5 w-3.5" /> Reject
                </button>
              )}
              <button
                type="button"
                disabled={verify.isPending || !profileComplete}
                title={profileComplete ? undefined : 'Finish the KYC profile first'}
                onClick={() => void decide('VERIFIED')}
                className="btn-royal rounded-xl py-2 text-xs disabled:opacity-50"
              >
                {verify.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Verify engineer
              </button>
            </>
          )}
        </div>
      )}
      {canDecide && !profileComplete && !rejecting && (
        <p className="text-right text-[11px] text-coral-700">
          Verify unlocks once date of birth, address, emergency contact, Aadhaar and bank details are on file.
        </p>
      )}
      {e.verificationStatus === 'SUSPENDED' && (
        <p className="text-[11px] text-ink-500">AnexSECURE suspended this engineer. Contact AnexSECURE support to review it.</p>
      )}
    </div>
  ) : undefined;

  return (
    <DetailDrawer
      open
      onClose={close}
      title={e?.fullName ?? row?.fullName ?? 'Engineer'}
      subtitle={e ? `${e.anexEngineerId}${e.employeeCode ? ` · ${e.employeeCode}` : ''}` : row?.anexEngineerId}
      header={e ? <EngStatus status={e.verificationStatus} /> : undefined}
      footer={footer}
      width="max-w-2xl"
    >
      {msg && (
        <Banner kind={msg.kind} onClose={() => setMsg(null)}>
          {msg.text}
        </Banner>
      )}
      {detail.isPending && (
        <div className="space-y-3">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="skeleton h-24 rounded-2xl" />
          ))}
        </div>
      )}
      {detail.isError && <Banner kind="err">{detail.error.message}</Banner>}
      {e && <EngineerBody e={e} scope="partner" />}
    </DetailDrawer>
  );
}

/** Upload one more verification document for an existing engineer. */
function DocUploadPanel({
  engineer,
  onClose,
  onUploaded,
}: {
  engineer: PartnerDashboardEngineerRow;
  onClose: () => void;
  onUploaded: () => void;
}) {
  const [docType, setDocType] = useState<string>('AADHAAR_MASKED');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  function pick(f: File | null) {
    setDone(null);
    setFile(f);
    if (!f) return setFileError(null);
    if (!UPLOAD_TYPES.includes(f.type)) return setFileError('Use a PDF, JPG, PNG or WebP file');
    if (f.size > 10 * 1024 * 1024) return setFileError('File must be under 10 MB');
    setFileError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return setFileError('Choose a file to upload');
    if (fileError) return;
    setBusy(true);
    try {
      await partnerUploadEngineerDocument(engineer.id, file, { docType });
      setDone(`${DOC_LABELS[docType] ?? docType} uploaded.`);
      setFile(null);
      onUploaded();
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="glass-panel p-5" aria-label={`Upload a document for ${engineer.fullName}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
            <FileUp className="h-4 w-4 text-navy-900" /> Upload a document for {engineer.fullName}
          </h2>
          <p className="mt-0.5 font-mono text-[10px] text-ink-500">{engineer.anexEngineerId}</p>
        </div>
        <button type="button" onClick={onClose} className="rounded-lg p-1 text-ink-500 hover:bg-canvas-muted" aria-label="Close">
          <X className="h-4 w-4" />
        </button>
      </div>
      <form onSubmit={submit} className="mt-3 grid grid-cols-1 items-start gap-3 text-xs sm:grid-cols-[220px_1fr_auto]">
        <div>
          <label htmlFor="doc-type" className="mb-1 block font-semibold text-ink-900">Document</label>
          <select id="doc-type" value={docType} onChange={(e) => setDocType(e.target.value)} className="input-light text-xs">
            {engineerDocumentTypes.map((t) => (
              <option key={t} value={t}>
                {DOC_LABELS[t] ?? t.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="doc-file" className="mb-1 block font-semibold text-ink-900">File</label>
          <input
            id="doc-file"
            type="file"
            accept={UPLOAD_TYPES.join(',')}
            onChange={(e) => pick(e.target.files?.[0] ?? null)}
            aria-invalid={fileError ? true : undefined}
            aria-describedby={fileError ? 'doc-file-err' : undefined}
            className={`input-light py-1.5 text-xs ${fileError ? 'border-signalRed-500' : ''}`}
          />
          {fileError ? (
            <p id="doc-file-err" role="alert" className="mt-1 text-[11px] font-medium text-signalRed-600">{fileError}</p>
          ) : done ? (
            <p className="mt-1 text-[11px] font-medium text-signalGreen-700">{done}</p>
          ) : (
            <p className="mt-1 text-[11px] text-ink-500">PDF or image, up to 10 MB.</p>
          )}
        </div>
        <button type="submit" disabled={busy} className="btn-teal py-2 text-xs disabled:opacity-50 sm:mt-[22px]">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileUp className="h-3.5 w-3.5" />} {busy ? 'Uploading…' : 'Upload'}
        </button>
      </form>
    </section>
  );
}
