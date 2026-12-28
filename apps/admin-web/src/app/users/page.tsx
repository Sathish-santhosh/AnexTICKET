'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Ban,
  Building2,
  CheckCircle,
  Download,
  History,
  KeyRound,
  Laptop,
  LockOpen,
  LogOut,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  UserCircle2,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  AdminUserDetail,
  AdminUserRow,
  USER_GROUP_LABELS,
  auditEntityLabel,
  describeUserAgent,
  humanizeAction,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, DataTableColumn } from '@/components/data-table';
import {
  Avatar,
  Banner,
  DetailDrawer,
  DetailSection,
  FilterSelect,
  GROUP_TONE,
  GroupChip,
  InfoGrid,
  PageHeader,
  StatTiles,
  ViewButton,
  formatDate,
  formatDateTime,
  timeAgo,
} from '@/components/list-kit';
import {
  useAdminUserDetailQuery,
  useAdminUsersQuery,
  useAdminUsersSummaryQuery,
  useReactivateUserMutation,
  useRevokeUserSessionsMutation,
  useSuspendUserMutation,
  useUnlockUserMutation,
} from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { PRODUCT_LABEL } from '@/components/ticket-ui';

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
  PENDING: 'Pending',
};

function StatusChip({ status, locked }: { status: string; locked?: boolean }) {
  const cls =
    status === 'ACTIVE'
      ? 'bg-signalGreen-50 text-signalGreen-700'
      : status === 'SUSPENDED'
        ? 'bg-signalRed-50 text-signalRed-700'
        : 'bg-coral-50 text-coral-600';
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${cls}`}>{STATUS_LABEL[status] ?? status}</span>
      {locked && (
        <span className="rounded-full bg-signalRed-50 px-2 py-0.5 text-[10px] font-bold text-signalRed-700">Locked</span>
      )}
    </span>
  );
}

export default function UsersPage() {
  const { user: currentUser, hasPermission } = useAuth();
  const canManage = hasPermission('admin_users:manage');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('');
  const [status, setStatus] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const q = useDebouncedValue(search, 300);

  const enabled = Boolean(currentUser && canManage);
  const usersQuery = useAdminUsersQuery({ q, group, status }, page, pageSize, enabled);
  const summaryQuery = useAdminUsersSummaryQuery(enabled);
  const summary = summaryQuery.data;
  const rows = usersQuery.data?.items ?? [];

  const withReset = useCallback(
    (fn: (v: string) => void) => (v: string) => {
      fn(v);
      setPage(1);
    },
    [],
  );
  const activeFilterCount = [group, status].filter(Boolean).length + (search ? 1 : 0);

  function exportCsv() {
    const header = ['Name', 'Role', 'Email', 'Phone', 'Organisation', 'Status', '2-step sign-in', 'Last sign-in', 'Joined'];
    const lines = rows.map((r) =>
      [
        r.fullName,
        USER_GROUP_LABELS[r.group],
        r.email ?? '',
        r.phone ?? '',
        r.organisation ?? '',
        STATUS_LABEL[r.status] ?? r.status,
        r.mfaEnabled ? 'On' : 'Off',
        r.lastLoginAt ? formatDateTime(r.lastLoginAt) : 'Never',
        formatDate(r.createdAt),
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(','),
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `users-page-${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns = useMemo<DataTableColumn<AdminUserRow>[]>(
    () => [
      {
        key: 'user',
        header: 'Person',
        sortValue: (r) => r.fullName,
        render: (row) => (
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar name={row.fullName} tone={GROUP_TONE[row.group]} size="sm" />
            <div className="min-w-0">
              <div className="truncate font-bold text-ink-950">
                {row.fullName}
                {row.id === currentUser?.id && (
                  <span className="ml-1.5 rounded bg-navy-50 px-1.5 py-0.5 text-[9px] font-bold text-navy-900">You</span>
                )}
              </div>
              <div className="truncate text-[11px] text-ink-500">{row.email || row.phone}</div>
            </div>
          </div>
        ),
      },
      {
        key: 'role',
        header: 'Role',
        sortValue: (r) => r.group,
        render: (row) => <GroupChip group={row.group} />,
      },
      {
        key: 'org',
        header: 'Organisation',
        sortValue: (r) => r.organisation ?? '',
        render: (row) => <span className="text-ink-700">{row.organisation ?? '—'}</span>,
      },
      {
        key: 'status',
        header: 'Status',
        sortValue: (r) => r.status,
        render: (row) => <StatusChip status={row.status} locked={Boolean(row.lockedUntil)} />,
      },
      {
        key: 'mfa',
        header: '2-step sign-in',
        sortValue: (r) => (r.mfaEnabled ? 1 : 0),
        render: (row) =>
          row.mfaEnabled ? (
            <span className="inline-flex items-center gap-1 font-semibold text-tealBrand-700">
              <ShieldCheck className="h-3.5 w-3.5" /> On
            </span>
          ) : (
            <span className="text-ink-500">Off</span>
          ),
      },
      {
        key: 'last',
        header: 'Last sign-in',
        sortValue: (r) => r.lastLoginAt ?? '',
        render: (row) => (
          <div>
            <div className="font-semibold text-ink-950">{timeAgo(row.lastLoginAt)}</div>
            <div className="text-[11px] text-ink-500">
              {row.activeSessions > 0 ? `${row.activeSessions} device${row.activeSessions > 1 ? 's' : ''} signed in` : 'Not signed in'}
            </div>
          </div>
        ),
      },
      {
        key: 'view',
        header: '',
        align: 'right',
        render: (row) => <ViewButton onClick={() => setOpenId(row.id)} />,
      },
    ],
    [currentUser?.id],
  );

  const suspendedCount = summary?.byStatus.SUSPENDED ?? 0;

  return (
    <AdminShell>
      <div className="space-y-5">
        <PageHeader
          icon={Users}
          title="Users & access"
          subtitle="Everyone who can sign in, grouped as Admin, Partner, Engineer or Customer. Open a person to see their details, signed-in devices and recent activity, and to suspend or sign them out."
          actions={[
            { label: 'Download this page (CSV)', icon: Download, onClick: exportCsv, disabled: rows.length === 0 },
            {
              label: 'Refresh',
              icon: RefreshCw,
              onClick: () => {
                void usersQuery.refetch();
                void summaryQuery.refetch();
              },
            },
          ]}
        />

        {!canManage && currentUser && (
          <Banner kind="info">Only a Super Admin can view and manage user accounts.</Banner>
        )}

        <StatTiles
          loading={enabled && summaryQuery.isPending}
          active={status === 'SUSPENDED' ? 'SUSPENDED' : group || 'ALL'}
          onSelect={(k) => {
            setPage(1);
            if (k === 'ALL') {
              setGroup('');
              setStatus('');
            } else if (k === 'SUSPENDED') {
              setGroup('');
              setStatus(status === 'SUSPENDED' ? '' : 'SUSPENDED');
            } else {
              setStatus('');
              setGroup(group === k ? '' : k);
            }
          }}
          items={[
            { key: 'ALL', label: 'Everyone', value: summary?.total ?? 0, hint: `${summary?.activeLast7d ?? 0} signed in this week`, icon: Users, tone: 'ink' },
            { key: 'ADMIN', label: 'Admin', value: summary?.byGroup.ADMIN ?? 0, hint: 'Platform team', icon: ShieldCheck, tone: 'navy' },
            { key: 'PARTNER', label: 'Partner', value: summary?.byGroup.PARTNER ?? 0, hint: 'Partner owners & staff', icon: Building2, tone: 'teal' },
            { key: 'ENGINEER', label: 'Engineer', value: summary?.byGroup.ENGINEER ?? 0, hint: 'Field engineers', icon: Wrench, tone: 'orange' },
            { key: 'CUSTOMER', label: 'Customer', value: summary?.byGroup.CUSTOMER ?? 0, hint: 'Customer accounts', icon: ShoppingBag, tone: 'green' },
            { key: 'SUSPENDED', label: 'Suspended', value: suspendedCount, hint: `${summary?.lockedOut ?? 0} locked out now`, icon: Ban, tone: 'red' },
          ]}
        />

        {usersQuery.isError && <Banner kind="err">Couldn&apos;t load users: {usersQuery.error.message}</Banner>}

        <DataTable
          rows={rows}
          columns={columns}
          getRowId={(r) => r.id}
          onRowClick={(r) => setOpenId(r.id)}
          loading={!currentUser || (enabled && usersQuery.isPending)}
          skeletonRows={8}
          minWidthClass="min-w-[900px]"
          searchValue={search}
          onSearchChange={withReset(setSearch)}
          searchPlaceholder="Search name, email, phone, company or AXE ID"
          filters={
            <>
              <FilterSelect
                label="Role"
                value={group}
                onChange={withReset(setGroup)}
                options={(['ADMIN', 'PARTNER', 'ENGINEER', 'CUSTOMER'] as const).map((g) => ({
                  value: g,
                  label: USER_GROUP_LABELS[g],
                  count: summary?.byGroup[g],
                }))}
              />
              <FilterSelect
                label="Status"
                value={status}
                onChange={withReset(setStatus)}
                options={Object.entries(STATUS_LABEL).map(([value, label]) => ({
                  value,
                  label,
                  count: summary?.byStatus[value] ?? 0,
                }))}
              />
            </>
          }
          activeFilterCount={activeFilterCount}
          onClearFilters={() => {
            setSearch('');
            setGroup('');
            setStatus('');
            setPage(1);
          }}
          pageSizeOptions={[10, 20, 50, 100]}
          serverPagination={{
            page,
            pageSize,
            total: usersQuery.data?.total ?? 0,
            onPageChange: setPage,
            onPageSizeChange: (nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            },
          }}
          emptyTitle={canManage ? 'No people match' : 'No access'}
          emptyDescription={canManage ? 'Try another search, or clear the filters.' : 'Ask a Super Admin.'}
        />
      </div>

      <UserDrawer userId={openId} onClose={() => setOpenId(null)} currentUserId={currentUser?.id} />
    </AdminShell>
  );
}

/* ───────────────────────── Person detail ───────────────────────── */

function UserDrawer({
  userId,
  onClose,
  currentUserId,
}: {
  userId: string | null;
  onClose: () => void;
  currentUserId?: string;
}) {
  const detail = useAdminUserDetailQuery(userId);
  const suspend = useSuspendUserMutation();
  const reactivate = useReactivateUserMutation();
  const revoke = useRevokeUserSessionsMutation();
  const unlock = useUnlockUserMutation();
  const [mode, setMode] = useState<'idle' | 'suspend' | 'revoke'>('idle');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  if (!userId) return null;
  const u = detail.data;
  const isSelf = userId === currentUserId;
  const busy = suspend.isPending || reactivate.isPending || revoke.isPending || unlock.isPending;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: 'ok', text: ok });
      setMode('idle');
      setReason('');
      void detail.refetch();
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Action failed' });
    }
  };

  const close = () => {
    setMode('idle');
    setReason('');
    setMsg(null);
    onClose();
  };

  const footer = u && !isSelf && (
    <div className="space-y-3">
      {mode === 'suspend' && (
        <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3">
          <label htmlFor="suspend-reason" className="text-xs font-bold text-signalRed-700">
            Why are you suspending {u.fullName}?
          </label>
          <p className="mt-0.5 text-[11px] text-signalRed-700">
            They are signed out of every device straight away and can&apos;t sign in until reactivated. The reason
            is saved in the audit chain.
          </p>
          <textarea
            id="suspend-reason"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Left the company / reported misuse (at least 5 characters)"
            className="input-light mt-2 text-xs"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setMode('idle')} className="btn-ghost py-1.5 text-xs">
              Cancel
            </button>
            <button
              type="button"
              disabled={reason.trim().length < 5 || busy}
              onClick={() =>
                void run(
                  () => suspend.mutateAsync({ userId: u.id, reason: reason.trim() }),
                  `${u.fullName} is suspended and signed out everywhere.`,
                )
              }
              className="rounded-xl bg-signalRed-600 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
            >
              Suspend now
            </button>
          </div>
        </div>
      )}
      {mode === 'revoke' && (
        <div className="rounded-xl border border-line bg-canvas-well p-3">
          <div className="text-xs font-bold text-ink-950">Sign {u.fullName} out of every device?</div>
          <p className="mt-0.5 text-[11px] text-ink-500">
            Their account stays active; they just need to sign in again.
          </p>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setMode('idle')} className="btn-ghost py-1.5 text-xs">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => revoke.mutateAsync(u.id), `${u.fullName} has been signed out everywhere.`)}
              className="btn-royal rounded-xl py-1.5 text-xs"
            >
              Sign out everywhere
            </button>
          </div>
        </div>
      )}
      {mode === 'idle' && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {u.lockedUntil && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => unlock.mutateAsync(u.id), `${u.fullName} can sign in again.`)}
              className="btn-ghost py-2 text-xs"
            >
              <LockOpen className="h-3.5 w-3.5" /> Unlock sign-in
            </button>
          )}
          {u.status === 'ACTIVE' && (
            <button type="button" disabled={busy} onClick={() => setMode('revoke')} className="btn-ghost py-2 text-xs">
              <LogOut className="h-3.5 w-3.5" /> Sign out of all devices
            </button>
          )}
          {u.status === 'ACTIVE' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setMode('suspend')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-signalRed-600 px-3.5 py-2 text-xs font-bold text-white transition hover:opacity-90"
            >
              <Ban className="h-3.5 w-3.5" /> Suspend
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => reactivate.mutateAsync(u.id), `${u.fullName} is active again.`)}
              className="btn-royal rounded-xl py-2 text-xs"
            >
              <CheckCircle className="h-3.5 w-3.5" /> Reactivate
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <DetailDrawer
      open
      onClose={close}
      title={u?.fullName ?? 'Loading…'}
      subtitle={u ? [u.email, u.phone].filter(Boolean).join(' · ') : undefined}
      header={
        u && (
          <div className="flex flex-wrap items-center gap-2">
            <GroupChip group={u.group} />
            <StatusChip status={u.status} locked={Boolean(u.lockedUntil)} />
            {u.mfaEnabled && (
              <span className="inline-flex items-center gap-1 rounded-full bg-tealBrand-50 px-2.5 py-0.5 text-[10px] font-bold text-tealBrand-700">
                <ShieldCheck className="h-3 w-3" /> 2-step on
              </span>
            )}
            {isSelf && <span className="text-[11px] font-semibold text-ink-500">This is your account</span>}
          </div>
        )
      }
      footer={footer || undefined}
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
      {u && <UserDetailBody u={u} />}
    </DetailDrawer>
  );
}

function UserDetailBody({ u }: { u: AdminUserDetail }) {
  return (
    <>
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-canvas-card p-4">
        <Avatar name={u.fullName} tone={GROUP_TONE[u.group]} size="lg" />
        <div className="grid flex-1 grid-cols-3 gap-2 text-center">
          <Mini label="Last sign-in" value={timeAgo(u.lastLoginAt)} />
          <Mini label="Devices signed in" value={String(u.activeSessions)} />
          <Mini label="Member since" value={formatDate(u.createdAt)} />
        </div>
      </div>

      <DetailSection title="Profile" icon={UserCircle2}>
        <InfoGrid
          items={[
            { label: 'Full name', value: u.fullName },
            { label: 'Role', value: USER_GROUP_LABELS[u.group] },
            { label: 'Email', value: u.email },
            { label: 'Mobile', value: u.phone },
            { label: 'Language', value: u.preferredLanguage.toUpperCase() },
            { label: 'Last updated', value: formatDateTime(u.updatedAt) },
          ]}
        />
      </DetailSection>

      {u.partner && (
        <DetailSection
          title="Partner organisation"
          icon={Building2}
          aside={
            <Link href={`/partners/${u.partner.id}`} className="text-[11px] font-bold text-navy-900 hover:underline">
              Open partner
            </Link>
          }
        >
          <InfoGrid
            items={[
              { label: 'Partner', value: u.partner.name },
              { label: 'Position', value: u.partner.isOwner ? 'Owner' : u.partner.title ?? 'Staff' },
              { label: 'Tier', value: `Tier ${u.partner.tier}` },
              { label: 'City', value: u.partner.city },
              { label: 'Approval', value: u.partner.approvalStatus.replace(/_/g, ' ').toLowerCase() },
            ]}
          />
        </DetailSection>
      )}

      {u.engineer && (
        <DetailSection
          title="Engineer profile"
          icon={Wrench}
          aside={
            <Link href={`/engineers?view=${u.engineer.id}`} className="text-[11px] font-bold text-navy-900 hover:underline">
              Open engineer
            </Link>
          }
        >
          <InfoGrid
            items={[
              { label: 'AXE ID', value: u.engineer.anexEngineerId, mono: true },
              { label: 'Works for', value: u.engineer.partnerName },
              { label: 'Verification', value: u.engineer.verificationStatus.toLowerCase() },
              {
                label: 'Skills',
                value: u.engineer.skills.length ? u.engineer.skills.map((s) => PRODUCT_LABEL[s] ?? s).join(', ') : null,
              },
            ]}
          />
        </DetailSection>
      )}

      {u.customer && (
        <DetailSection title="Customer account" icon={ShoppingBag}>
          <InfoGrid
            cols={3}
            items={[
              { label: 'Account type', value: u.customer.accountType === 'BUSINESS' ? 'Business' : 'Individual' },
              { label: 'Company', value: u.customer.companyName },
              { label: 'Location', value: `${u.customer.city}, ${u.customer.state}` },
              { label: 'Sites', value: u.customer.sites },
              { label: 'Devices', value: u.customer.devices },
              { label: 'Service requests', value: u.customer.requests },
            ]}
          />
        </DetailSection>
      )}

      <DetailSection title="Sign-in & security" icon={KeyRound}>
        <InfoGrid
          items={[
            { label: '2-step sign-in', value: u.mfaEnabled ? 'On (authenticator app)' : 'Off' },
            { label: 'Last sign-in', value: u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never signed in' },
            { label: 'Wrong password attempts', value: u.failedLoginCount },
            { label: 'Locked until', value: u.lockedUntil ? formatDateTime(u.lockedUntil) : 'Not locked' },
            { label: 'Must change password', value: u.mustChangePassword ? 'Yes, at next sign-in' : 'No' },
            { label: 'Session version', value: `#${u.sessionEpoch}`, mono: true },
          ]}
        />
      </DetailSection>

      <DetailSection title={`Signed-in devices (${u.sessions.length})`} icon={Laptop}>
        {u.sessions.length === 0 ? (
          <p className="text-xs text-ink-500">Not signed in on any device right now.</p>
        ) : (
          <ul className="divide-y divide-line">
            {u.sessions.map((s) => {
              const c = describeUserAgent(s.userAgent);
              return (
                <li key={s.id} className="flex items-center gap-3 py-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-50 text-navy-900">
                    {c.device === 'Mobile' || c.device === 'Tablet' ? <Smartphone className="h-4 w-4" /> : <Laptop className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-ink-950">{c.label}</div>
                    <div className="text-[11px] text-ink-500">
                      {s.ipAddress ?? 'IP not recorded'} · signed in {formatDateTime(s.createdAt)}
                    </div>
                  </div>
                  <span className="whitespace-nowrap text-[11px] font-semibold text-ink-500">{timeAgo(s.lastActiveAt)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </DetailSection>

      <DetailSection title="Recent sign-in attempts" icon={History}>
        {u.loginAttempts.length === 0 ? (
          <p className="text-xs text-ink-500">No sign-in attempts recorded.</p>
        ) : (
          <ul className="divide-y divide-line">
            {u.loginAttempts.map((l) => {
              const c = describeUserAgent(l.userAgent);
              return (
                <li key={l.id} className="flex items-center gap-3 py-2">
                  {l.success ? (
                    <CheckCircle className="h-4 w-4 shrink-0 text-tealBrand-700" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-signalRed-700" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-ink-950">
                      {l.success ? 'Signed in' : `Failed${l.reason ? `: ${l.reason.replace(/_/g, ' ').toLowerCase()}` : ''}`}
                      <span className="ml-1.5 font-normal text-ink-500">via {l.method.replace(/_/g, ' ').toLowerCase()}</span>
                    </div>
                    <div className="truncate text-[11px] text-ink-500">
                      {c.label} · {l.ipAddress ?? '—'}
                    </div>
                  </div>
                  <span className="whitespace-nowrap text-[11px] text-ink-500">{timeAgo(l.createdAt)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </DetailSection>

      <DetailSection title="Recent activity" icon={History}>
        {u.activity.length === 0 ? (
          <p className="text-xs text-ink-500">No activity in the audit chain yet.</p>
        ) : (
          <ol className="relative space-y-3 border-l border-line pl-4">
            {u.activity.map((a) => (
              <li key={a.id} className="relative">
                <span
                  className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-canvas-card ${
                    a.byUser ? 'bg-navy-900' : 'bg-coral-500'
                  }`}
                />
                <div className="text-xs font-semibold text-ink-950">{humanizeAction(a.action)}</div>
                <div className="text-[11px] text-ink-500">
                  {a.byUser ? `${auditEntityLabel(a.entity)}` : `Done to this account by ${a.actorName ?? 'System'}`} ·{' '}
                  {formatDateTime(a.createdAt)}
                </div>
              </li>
            ))}
          </ol>
        )}
      </DetailSection>
    </>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-canvas-well px-2 py-2">
      <div className="truncate text-sm font-bold text-ink-950">{value}</div>
      <div className="text-[10px] font-semibold text-ink-500">{label}</div>
    </div>
  );
}
