'use client';

import React, { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import Link from 'next/link';
import {
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  MessageSquareWarning,
  PauseCircle,
  Plus,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  adminCreatePartnerSchema,
  AdminPartnerRow,
  PARTNER_ENTITY_TYPES,
  PARTNER_TIER_DEFAULTS,
  PRODUCT_LINE_LABELS,
  PRODUCT_LINE_SHORT_LABELS,
  SUPPORT_SERVICE_CATEGORIES,
} from '@anexticket/shared';
import { ApiClientError } from '@anexticket/api-client';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, DataTableColumn } from '@/components/data-table';
import { PasswordField } from '@/components/password-field';
import { PhoneInput } from '@/components/phone-input';
import { PincodeLookupFeedback } from '@/components/pincode-lookup';
import {
  useAdminPartnersQuery,
  useApprovePartnerMutation,
  useCreatePartnerMutation,
  usePartnerTiersQuery,
  useRejectPartnerMutation,
} from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';

type StatusTab =
  | 'ALL'
  | 'PENDING_REVIEW'
  | 'INFO_REQUESTED'
  | 'APPROVED'
  | 'SUSPENDED'
  | 'REJECTED';

const STATUS_BADGE: Record<string, string> = {
  APPROVED: 'bg-signalGreen-50 text-signalGreen-700 border-signalGreen-600/25',
  PENDING_REVIEW: 'bg-coral-50 text-coral-600 border-coral-500/30',
  REJECTED: 'bg-signalRed-50 text-signalRed-700 border-signalRed-500/25',
  SUSPENDED: 'bg-signalRed-50 text-signalRed-700 border-signalRed-500/25',
  DRAFT: 'bg-canvas-well text-ink-600 border-line',
  INFO_REQUESTED: 'bg-navy-50 text-navy-900 border-navy-900/20',
};

export default function AdminPartnersPage() {
  const { user, hasPermission } = useAuth();
  const canApprove = hasPermission('partner:approve');

  const [statusTab, setStatusTab] = useState<StatusTab>('ALL');
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [approveTarget, setApproveTarget] = useState<AdminPartnerRow | null>(null);
  const [approveTier, setApproveTier] = useState<'A' | 'B' | 'C'>('B');
  const [approveCapacity, setApproveCapacity] = useState<number>(
    PARTNER_TIER_DEFAULTS.B.maxOpenTickets,
  );
  const [rejectTarget, setRejectTarget] = useState<AdminPartnerRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const partnersQuery = useAdminPartnersQuery(statusTab, Boolean(user));
  const tiersQuery = usePartnerTiersQuery(Boolean(user));
  const createMutation = useCreatePartnerMutation();
  const approveMutation = useApprovePartnerMutation();
  const rejectMutation = useRejectPartnerMutation();

  function getTierDefaults(tier: 'A' | 'B' | 'C') {
    const fromApi = tiersQuery.data?.find((t) => t.code === tier);
    if (fromApi) {
      return {
        maxOpenTickets: fromApi.defaultMaxOpenTickets,
        maxRadiusKm: fromApi.defaultMaxRadiusKm,
      };
    }
    return PARTNER_TIER_DEFAULTS[tier];
  }

  const createForm = useForm<
    z.input<typeof adminCreatePartnerSchema>,
    unknown,
    z.output<typeof adminCreatePartnerSchema>
  >({
    resolver: zodResolver(adminCreatePartnerSchema),
    defaultValues: {
      companyName: '',
      tradeName: '',
      entityType: 'PVT_LTD',
      contactName: '',
      email: '',
      phone: '',
      password: '',
      gstin: '',
      pan: '',
      addressLine: '',
      city: '',
      state: '',
      pincode: '',
      serviceCategories: ['CCTV'],
      maxRadiusKm: 25,
      teamSize: 2,
      tier: 'B',
      maxOpenTickets: PARTNER_TIER_DEFAULTS.B.maxOpenTickets,
    },
  });

  const selectedCategories = createForm.watch('serviceCategories') ?? [];
  const createPassword = createForm.watch('password') ?? '';
  const createPincode = createForm.watch('pincode') ?? '';

  const partnerColumns = useMemo<DataTableColumn<AdminPartnerRow>[]>(
    () => [
      {
        key: 'org',
        header: 'Organization',
        sortValue: (p) => p.legalName,
        render: (p) => (
          <div>
            <div className="font-bold text-ink-950">{p.legalName}</div>
            <div className="text-[11px] text-ink-500">
              {p.entityType.replace(/_/g, ' ')}
              {p.gstin ? ` · GST: ${p.gstin}` : ''}
            </div>
            {p.pan && <div className="font-mono text-[10px] text-ink-500">PAN: {p.pan}</div>}
          </div>
        ),
      },
      {
        key: 'contact',
        header: 'Primary Contact',
        sortValue: (p) => p.owner?.fullName ?? p.contactEmail ?? '',
        render: (p) => (
          <div>
            <div className="font-semibold text-ink-900">{p.owner?.fullName ?? '—'}</div>
            <div className="text-[11px] text-ink-500">
              {p.owner?.email ?? p.contactEmail ?? '—'}
            </div>
            <div className="font-mono text-[11px] text-ink-500">
              {p.owner?.phone ?? p.contactPhone ?? '—'}
            </div>
          </div>
        ),
      },
      {
        key: 'location',
        header: 'Location / Radius',
        sortValue: (p) => p.city ?? p.pincode ?? '',
        render: (p) => (
          <div>
            <div className="text-ink-900">
              {[p.city, p.state].filter(Boolean).join(', ') || '—'}
            </div>
            <div className="font-mono text-[11px] text-ink-500">
              {p.pincode ?? '—'} · {p.maxRadiusKm} km
            </div>
          </div>
        ),
      },
      {
        key: 'caps',
        header: 'Categories & Team',
        sortValue: (p) => p.tier,
        render: (p) => (
          <div>
            <div className="flex flex-wrap gap-1">
              {(p.serviceCategories.length > 0 ? p.serviceCategories : ['MULTI']).map((cat) => (
                <span
                  key={cat}
                  className="rounded bg-navy-50 px-1.5 py-0.5 text-[10px] font-bold text-navy-900"
                >
                  {cat}
                </span>
              ))}
            </div>
            <div className="mt-1 text-[11px] text-ink-500">
              Team: {p.teamSize} · Tier {p.tier} ({p.openTicketCount}/{p.maxOpenTickets})
            </div>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        sortValue: (p) => (p.status === 'SUSPENDED' ? 'SUSPENDED' : p.approvalStatus),
        render: (p) => (
          <div>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[p.approvalStatus] ?? STATUS_BADGE.DRAFT}`}
            >
              {p.approvalStatus === 'APPROVED' && p.status !== 'SUSPENDED' && (
                <CheckCircle2 className="h-3 w-3" />
              )}
              {p.approvalStatus === 'PENDING_REVIEW' && <Clock className="h-3 w-3" />}
              {p.approvalStatus === 'INFO_REQUESTED' && (
                <MessageSquareWarning className="h-3 w-3" />
              )}
              {p.approvalStatus === 'REJECTED' && <XCircle className="h-3 w-3" />}
              {p.status === 'SUSPENDED' && <PauseCircle className="h-3 w-3" />}
              {p.status === 'SUSPENDED' ? 'SUSPENDED' : p.approvalStatus.replace(/_/g, ' ')}
            </span>
            {p.approvalStatus === 'APPROVED' && !p.documentsValid && (
              <div className="mt-1 text-[10px] font-semibold text-signalRed-700">
                Docs expired / renewal needed
              </div>
            )}
            {p.rejectionReason && (
              <div className="mt-1 max-w-[180px] text-[10px] text-signalRed-700">
                {p.rejectionReason}
              </div>
            )}
          </div>
        ),
      },
      {
        key: 'action',
        header: 'Action',
        align: 'right',
        render: (p) => (
          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
            <Link
              href={`/partners/${p.id}`}
              className="btn-ghost px-2.5 py-1.5 text-[11px] font-semibold text-navy-900"
            >
              <Eye className="h-3.5 w-3.5" /> View
            </Link>
            {canApprove && p.approvalStatus !== 'APPROVED' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const initialTier =
                      p.tier === 'A' || p.tier === 'B' || p.tier === 'C' ? p.tier : 'B';
                    setApproveTarget(p);
                    setApproveTier(initialTier);
                    setApproveCapacity(getTierDefaults(initialTier).maxOpenTickets);
                  }}
                  className="rounded-lg bg-signalGreen-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-signalGreen-700"
                >
                  Approve
                </button>
                {p.approvalStatus !== 'REJECTED' && (
                  <button
                    type="button"
                    onClick={() => {
                      setRejectTarget(p);
                      setRejectReason('');
                    }}
                    className="btn-ghost px-2.5 py-1.5 text-[11px] text-signalRed-700"
                  >
                    Reject
                  </button>
                )}
              </>
            )}
            {p.approvalStatus === 'APPROVED' && p.status !== 'SUSPENDED' && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-signalGreen-700">
                <ShieldCheck className="h-3.5 w-3.5" /> Active
              </span>
            )}
          </div>
        ),
      },
    ],
    [canApprove, tiersQuery.data],
  );

  function toggleCategory(cat: (typeof SUPPORT_SERVICE_CATEGORIES)[number]) {
    const next = selectedCategories.includes(cat)
      ? selectedCategories.filter((c) => c !== cat)
      : [...selectedCategories, cat];
    createForm.setValue('serviceCategories', next, { shouldValidate: true });
  }

  async function onCreatePartner(values: z.output<typeof adminCreatePartnerSchema>) {
    setBanner(null);
    setCreateError(null);
    try {
      const created = await createMutation.mutateAsync(values);
      setBanner({
        kind: 'ok',
        text: `Partner "${created.legalName}" created & AUTO-APPROVED! Owner can sign in immediately.`,
      });
      createForm.reset();
      setShowCreateModal(false);
    } catch (err) {
      if (err instanceof ApiClientError && err.details.length > 0) {
        for (const d of err.details) {
          if (d.field) {
            createForm.setError(d.field as keyof z.input<typeof adminCreatePartnerSchema>, {
              message: d.message,
            });
          }
        }
      }
      setCreateError(err instanceof Error ? err.message : 'Unable to create partner');
    }
  }

  async function onConfirmApprove() {
    if (!approveTarget) return;
    setBanner(null);
    try {
      await approveMutation.mutateAsync({
        partnerId: approveTarget.id,
        tier: approveTier,
        maxOpenTickets: approveCapacity,
      });
      setBanner({
        kind: 'ok',
        text: `Approved "${approveTarget.legalName}" (Tier ${approveTier}). Partner login is active and approval email sent.`,
      });
      setApproveTarget(null);
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to approve partner',
      });
    }
  }

  async function onConfirmReject() {
    if (!rejectTarget || rejectReason.trim().length < 5) return;
    setBanner(null);
    try {
      await rejectMutation.mutateAsync({
        partnerId: rejectTarget.id,
        reason: rejectReason.trim(),
      });
      setBanner({
        kind: 'ok',
        text: `Rejected "${rejectTarget.legalName}".`,
      });
      setRejectTarget(null);
      setRejectReason('');
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to reject partner',
      });
    }
  }

  const pendingCount = partnersQuery.data?.pendingCount ?? 0;
  const infoRequestedCount = partnersQuery.data?.infoRequestedCount ?? 0;

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-2.5 text-2xl font-bold text-ink-950">
              <Building2 className="h-6 w-6 text-navy-900" />
              Partner Onboarding &amp; Approvals
            </h1>
            <p className="mt-1 text-sm text-ink-500">
              Self-registered partners require Admin approval before sign-in. Partners created here
              are auto-approved immediately.
            </p>
          </div>
          {canApprove && (
            <button
              type="button"
              onClick={() => {
                setBanner(null);
                setCreateError(null);
                setShowCreateModal(true);
              }}
              className="btn-royal shrink-0"
            >
              <Plus className="h-4 w-4" /> Create Partner (Auto-Approved)
            </button>
          )}
        </div>

        {/* Status Filter Pills */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'ALL', label: 'All Partners' },
              { id: 'PENDING_REVIEW', label: 'Pending Review', badge: pendingCount },
              { id: 'INFO_REQUESTED', label: 'Info Requested', badge: infoRequestedCount },
              { id: 'APPROVED', label: 'Approved' },
              { id: 'SUSPENDED', label: 'Suspended' },
              { id: 'REJECTED', label: 'Rejected' },
            ] as const
          ).map((t) => {
            const active = statusTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setStatusTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'border-navy-900 bg-navy-900 text-white shadow-royal'
                    : 'border-line bg-canvas-card text-ink-700 hover:border-navy-900/30 hover:text-navy-900'
                }`}
              >
                {t.label}
                {'badge' in t && t.badge > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-coral-500 text-white' : 'bg-coral-50 text-coral-600'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {banner && (
          <div
            className={`rounded-xl border p-3 text-xs font-medium ${
              banner.kind === 'ok'
                ? 'border-signalGreen-600/30 bg-signalGreen-50 text-signalGreen-700'
                : 'border-signalRed-500/30 bg-signalRed-50 text-signalRed-700'
            }`}
          >
            {banner.text}
          </div>
        )}

        {partnersQuery.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Unable to load partners: {partnersQuery.error.message}
          </div>
        )}

        <DataTable
          rows={partnersQuery.data?.items ?? []}
          columns={partnerColumns}
          getRowId={(p) => p.id}
          loading={!user || partnersQuery.isPending}
          skeletonRows={6}
          minWidthClass="min-w-[940px]"
          defaultPageSize={10}
          pageSizeOptions={[5, 10, 20, 50]}
          searchPlaceholder="Search company, GST, city, pincode…"
          searchFilter={(p, q) =>
            p.legalName.toLowerCase().includes(q) ||
            (p.gstin ?? '').toLowerCase().includes(q) ||
            (p.city ?? '').toLowerCase().includes(q) ||
            (p.pincode ?? '').toLowerCase().includes(q) ||
            (p.owner?.fullName ?? '').toLowerCase().includes(q) ||
            (p.owner?.email ?? p.contactEmail ?? '').toLowerCase().includes(q)
          }
          emptyTitle="No partners found in this status queue"
          emptyDescription="Switch tabs or adjust your search query."
        />
      </div>

      {/* Approve Partner Modal */}
      {approveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-line bg-canvas-card p-6 shadow-panel">
            <h2 className="text-lg font-bold text-ink-950">Approve Partner Account</h2>
            <p className="mt-1 text-xs text-ink-600">
              Approving <strong>{approveTarget.legalName}</strong> activates login immediately for{' '}
              {approveTarget.owner?.email ?? approveTarget.contactEmail}.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-ink-900">Assign Tier</label>
                <select
                  value={approveTier}
                  onChange={(e) => {
                    const nextTier = e.target.value as 'A' | 'B' | 'C';
                    setApproveTier(nextTier);
                    setApproveCapacity(getTierDefaults(nextTier).maxOpenTickets);
                  }}
                  className="input-light"
                >
                  <option value="A">Tier A (Priority · {getTierDefaults('A').maxOpenTickets})</option>
                  <option value="B">Tier B (Standard · {getTierDefaults('B').maxOpenTickets})</option>
                  <option value="C">Tier C (Starter · {getTierDefaults('C').maxOpenTickets})</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-ink-900">
                  Max Open Tickets
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={approveCapacity}
                  onChange={(e) => setApproveCapacity(Math.max(1, Number(e.target.value) || 10))}
                  className="input-light font-mono"
                />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="btn-ghost text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={approveMutation.isPending}
                onClick={() => void onConfirmApprove()}
                className="rounded-xl bg-signalGreen-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-signalGreen-700 disabled:opacity-50"
              >
                {approveMutation.isPending ? 'Approving…' : 'Confirm Approve'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Partner Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-line bg-canvas-card p-6 shadow-panel">
            <h2 className="text-lg font-bold text-ink-950">Reject Partner Application</h2>
            <p className="mt-1 text-xs text-ink-600">
              Provide a clear reason for rejecting <strong>{rejectTarget.legalName}</strong>.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Invalid GSTIN or incomplete office address…"
              className="input-light mt-3 text-xs"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="btn-ghost text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={rejectMutation.isPending || rejectReason.trim().length < 5}
                onClick={() => void onConfirmReject()}
                className="rounded-xl bg-signalRed-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-signalRed-700 disabled:opacity-50"
              >
                {rejectMutation.isPending ? 'Rejecting…' : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Create Partner Modal (AUTO-APPROVED) */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/55 p-4 backdrop-blur-sm">
          <div
            data-lenis-prevent
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-line bg-canvas-card p-6 shadow-panel"
          >
            <div className="flex items-start justify-between border-b border-line-soft pb-4">
              <div>
                <h2 className="text-lg font-bold text-ink-950">Create Service Partner</h2>
                <p className="mt-0.5 text-xs text-signalGreen-700">
                  Admin-created partners are <strong>automatically APPROVED</strong> and can sign in
                  immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1.5 text-ink-500 hover:bg-canvas-well hover:text-ink-950"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={createForm.handleSubmit(onCreatePartner)}
              className="mt-5 space-y-4 text-xs"
            >
              {createError && (
                <div
                  role="alert"
                  className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700"
                >
                  {createError}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-ink-900">Company Legal Name *</label>
                  <input className="input-light" {...createForm.register('companyName')} />
                  {createForm.formState.errors.companyName && (
                    <p className="mt-1 text-[11px] text-signalRed-600">
                      {createForm.formState.errors.companyName.message}
                    </p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-ink-900">Trade Name</label>
                  <input className="input-light" {...createForm.register('tradeName')} />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-ink-900">Entity Type *</label>
                  <select className="input-light" {...createForm.register('entityType')}>
                    {PARTNER_ENTITY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-ink-900">Primary Contact *</label>
                  <input className="input-light" {...createForm.register('contactName')} />
                  {createForm.formState.errors.contactName && (
                    <p className="mt-1 text-[11px] text-signalRed-600">
                      {createForm.formState.errors.contactName.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-ink-900">Business Email *</label>
                  <input type="email" className="input-light" {...createForm.register('email')} />
                  {createForm.formState.errors.email && (
                    <p className="mt-1 text-[11px] text-signalRed-600">
                      {createForm.formState.errors.email.message}
                    </p>
                  )}
                </div>
                <Controller
                  control={createForm.control}
                  name="phone"
                  render={({ field }) => (
                    <PhoneInput
                      id="ap-phone"
                      label="Mobile Number *"
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      error={createForm.formState.errors.phone?.message}
                    />
                  )}
                />
              </div>

              <PasswordField
                id="ap-password"
                label="Initial Owner Password *"
                placeholder="Strong password (8+ chars)"
                showStrength
                strengthValue={createPassword}
                error={createForm.formState.errors.password?.message}
                {...createForm.register('password')}
              />

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-ink-900">GSTIN (optional)</label>
                  <input
                    maxLength={15}
                    className="input-light font-mono uppercase"
                    placeholder="29AAACA1234A1Z5"
                    {...createForm.register('gstin')}
                  />
                  {createForm.formState.errors.gstin && (
                    <p className="mt-1 text-[11px] text-signalRed-600">
                      {createForm.formState.errors.gstin.message}
                    </p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-ink-900">PAN (optional)</label>
                  <input
                    maxLength={10}
                    className="input-light font-mono uppercase"
                    placeholder="AAACA1234A"
                    {...createForm.register('pan')}
                  />
                  {createForm.formState.errors.pan && (
                    <p className="mt-1 text-[11px] text-signalRed-600">
                      {createForm.formState.errors.pan.message}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-ink-900">
                  Registered Office Address *
                </label>
                <input className="input-light" {...createForm.register('addressLine')} />
                {createForm.formState.errors.addressLine && (
                  <p className="mt-1 text-[11px] text-signalRed-600">
                    {createForm.formState.errors.addressLine.message}
                  </p>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">Pincode *</label>
                    <input
                      maxLength={6}
                      inputMode="numeric"
                      placeholder="560001"
                      className="input-light font-mono"
                      {...createForm.register('pincode', {
                        onChange: (e) => {
                          e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
                        },
                      })}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">City *</label>
                    <input className="input-light" {...createForm.register('city')} />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">State *</label>
                    <input className="input-light" {...createForm.register('state')} />
                  </div>
                </div>
                <PincodeLookupFeedback
                  pincode={createPincode}
                  compact
                  onResolved={(rec) => {
                    createForm.setValue('city', rec.district, { shouldValidate: true });
                    createForm.setValue('state', rec.state, { shouldValidate: true });
                  }}
                  onOfficeSelected={(rec) => {
                    if (!createForm.getValues('addressLine')?.trim()) {
                      createForm.setValue('addressLine', rec.officeName, { shouldValidate: true });
                    }
                  }}
                />
              </div>

              <div>
                <span className="mb-1.5 block font-semibold text-ink-900">
                  Supported Product Categories *
                </span>
                <div className="flex flex-wrap gap-2">
                  {SUPPORT_SERVICE_CATEGORIES.map((cat) => {
                    const active = selectedCategories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => toggleCategory(cat)}
                        title={PRODUCT_LINE_LABELS[cat]}
                        aria-pressed={active}
                        className={`rounded-lg border px-3 py-1.5 font-bold transition ${
                          active
                            ? 'border-navy-900 bg-navy-900 text-white'
                            : 'border-line bg-canvas-well text-ink-700 hover:border-navy-900/40'
                        }`}
                      >
                        {PRODUCT_LINE_SHORT_LABELS[cat]}
                      </button>
                    );
                  })}
                </div>
                {createForm.formState.errors.serviceCategories && (
                  <p className="mt-1 text-[11px] text-signalRed-600">
                    {createForm.formState.errors.serviceCategories.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block font-semibold text-ink-900">Tier</label>
                  <select
                    className="input-light"
                    {...createForm.register('tier', {
                      onChange: (e) => {
                        const nextTier = e.target.value as 'A' | 'B' | 'C';
                        const defs = getTierDefaults(nextTier);
                        createForm.setValue('maxOpenTickets', defs.maxOpenTickets, {
                          shouldValidate: true,
                        });
                        createForm.setValue('maxRadiusKm', defs.maxRadiusKm, {
                          shouldValidate: true,
                        });
                      },
                    })}
                  >
                    <option value="A">Tier A</option>
                    <option value="B">Tier B</option>
                    <option value="C">Tier C</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-ink-900">Max Tickets</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    className="input-light font-mono"
                    {...createForm.register('maxOpenTickets', { valueAsNumber: true })}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-ink-900">Radius (km)</label>
                  <select
                    className="input-light"
                    {...createForm.register('maxRadiusKm', { valueAsNumber: true })}
                  >
                    <option value={10}>10 km</option>
                    <option value={25}>25 km</option>
                    <option value={50}>50 km</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-ink-900">Team Size</label>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    className="input-light font-mono"
                    {...createForm.register('teamSize', { valueAsNumber: true })}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-line-soft pt-4">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="btn-ghost"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createForm.formState.isSubmitting || createMutation.isPending}
                  className="btn-teal"
                >
                  {createMutation.isPending ? 'Creating…' : 'Create & Auto-Approve'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
