'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { FileUp, Loader2, Mail, UserPlus, Users, Wrench, X } from 'lucide-react';
import { ApiClientError } from '@anexticket/api-client';
import { engineerDocumentTypes, type PartnerDashboardEngineerRow } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, type DataTableColumn } from '@/components/data-table';
import { Notice, PartnerPageHeader, StatTile, Stars, VerificationChip } from '@/components/partner-desk-ui';
import { Skeleton } from '@/components/skeleton';
import { PRODUCT_LABEL } from '@/components/ticket-ui';
import { partnerUploadEngineerDocument, usePartnerSelfDossierQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { usePartnerDashboardQuery, useResendEngineerOnboarding } from '@/lib/partner-self-hooks';

type EngFilter = 'ALL' | 'VERIFIED' | 'PENDING' | 'BUSY' | 'LOGIN' | 'INCOMPLETE' | 'INACTIVE';
const FILTER_LABELS: Record<EngFilter, string> = {
  ALL: 'All',
  VERIFIED: 'Verified',
  PENDING: 'Pending verification',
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

  const dossierQuery = usePartnerSelfDossierQuery(isPartner);
  const dash = usePartnerDashboardQuery(isPartner && hasPermission('dashboard:partner_read'));
  const d = dash.data;
  const docsCount = useMemo(
    () => new Map(dossierQuery.data?.engineers.map((e) => [e.id, e.documentsCount]) ?? []),
    [dossierQuery.data],
  );

  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<EngFilter>('ALL');
  const [uploadFor, setUploadFor] = useState<PartnerDashboardEngineerRow | null>(null);
  const resendInvite = useResendEngineerOnboarding();
  const [inviteNote, setInviteNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function resend(e: PartnerDashboardEngineerRow) {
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
  const rows = useMemo(() => allRows.filter((e) => matchesFilter(e, filter)), [allRows, filter]);

  const columns = useMemo<DataTableColumn<PartnerDashboardEngineerRow>[]>(() => {
    const cols: DataTableColumn<PartnerDashboardEngineerRow>[] = [
      {
        key: 'engineer',
        header: 'Engineer',
        sortValue: (e) => e.fullName.toLowerCase(),
        render: (e) => (
          <div className="min-w-[180px]">
            <div className="flex flex-wrap items-center gap-1.5 font-bold text-ink-950">
              {e.fullName}
              {!e.profileComplete && (
                <span className="rounded-full bg-coral-50 px-2 py-0.5 text-[10px] font-bold text-coral-700">Profile incomplete</span>
              )}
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
          <span className="text-ink-700">{e.skills.length ? e.skills.map((s) => PRODUCT_LABEL[s] ?? s).join(', ') : '—'}</span>
        ),
      },
      {
        key: 'docs',
        header: 'Docs',
        align: 'right',
        sortValue: (e) => docsCount.get(e.id) ?? 0,
        render: (e) => {
          const n = docsCount.get(e.id) ?? 0;
          return <span className={`tabular-nums ${n ? 'text-ink-950' : 'font-bold text-coral-700'}`}>{dossierQuery.data ? n : '—'}</span>;
        },
      },
      {
        key: 'active',
        header: 'Jobs in hand',
        align: 'right',
        sortValue: (e) => e.activeJobs,
        render: (e) => <span className={`tabular-nums ${e.activeJobs ? 'font-bold text-ink-950' : 'text-ink-500'}`}>{e.activeJobs}</span>,
      },
      {
        key: 'month',
        header: 'Done this month',
        align: 'right',
        sortValue: (e) => e.completedThisMonth,
        render: (e) => <span className="tabular-nums text-ink-950">{e.completedThisMonth}</span>,
      },
      {
        key: 'total',
        header: 'Done total',
        align: 'right',
        sortValue: (e) => e.completedTotal,
        render: (e) => <span className="tabular-nums text-ink-700">{e.completedTotal}</span>,
      },
      {
        key: 'rating',
        header: 'Rating',
        align: 'right',
        sortValue: (e) => e.ratingAvg ?? -1,
        render: (e) => <Stars value={e.ratingAvg} count={e.ratingCount || undefined} />,
      },
      {
        key: 'joined',
        header: 'Added',
        align: 'right',
        sortValue: (e) => e.createdAt,
        render: (e) => (
          <span className="whitespace-nowrap text-ink-500">
            {new Date(e.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
          </span>
        ),
      },
    ];
    if (canManage) {
      cols.push({
        key: 'actions',
        header: '',
        align: 'right',
        render: (e) => (
          <div className="flex justify-end gap-1.5">
            {e.loginPending && e.isActive && (
              <button
                type="button"
                onClick={() => void resend(e)}
                disabled={resendInvite.isPending}
                className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[11px] font-semibold text-navy-700 hover:bg-canvas-muted disabled:opacity-50"
                aria-label={`Resend the onboarding email to ${e.fullName}`}
              >
                <Mail className="h-3.5 w-3.5" /> Resend invite
              </button>
            )}
            <button
              type="button"
              onClick={() => setUploadFor(e)}
              className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[11px] font-semibold text-ink-700 hover:bg-canvas-muted"
              aria-label={`Upload a document for ${e.fullName}`}
            >
              <FileUp className="h-3.5 w-3.5" /> Docs
            </button>
          </div>
        ),
      });
    }
    return cols;
  }, [canManage, docsCount, dossierQuery.data, resendInvite.isPending]);

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <PartnerPageHeader
          icon={Wrench}
          title="Engineers"
          subtitle="Your field team: who is free, who is on a job, and how each one is doing."
          actions={
            canManage ? (
              <Link href="/partner/engineers/new" className="btn-royal inline-flex items-center gap-1.5 self-start text-xs sm:self-auto">
                <UserPlus className="h-4 w-4" /> Add engineer
              </Link>
            ) : undefined
          }
        />

        {dash.isError && <Notice kind="err" text={dash.error.message} />}

        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {d ? (
            <>
              <StatTile label="Total engineers" value={d.engineers.total} icon={Users} />
              <StatTile label="Verified & active" value={d.engineers.verified} icon={Wrench} tone="teal" />
              <StatTile label="Free now" value={d.engineers.free} hint={`${d.engineers.busy} on a job`} icon={Wrench} tone="teal" />
              <StatTile
                label="Pending verification"
                value={d.engineers.pending}
                hint={counts.INCOMPLETE ? `${counts.INCOMPLETE} profile incomplete` : undefined}
                icon={Users}
                tone={d.engineers.pending ? 'coral' : 'navy'}
              />
            </>
          ) : (
            Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[100px] rounded-2xl" />)
          )}
        </section>

        {uploadFor && (
          <DocUploadPanel
            engineer={uploadFor}
            onClose={() => setUploadFor(null)}
            onUploaded={() => void dossierQuery.refetch()}
          />
        )}

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter engineers">
          {(Object.keys(FILTER_LABELS) as EngFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`min-h-[34px] rounded-xl px-3 text-xs font-bold transition ${
                filter === f ? 'bg-navy-700 text-white' : 'border border-line bg-canvas-card text-ink-700 hover:bg-canvas-muted'
              }`}
            >
              {FILTER_LABELS[f]}
              {d && <span className={`ml-1.5 tabular-nums ${filter === f ? 'text-white/80' : 'text-ink-500'}`}>{counts[f]}</span>}
            </button>
          ))}
        </div>

        {inviteNote && (
          <Notice kind={inviteNote.ok ? 'ok' : 'err'} text={inviteNote.text} />
        )}

        <DataTable
          rows={rows}
          columns={columns}
          getRowId={(e) => e.id}
          loading={!d && !dash.isError}
          title={<span className="text-sm font-bold text-ink-950">Field team</span>}
          searchValue={q}
          onSearchChange={setQ}
          searchPlaceholder="Search name, ID or phone"
          searchFilter={(e, needle) => `${e.fullName} ${e.anexEngineerId} ${e.phone}`.toLowerCase().includes(needle)}
          pageSizeOptions={[10, 25, 50]}
          defaultPageSize={10}
          minWidthClass="min-w-[900px]"
          emptyTitle={allRows.length === 0 ? 'No engineers yet' : 'No engineers match'}
          emptyDescription={
            allRows.length === 0
              ? canManage
                ? 'Use "Add engineer" to add your first field engineer.'
                : 'Your owner account can add field engineers.'
              : 'Try another filter or search.'
          }
          compact
        />
      </div>
    </AdminShell>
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
