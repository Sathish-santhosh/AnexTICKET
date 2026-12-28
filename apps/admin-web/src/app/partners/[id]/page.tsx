'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  History,
  Landmark,
  MapPin,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { PARTNER_TIER_DEFAULTS } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { PartnerCertificateCard } from '@/components/partner-certificate-card';
import { Skeleton } from '@/components/skeleton';
import {
  getAdminPartnerDocDownloadUrl,
  useAdminPartnerDossierQuery,
  useAdminPartnerFinancialsQuery,
  useApprovePartnerMutation,
  useAssignPartnerTierMutation,
  usePartnerTiersQuery,
  useReactivatePartnerMutation,
  useRejectPartnerMutation,
  useRequestPartnerInfoMutation,
  useReviewFinancialsMutation,
  useReviewPartnerDocumentMutation,
  useRunKybChecksMutation,
  useSuspendPartnerMutation,
} from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useServiceRanges } from '@/lib/product-lines';

const CHECK_BADGE: Record<string, string> = {
  PASSED: 'bg-signalGreen-50 text-signalGreen-700 border-signalGreen-600/25',
  MANUAL_REVIEW: 'bg-coral-50 text-coral-600 border-coral-500/30',
  PENDING: 'bg-canvas-well text-ink-600 border-line',
  FAILED: 'bg-coral-50 text-coral-600 border-coral-500/30',
};

const DOC_SCAN_BADGE: Record<string, string> = {
  CLEAN: 'bg-signalGreen-50 text-signalGreen-700 border-signalGreen-600/25',
  PENDING: 'bg-canvas-well text-ink-600 border-line',
  QUARANTINED: 'bg-signalRed-50 text-signalRed-700 border-signalRed-500/25',
};

const KYB_ORDER: Record<string, number> = {
  GST: 1,
  PAN: 2,
  MCA: 3,
  UDYAM: 4,
  BANK: 5,
};

const DOC_REVIEW_BADGE: Record<string, string> = {
  APPROVED: 'bg-signalGreen-50 text-signalGreen-700 border-signalGreen-600/25',
  PENDING: 'bg-coral-50 text-coral-600 border-coral-500/30',
  REJECTED: 'bg-signalRed-50 text-signalRed-700 border-signalRed-500/25',
};

function humanizeStatus(raw: string | null | undefined): string {
  if (!raw) return '—';
  return raw
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatInrFromPaise(paise: number | null): string {
  if (paise === null || paise === undefined) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(paise / 100);
}

export default function AdminPartnerDossierPage() {
  const serviceRanges = useServiceRanges();
  const params = useParams<{ id: string }>();
  const partnerId = typeof params?.id === 'string' ? params.id : '';
  const { user, hasPermission } = useAuth();

  const canApprove = hasPermission('partner:approve');
  const canSuspend = hasPermission('partner:suspend');
  const canAssignTier = hasPermission('tier:assign');
  const canViewFinancials = hasPermission('financial:view');
  const canReviewFinancials = hasPermission('financial:review');

  const dossierQuery = useAdminPartnerDossierQuery(partnerId, Boolean(user));
  const tiersQuery = usePartnerTiersQuery(Boolean(user));
  const [revealFinancials, setRevealFinancials] = useState(false);
  const financialsQuery = useAdminPartnerFinancialsQuery(
    partnerId,
    Boolean(user && canViewFinancials && revealFinancials),
  );

  const runKyb = useRunKybChecksMutation(partnerId);
  const requestInfo = useRequestPartnerInfoMutation(partnerId);
  const reviewDoc = useReviewPartnerDocumentMutation(partnerId);
  const reviewFinancials = useReviewFinancialsMutation(partnerId);
  const assignTier = useAssignPartnerTierMutation(partnerId);
  const approveMutation = useApprovePartnerMutation();
  const rejectMutation = useRejectPartnerMutation();
  const suspendMutation = useSuspendPartnerMutation();
  const reactivateMutation = useReactivatePartnerMutation();

  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [infoMsg, setInfoMsg] = useState('');
  const [finNotes, setFinNotes] = useState('');
  const [tierDraft, setTierDraft] = useState<string>('B');
  const [capacityDraft, setCapacityDraft] = useState(10);
  const [radiusDraft, setRadiusDraft] = useState(25);
  const [rejectDocId, setRejectDocId] = useState<string | null>(null);
  const [rejectDocReason, setRejectDocReason] = useState('');
  const [reasonModal, setReasonModal] = useState<'REJECT' | 'SUSPEND' | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [showKybHistory, setShowKybHistory] = useState(false);

  const dossier = dossierQuery.data;
  const partner = dossier?.partner;

  // KYB runs accumulate (API returns newest first): show the latest result per check type in a
  // consistent order and group earlier runs behind a clean toggle.
  const allKybChecks = dossier?.kybChecks ?? [];
  const seenKybTypes = new Set<string>();
  const latestKybChecks = allKybChecks
    .filter((chk) => {
      if (seenKybTypes.has(chk.checkType)) return false;
      seenKybTypes.add(chk.checkType);
      return true;
    })
    .sort((a, b) => (KYB_ORDER[a.checkType] ?? 99) - (KYB_ORDER[b.checkType] ?? 99));
  const olderKybResults = allKybChecks.length - latestKybChecks.length;
  const previousRunsCount =
    olderKybResults > 0
      ? Math.max(1, Math.ceil(olderKybResults / Math.max(1, latestKybChecks.length)))
      : 0;
  const latestCheckedAt = latestKybChecks.reduce<string | null>(
    (acc, chk) => (chk.checkedAt && (!acc || chk.checkedAt > acc) ? chk.checkedAt : acc),
    null,
  );
  const expiredApprovedDocs = (dossier?.documents ?? []).filter((d) => {
    if (d.reviewStatus !== 'APPROVED' || !d.expiresAt) return false;
    return d.expiresAt.slice(0, 10) < new Date().toISOString().slice(0, 10);
  });
  const showExpiredComplianceAlert =
    Boolean(partner) &&
    (expiredApprovedDocs.length > 0 ||
      (partner!.approvalStatus === 'APPROVED' && !partner!.documentsValid));

  useEffect(() => {
    if (!banner) return;
    const t = window.setTimeout(() => setBanner(null), 5000);
    return () => window.clearTimeout(t);
  }, [banner]);

  useEffect(() => {
    if (!partner) return;
    if (partner.tier) setTierDraft(partner.tier);
    if (typeof partner.maxOpenTickets === 'number') setCapacityDraft(partner.maxOpenTickets);
    if (typeof partner.maxRadiusKm === 'number') setRadiusDraft(partner.maxRadiusKm);
  }, [partner?.id, partner?.tier, partner?.maxOpenTickets, partner?.maxRadiusKm]);

  function getTierDefaults(tier: string) {
    const fromApi = tiersQuery.data?.find((t) => t.code === tier);
    if (fromApi) {
      return {
        maxOpenTickets: fromApi.defaultMaxOpenTickets,
        maxRadiusKm: fromApi.defaultMaxRadiusKm,
      };
    }
    return PARTNER_TIER_DEFAULTS[tier] ?? PARTNER_TIER_DEFAULTS.C;
  }

  async function handleDownload(docId: string) {
    setBanner(null);
    try {
      const res = await getAdminPartnerDocDownloadUrl(partnerId, docId);
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to generate download URL',
      });
    }
  }

  async function handleAction(fn: () => Promise<unknown>, okText: string) {
    setBanner(null);
    try {
      await fn();
      setBanner({ kind: 'ok', text: okText });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Action failed' });
    }
  }

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/partners" className="btn-ghost px-3 py-2 text-xs">
              <ArrowLeft className="h-4 w-4" /> Queue
            </Link>
            <div>
              <h1 className="flex items-center gap-2 text-xl font-bold text-ink-950 sm:text-2xl">
                <Building2 className="h-5 w-5 text-navy-900" />
                {partner ? partner.legalName : <Skeleton className="h-6 w-48" />}
              </h1>
              <p className="text-xs text-ink-500">
                Partner Profile &amp; Verification
              </p>
            </div>
          </div>

          {partner && (
            <div className="flex flex-wrap items-center gap-2">
              {canSuspend && partner.approvalStatus === 'APPROVED' && partner.status !== 'SUSPENDED' && (
                <button
                  type="button"
                  onClick={() => {
                    setReasonText('');
                    setReasonModal('SUSPEND');
                  }}
                  className="btn-ghost border border-signalRed-500/30 px-3.5 py-2 text-xs font-semibold text-signalRed-700"
                >
                  <PauseCircle className="mr-1 inline h-3.5 w-3.5" /> Suspend
                </button>
              )}
              {canSuspend && partner.status === 'SUSPENDED' && (
                <button
                  type="button"
                  disabled={reactivateMutation.isPending}
                  onClick={() =>
                    void handleAction(
                      () => reactivateMutation.mutateAsync(partnerId),
                      'Partner reactivated.',
                    )
                  }
                  className="rounded-xl bg-signalGreen-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-signalGreen-700 disabled:opacity-50"
                >
                  <PlayCircle className="mr-1 inline h-3.5 w-3.5" /> Reactivate
                </button>
              )}
            </div>
          )}
        </div>

        {/* Floating Toast Notification */}
        {banner && (
          <div
            role="alert"
            aria-live="assertive"
            className={`fixed right-4 top-4 z-50 w-[min(92vw,390px)] animate-fade-up rounded-2xl border p-3.5 text-xs font-medium shadow-panel backdrop-blur-sm ${
              banner.kind === 'ok'
                ? 'border-signalGreen-600/35 bg-signalGreen-50/95 text-signalGreen-800'
                : 'border-signalRed-500/35 bg-signalRed-50/95 text-signalRed-800'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {banner.kind === 'ok' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-signalGreen-600" />
              ) : (
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-signalRed-600" />
              )}
              <p className="min-w-0 flex-1 leading-snug">{banner.text}</p>
              <button
                type="button"
                aria-label="Close notification"
                onClick={() => setBanner(null)}
                className="shrink-0 rounded-md p-0.5 opacity-60 transition hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {dossierQuery.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-4 text-xs text-signalRed-700">
            Unable to load partner details: {dossierQuery.error.message}
          </div>
        )}

        {(!user || dossierQuery.isPending) && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Skeleton className="h-44 rounded-2xl lg:col-span-2" />
            <Skeleton className="h-44 rounded-2xl" />
          </div>
        )}

        {dossier && partner && (
          <>
            {canApprove && partner.approvalStatus !== 'APPROVED' && (
              <div className="flex flex-col gap-3 rounded-2xl border border-coral-500/30 bg-coral-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-ink-950">
                    {partner.approvalStatus === 'REJECTED'
                      ? 'This application was rejected'
                      : partner.approvalStatus === 'INFO_REQUESTED'
                        ? 'Waiting for the partner to send more information'
                        : 'This application needs your decision'}
                  </div>
                  <p className="mt-0.5 text-xs text-ink-700">
                    Check the documents, bank details and coverage below. Approving unlocks their sign-in with the tier
                    and capacity set in &ldquo;Tier &amp; Quota&rdquo; and sends the welcome email. Rejecting needs a reason the partner will see.
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={approveMutation.isPending}
                    onClick={() =>
                      void handleAction(
                        () =>
                          approveMutation.mutateAsync({
                            partnerId,
                            tier: tierDraft,
                            maxOpenTickets: capacityDraft,
                            maxRadiusKm: radiusDraft,
                          }),
                        'Partner approved, login unlocked, and welcome email sent.',
                      )
                    }
                    className="rounded-xl bg-signalGreen-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-signalGreen-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" /> Approve Partner
                  </button>
                  {partner.approvalStatus !== 'REJECTED' && (
                    <button
                      type="button"
                      onClick={() => {
                        setReasonText('');
                        setReasonModal('REJECT');
                      }}
                      className="btn-ghost border border-signalRed-500/30 bg-canvas-card px-3.5 py-2 text-xs font-semibold text-signalRed-700"
                    >
                      <XCircle className="mr-1 inline h-3.5 w-3.5" /> Reject
                    </button>
                  )}
                </div>
              </div>
            )}
            {showExpiredComplianceAlert && (
              <div className="flex items-center gap-2 rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-semibold text-signalRed-700">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {expiredApprovedDocs.length > 0
                  ? `Expired document(s): ${expiredApprovedDocs
                      .map((d) => `${humanizeStatus(d.docType)} (expired ${d.expiresAt?.slice(0, 10)})`)
                      .join(', ')}. Request updated copies from the partner.`
                  : 'One or more mandatory compliance documents require renewal before new jobs can be dispatched.'}
              </div>
            )}

            {/* Top Grid: Profile + Tier/Status */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section className="glass-panel p-5 lg:col-span-8">
                <h2 className="text-sm font-bold text-ink-950">Organization Profile</h2>
                <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                  <div className="surface-well p-3">
                    <div className="text-[10px] font-semibold uppercase text-ink-500">Status</div>
                    <div className="mt-1 font-bold text-navy-900">
                      {partner.status === 'SUSPENDED'
                        ? 'SUSPENDED'
                        : partner.approvalStatus.replace(/_/g, ' ')}
                    </div>
                  </div>
                  <div className="surface-well p-3">
                    <div className="text-[10px] font-semibold uppercase text-ink-500">GSTIN / PAN</div>
                    <div className="mt-1 font-mono font-bold text-ink-950">
                      {partner.gstin || '—'} / {partner.pan || '—'}
                    </div>
                  </div>
                  <div className="surface-well p-3">
                    <div className="text-[10px] font-semibold uppercase text-ink-500">Primary Contact</div>
                    <div className="mt-1 font-semibold text-ink-950">
                      {partner.owner?.fullName ?? '—'}
                    </div>
                    <div className="font-mono text-[10px] text-ink-500">
                      {partner.owner?.phone ?? partner.contactPhone}
                    </div>
                    {(partner.contactEmail || partner.owner?.email) && (
                      <div className="truncate text-[10px] text-royal-700">
                        {partner.contactEmail || partner.owner?.email}
                      </div>
                    )}
                  </div>
                  <div className="surface-well p-3 sm:col-span-2">
                    <div className="text-[10px] font-semibold uppercase text-ink-500">
                      Registered Address
                    </div>
                    <div className="mt-1 text-ink-900">
                      {[partner.addressLine, partner.city, partner.state, partner.pincode]
                        .filter(Boolean)
                        .join(', ') || '—'}
                    </div>
                  </div>
                  <div className="surface-well p-3">
                    <div className="text-[10px] font-semibold uppercase text-ink-500">
                      Team &amp; Capacity
                    </div>
                    <div className="mt-1 font-bold text-ink-950">
                      Tier {partner.tier} · {partner.openTicketCount}/{partner.maxOpenTickets} tickets
                    </div>
                    <div className="text-[10px] text-ink-500">
                      Declared team: {partner.teamSize} · Radius: {partner.maxRadiusKm} km
                    </div>
                  </div>
                </div>

                {dossier.services.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {dossier.services.map((s) => (
                      <span
                        key={s.id}
                        className="rounded-lg border border-navy-900/15 bg-navy-50 px-2.5 py-1 text-[11px] font-semibold text-navy-900"
                      >
                        {s.serviceCategoryCode.replace('_', ' ')} · {s.experienceYears}y
                      </span>
                    ))}
                  </div>
                )}
              </section>

              {/* Tier Control */}
              <section className="glass-panel p-5 lg:col-span-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
                  <ShieldCheck className="h-4 w-4 text-tealBrand-700" /> Tier &amp; Quota
                </h2>
                <div className="mt-3 space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-ink-700">Tier</label>
                      <select
                        value={tierDraft}
                        onChange={(e) => {
                          const nextTier = e.target.value;
                          const defs = getTierDefaults(nextTier);
                          setTierDraft(nextTier);
                          setCapacityDraft(defs.maxOpenTickets);
                          setRadiusDraft(defs.maxRadiusKm);
                        }}
                        className="input-light py-1.5 text-xs"
                      >
                        {(tiersQuery.data?.length
                          ? tiersQuery.data
                          : [
                              { code: 'A', name: 'Strategic' },
                              { code: 'B', name: 'Standard' },
                              { code: 'C', name: 'Starter' },
                            ]
                        ).map((t) => {
                          const cleanName = t.name.replace(/^Tier\s+[A-Z]\s*[—–-]\s*/i, '');
                          return (
                            <option key={t.code} value={t.code}>
                              Tier {t.code} — {cleanName}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-ink-700">
                        Max Tickets
                      </label>
                      <input placeholder="e.g. 10"
                        type="number"
                        min={1}
                        max={500}
                        value={capacityDraft}
                        onChange={(e) => setCapacityDraft(Math.max(1, Number(e.target.value) || 10))}
                        className="input-light py-1.5 font-mono text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-ink-700">
                      Max Radius (km)
                    </label>
                    <select
                      value={radiusDraft}
                      onChange={(e) => setRadiusDraft(Number(e.target.value))}
                      className="input-light py-1.5 text-xs"
                    >
                      {serviceRanges.map((km) => (
                        <option key={km} value={km}>
                          {km} km
                        </option>
                      ))}
                    </select>
                  </div>
                  {canAssignTier && (
                    <button
                      type="button"
                      disabled={assignTier.isPending}
                      onClick={() =>
                        void handleAction(
                          () =>
                            assignTier.mutateAsync({
                              tier: tierDraft,
                              maxOpenTickets: capacityDraft,
                              maxRadiusKm: radiusDraft,
                            }),
                          `Updated partner tier to Tier ${tierDraft}.`,
                        )
                      }
                      className="btn-royal w-full py-2 text-xs"
                    >
                      Save Tier Assignment
                    </button>
                  )}
                </div>
              </section>
            </div>

            {/* KYB Verification Checks */}
            <section className="glass-panel p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
                    <RefreshCw className="h-4 w-4 text-navy-900" /> KYB Verification Checks
                  </h2>
                  <p className="text-[11px] text-ink-500">
                    Showing latest verification result per check
                    {latestCheckedAt && (
                      <>
                        {' · Last run '}
                        {new Date(latestCheckedAt).toLocaleString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </>
                    )}
                    {' · Outages or mismatches route to Manual Review.'}
                  </p>
                </div>
                {canApprove && (
                  <button
                    type="button"
                    disabled={runKyb.isPending}
                    onClick={() =>
                      void handleAction(
                        () => runKyb.mutateAsync(undefined),
                        'KYB verification checks refreshed.',
                      )
                    }
                    className="btn-teal py-2 text-xs"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${runKyb.isPending ? 'animate-spin' : ''}`} />
                    {runKyb.isPending ? 'Running…' : 'Re-run KYB Checks'}
                  </button>
                )}
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {dossier.kybChecks.length === 0 ? (
                  <div className="col-span-full rounded-xl bg-canvas-well p-4 text-center text-xs text-ink-500">
                    No KYB checks recorded yet. Click &ldquo;Re-run KYB Checks&rdquo; to evaluate.
                  </div>
                ) : (
                  latestKybChecks.map((chk) => (
                    <div key={chk.id} className="rounded-xl border border-line bg-canvas-card p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-ink-950">{chk.checkType}</span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${CHECK_BADGE[chk.status] ?? CHECK_BADGE.PENDING}`}
                        >
                          {chk.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="mt-1.5 text-[10px] text-ink-500">
                        Source: {chk.provider}
                      </div>
                      {chk.summary && typeof chk.summary.reason === 'string' && (
                        <div className="mt-1 text-[10px] leading-snug text-coral-700">
                          {chk.summary.reason}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
              {previousRunsCount > 0 && (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => setShowKybHistory((v) => !v)}
                    aria-expanded={showKybHistory}
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-royal-700 hover:underline"
                  >
                    {showKybHistory
                      ? 'Hide previous run history'
                      : `View audit history (${previousRunsCount} earlier run${previousRunsCount === 1 ? '' : 's'})`}
                  </button>
                  {showKybHistory && (
                    <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-line bg-canvas-well" data-lenis-prevent>
                      <table className="w-full text-left text-[11px]">
                        <thead className="sticky top-0 border-b border-line bg-canvas-card text-[10px] uppercase text-ink-500">
                          <tr>
                            <th className="px-3 py-2">Check</th>
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2">Checked At</th>
                            <th className="px-3 py-2">Note</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line-soft">
                          {allKybChecks.slice(latestKybChecks.length).map((chk) => (
                            <tr key={chk.id}>
                              <td className="px-3 py-2 font-bold text-ink-900">{chk.checkType}</td>
                              <td className="px-3 py-2">
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[9px] font-bold ${CHECK_BADGE[chk.status] ?? CHECK_BADGE.PENDING}`}
                                >
                                  {chk.status.replace(/_/g, ' ')}
                                </span>
                              </td>
                              <td className="px-3 py-2 font-mono text-[10px] text-ink-500">
                                {chk.checkedAt
                                  ? new Date(chk.checkedAt).toLocaleString('en-IN', {
                                      day: 'numeric',
                                      month: 'short',
                                      hour: 'numeric',
                                      minute: '2-digit',
                                    })
                                  : '—'}
                              </td>
                              <td className="px-3 py-2 text-ink-600">
                                {chk.summary && typeof chk.summary.reason === 'string'
                                  ? chk.summary.reason
                                  : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>

            <PartnerCertificateCard
              scope={{ kind: 'admin', partnerId }}
              approved={partner.approvalStatus === 'APPROVED'}
              canReissue={canApprove}
            />

            {/* Documents Review */}
            <section className="glass-panel p-5">
              <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
                <FileCheck2 className="h-4 w-4 text-navy-900" /> Submitted Documents (
                {dossier.documents.length})
              </h2>
              <div className="mt-3 overflow-x-auto">
                <table className="rtable w-full min-w-[760px] text-left text-xs">
                  <thead className="border-b border-line bg-canvas-well text-[10px] uppercase text-ink-500">
                    <tr>
                      <th className="p-2.5">Type / File</th>
                      <th className="p-2.5">Scan</th>
                      <th className="p-2.5">Expiry</th>
                      <th className="p-2.5">Review</th>
                      <th className="p-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {dossier.documents.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-4 text-center text-ink-500">
                          No documents uploaded yet.
                        </td>
                      </tr>
                    ) : (
                      dossier.documents.map((doc) => (
                        <tr key={doc.id}>
                          <td data-label="Type / File" className="p-2.5">
                            <div className="font-bold text-ink-950">
                              {doc.docType.replace(/_/g, ' ')}
                            </div>
                            <div className="text-[11px] text-ink-500">
                              {doc.originalName} · {(doc.sizeBytes / 1024).toFixed(1)} KB
                            </div>
                          </td>
                          <td data-label="Scan" className="p-2.5">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${DOC_SCAN_BADGE[doc.scanStatus] ?? DOC_SCAN_BADGE.PENDING}`}
                            >
                              {doc.scanStatus}
                            </span>
                          </td>
                          <td data-label="Expiry" className="p-2.5 font-mono text-[11px] text-ink-700">
                            {doc.expiresAt ? doc.expiresAt.slice(0, 10) : '—'}
                          </td>
                          <td data-label="Review" className="p-2.5">
                            <div>
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${DOC_REVIEW_BADGE[doc.reviewStatus] ?? DOC_REVIEW_BADGE.PENDING}`}
                              >
                                {doc.reviewStatus}
                              </span>
                              {doc.rejectionReason && (
                                <div className="mt-0.5 text-[10px] text-signalRed-700">
                                  {doc.rejectionReason}
                                </div>
                              )}
                            </div>
                          </td>
                          <td data-label="Actions" className="p-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {doc.scanStatus === 'CLEAN' && (
                                <button
                                  type="button"
                                  onClick={() => void handleDownload(doc.id)}
                                  className="btn-ghost px-2 py-1 text-[11px]"
                                >
                                  <Download className="h-3.5 w-3.5" /> View
                                </button>
                              )}
                              {canApprove && doc.scanStatus === 'CLEAN' && (
                                <>
                                  {doc.reviewStatus !== 'APPROVED' && (
                                    <button
                                      type="button"
                                      disabled={reviewDoc.isPending}
                                      onClick={() =>
                                        void handleAction(
                                          () =>
                                            reviewDoc.mutateAsync({
                                              docId: doc.id,
                                              decision: 'APPROVED',
                                            }),
                                          'Document approved.',
                                        )
                                      }
                                      className="rounded-lg bg-signalGreen-600 px-2 py-1 text-[10px] font-bold text-white"
                                    >
                                      Approve
                                    </button>
                                  )}
                                  {doc.reviewStatus !== 'REJECTED' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRejectDocId(doc.id);
                                        setRejectDocReason('');
                                      }}
                                      className="btn-ghost px-2 py-1 text-[10px] text-signalRed-700"
                                    >
                                      Reject
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* STRICTLY GATED Financial Review Panel */}
            {canViewFinancials && (
              <section className="glass-panel border-navy-900/20 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-bold text-navy-900">
                      <Landmark className="h-4 w-4" /> Financial Review (Optional · Restricted)
                    </h2>
                    <p className="text-[11px] text-ink-500">
                      Visible only to Verification Officer &amp; Super Admin. Views are recorded in the audit log.
                    </p>
                  </div>
                  {!revealFinancials && (
                    <button
                      type="button"
                      onClick={() => setRevealFinancials(true)}
                      className="btn-royal py-1.5 text-xs"
                    >
                      View Financial Details
                    </button>
                  )}
                </div>

                {revealFinancials && financialsQuery.isPending && (
                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <Skeleton className="h-14 rounded-xl" />
                    <Skeleton className="h-14 rounded-xl" />
                    <Skeleton className="h-14 rounded-xl" />
                    <Skeleton className="h-14 rounded-xl" />
                  </div>
                )}

                {revealFinancials && financialsQuery.isError && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl bg-signalRed-50 p-3 text-xs text-signalRed-700">
                    <ShieldAlert className="h-4 w-4" />
                    {financialsQuery.error.message}
                  </div>
                )}

                {revealFinancials && financialsQuery.data === null && (
                  <div className="mt-3 rounded-xl bg-canvas-well p-4 text-xs text-ink-600">
                    Applicant has not submitted bank/financial details yet.
                  </div>
                )}

                {revealFinancials && financialsQuery.data && (
                  <div className="mt-4 space-y-3 text-xs">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="surface-well p-3">
                        <div className="text-[10px] font-semibold uppercase text-ink-500">Bank</div>
                        <div className="mt-1 font-bold text-ink-950">
                          {financialsQuery.data.bankName}
                        </div>
                        <div className="font-mono text-[10px] text-ink-500">
                          •••• {financialsQuery.data.bankAccountLast4} ·{' '}
                          {financialsQuery.data.ifscPrefix}••••
                        </div>
                      </div>
                      <div className="surface-well p-3">
                        <div className="text-[10px] font-semibold uppercase text-ink-500">
                          Annual Turnover ({financialsQuery.data.financialYear})
                        </div>
                        <div className="mt-1 font-mono font-bold text-navy-900">
                          {formatInrFromPaise(financialsQuery.data.annualTurnoverPaise)}
                        </div>
                        <div className="text-[10px] text-ink-500">
                          {financialsQuery.data.turnoverBand}
                        </div>
                      </div>
                      <div className="surface-well p-3">
                        <div className="text-[10px] font-semibold uppercase text-ink-500">
                          Net Worth
                        </div>
                        <div className="mt-1 font-mono font-bold text-ink-950">
                          {formatInrFromPaise(financialsQuery.data.netWorthPaise)}
                        </div>
                      </div>
                      <div className="surface-well p-3">
                        <div className="text-[10px] font-semibold uppercase text-ink-500">
                          Review Status
                        </div>
                        <div className="mt-1 font-bold text-ink-950">
                          {financialsQuery.data.reviewStatus}
                        </div>
                        <div className="text-[10px] text-ink-500">
                          Consent: {financialsQuery.data.consentGivenAt.slice(0, 10)}
                        </div>
                      </div>
                    </div>

                    {canReviewFinancials && (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          value={finNotes}
                          onChange={(e) => setFinNotes(e.target.value)}
                          placeholder="Financial review notes (optional)…"
                          className="input-light flex-1 text-xs"
                        />
                        <button
                          type="button"
                          disabled={reviewFinancials.isPending}
                          onClick={() =>
                            void handleAction(
                              () =>
                                reviewFinancials.mutateAsync({
                                  decision: 'APPROVED',
                                  reviewNotes: finNotes.trim() || undefined,
                                }),
                              'Financial review marked APPROVED.',
                            )
                          }
                          className="rounded-xl bg-signalGreen-600 px-3.5 py-2 text-xs font-bold text-white"
                        >
                          Approve Financials
                        </button>
                        <button
                          type="button"
                          disabled={reviewFinancials.isPending}
                          onClick={() =>
                            void handleAction(
                              () =>
                                reviewFinancials.mutateAsync({
                                  decision: 'REJECTED',
                                  reviewNotes: finNotes.trim() || undefined,
                                }),
                              'Financial review marked REJECTED.',
                            )
                          }
                          className="rounded-xl bg-signalRed-600 px-3.5 py-2 text-xs font-bold text-white"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Coverage & Engineers */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <section className="glass-panel p-5">
                <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
                  <MapPin className="h-4 w-4 text-navy-900" /> Service Coverage Areas (
                  {dossier.coverages.length})
                </h2>
                <div className="mt-3 space-y-2 text-xs">
                  {dossier.coverages.length === 0 ? (
                    <div className="text-ink-500">No coverage pincodes configured yet.</div>
                  ) : (
                    dossier.coverages.map((c) => (
                      <div
                        key={c.id}
                        className="surface-well flex items-center justify-between p-3"
                      >
                        <div>
                          <span className="font-mono font-bold text-navy-900">{c.pincode}</span>{' '}
                          <span className="font-semibold text-ink-900">{c.label || 'Zone'}</span>
                        </div>
                        <div className="font-mono text-[11px] text-ink-600">
                          {c.radiusKm} km
                          {typeof c.areaSqKm === 'number' ? ` · ${c.areaSqKm.toFixed(1)} km²` : ''}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="glass-panel p-5">
                <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
                  <Wrench className="h-4 w-4 text-tealBrand-700" /> Field Engineers (
                  {dossier.engineers.length})
                </h2>
                <div className="mt-3 space-y-2 text-xs">
                  {dossier.engineers.length === 0 ? (
                    <div className="text-ink-500">
                      {partner.approvalStatus === 'APPROVED'
                        ? 'No field engineers added yet. The partner can onboard technicians from their Partner Desk.'
                        : `Declared team: ${partner.teamSize}. Field engineers can be added from the Partner Desk once this partner is approved.`}
                    </div>
                  ) : (
                    dossier.engineers.map((eng) => (
                      <div
                        key={eng.id}
                        className="surface-well flex items-center justify-between p-3"
                      >
                        <div>
                          <div className="font-bold text-ink-950">
                            {eng.fullName}{' '}
                            <span className="font-mono text-[10px] text-navy-900">
                              {eng.anexEngineerId}
                            </span>
                          </div>
                          <div className="text-[11px] text-ink-500">
                            {eng.phone} · Skills: {eng.skills.join(', ')}
                          </div>
                        </div>
                        <span className="rounded-full bg-canvas-card px-2 py-0.5 text-[10px] font-bold text-ink-800">
                          {eng.verificationStatus}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>

            {/* Info Q&A Thread & Status History */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <section className="glass-panel p-5">
                <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
                  <MessageSquare className="h-4 w-4 text-navy-900" /> Verification Q&amp;A Thread
                </h2>
                <div className="mt-3 max-h-60 space-y-2 overflow-y-auto text-xs" data-lenis-prevent>
                  {dossier.infoMessages.length === 0 ? (
                    <div className="text-ink-500">No messages exchanged yet.</div>
                  ) : (
                    dossier.infoMessages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-xl p-3 ${
                          m.senderSide === 'ADMIN'
                            ? 'border border-navy-900/15 bg-navy-50 text-ink-900'
                            : 'border border-tealBrand-500/20 bg-tealBrand-50 text-ink-900'
                        }`}
                      >
                        <div className="text-[10px] font-bold uppercase text-ink-500">
                          {m.senderSide} · {new Date(m.createdAt).toLocaleString()}
                        </div>
                        <div className="mt-1">{m.message}</div>
                      </div>
                    ))
                  )}
                </div>
                {canApprove && (
                  <div className="mt-3 flex gap-2">
                    <input
                      value={infoMsg}
                      onChange={(e) => setInfoMsg(e.target.value)}
                      placeholder="Request missing info/document from partner…"
                      className="input-light flex-1 text-xs"
                    />
                    <button
                      type="button"
                      disabled={requestInfo.isPending || infoMsg.trim().length < 5}
                      onClick={() =>
                        void handleAction(async () => {
                          await requestInfo.mutateAsync(infoMsg.trim());
                          setInfoMsg('');
                        }, 'Requested additional information from partner.')
                      }
                      className="btn-royal px-3 py-2 text-xs disabled:opacity-50"
                    >
                      Request Info
                    </button>
                  </div>
                )}
              </section>

              <section className="glass-panel p-5">
                <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
                  <History className="h-4 w-4 text-ink-700" /> Status History
                </h2>
                <div className="mt-3 max-h-60 space-y-2 overflow-y-auto text-xs" data-lenis-prevent>
                  {dossier.statusHistory.length === 0 ? (
                    <div className="text-ink-500">No transitions logged yet.</div>
                  ) : (
                    dossier.statusHistory.map((h) => (
                      <div key={h.id} className="surface-well flex items-start gap-2.5 p-2.5">
                        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-900" />
                        <div>
                          <div className="font-semibold text-ink-950">
                            {h.fromStatus
                              ? `${humanizeStatus(h.fromStatus)} → ${humanizeStatus(h.toStatus)}`
                              : humanizeStatus(h.toStatus)}
                          </div>
                          {h.note && <div className="text-ink-600">{h.note}</div>}
                          <div className="text-[10px] text-ink-500">
                            {new Date(h.createdAt).toLocaleString()}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </div>

      {/* Reject Document Modal */}
      {rejectDocId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-line bg-canvas-card p-5 shadow-panel">
            <h3 className="text-base font-bold text-ink-950">Reject Document</h3>
            <textarea
              rows={3}
              value={rejectDocReason}
              onChange={(e) => setRejectDocReason(e.target.value)}
              placeholder="Reason for rejecting this document…"
              className="input-light mt-3 text-xs"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectDocId(null)}
                className="btn-ghost text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={rejectDocReason.trim().length < 3 || reviewDoc.isPending}
                onClick={() =>
                  void handleAction(async () => {
                    await reviewDoc.mutateAsync({
                      docId: rejectDocId,
                      decision: 'REJECTED',
                      rejectionReason: rejectDocReason.trim(),
                    });
                    setRejectDocId(null);
                  }, 'Document rejected.')
                }
                className="rounded-xl bg-signalRed-600 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject / Suspend Partner Modal */}
      {reasonModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-line bg-canvas-card p-5 shadow-panel">
            <h3 className="text-base font-bold text-ink-950">
              {reasonModal === 'SUSPEND' ? 'Suspend Partner' : 'Reject Partner Application'}
            </h3>
            <p className="mt-1 text-xs text-ink-600">
              {reasonModal === 'SUSPEND'
                ? 'Suspending immediately revokes all partner user sessions.'
                : 'Provide a clear reason visible to the applicant.'}
            </p>
            <textarea
              rows={3}
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              placeholder="Minimum 5 characters…"
              className="input-light mt-3 text-xs"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReasonModal(null)}
                className="btn-ghost text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reasonText.trim().length < 5}
                onClick={() =>
                  void handleAction(async () => {
                    if (reasonModal === 'SUSPEND') {
                      await suspendMutation.mutateAsync({
                        partnerId,
                        reason: reasonText.trim(),
                      });
                    } else {
                      await rejectMutation.mutateAsync({
                        partnerId,
                        reason: reasonText.trim(),
                      });
                    }
                    setReasonModal(null);
                  }, reasonModal === 'SUSPEND' ? 'Partner suspended.' : 'Partner rejected.')
                }
                className="rounded-xl bg-signalRed-600 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                Confirm {reasonModal === 'SUSPEND' ? 'Suspend' : 'Reject'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
