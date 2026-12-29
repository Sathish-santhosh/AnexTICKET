'use client';

import React, { useMemo, useState } from 'react';
import {
  Building2,
  Car,
  CheckCircle2,
  Clock3,
  Loader2,
  MapPin,
  RefreshCw,
  Share2,
  Star,
  UsersRound,
} from 'lucide-react';
import {
  INELIGIBLE_REASON_LABELS,
  allocateTicketSchema,
  reallocateTicketSchema,
  estimateTravelMinutes,
  formatTravelMinutes,
  type AdminTicketDetail,
  type AllocationRingKm,
  type PartnerCandidate,
} from '@anexticket/shared';
import { useAllocateTicket, usePartnerCandidates, useReallocateTicket } from '@/lib/ticket-hooks';

type PanelMode = 'allocate' | 'reallocate';

/** Allocated partner summary (admin only; customers never see partner identity). */
export function AllocatedPartnerCard({ t }: { t: AdminTicketDetail }) {
  if (!t.allocation) return null;
  const a = t.allocation;
  return (
    <section className="at-card rounded-2xl p-5" aria-labelledby="allocated-title">
      <h2 id="allocated-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
        <CheckCircle2 className="h-4 w-4 text-tealBrand-600" aria-hidden="true" /> Allocated partner
      </h2>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-700">
        <Building2 className="h-4 w-4 text-ink-400" aria-hidden="true" />
        <b className="text-ink-950">{a.partnerName}</b>
        {a.partnerName !== a.legalName && <span className="text-ink-500">({a.legalName})</span>}
        <span className="chip-navy rounded-full px-2 py-0.5 text-[10px] font-bold">
          Tier {a.tier}
        </span>
      </div>
      <p className="mt-1.5 text-[11px] text-ink-500">
        {new Date(a.allocatedAt).toLocaleString('en-IN')}
        {a.allocatedByName ? ` · by ${a.allocatedByName}` : ''}
      </p>
      {a.note && (
        <p className="mt-2 rounded-xl bg-canvas-muted p-3 text-xs text-ink-700">{a.note}</p>
      )}
      {t.engineer ? (
        <p className="mt-3 border-t border-line pt-3 text-xs text-ink-700">
          Engineer: <b className="text-ink-950">{t.engineer.fullName}</b> ·{' '}
          <span className="font-mono">{t.engineer.anexEngineerId}</span> ·{' '}
          <a href={`tel:${t.engineer.phone}`} className="font-mono text-navy-700 hover:underline">
            {t.engineer.phone}
          </a>
        </p>
      ) : (
        <p className="mt-3 text-[11px] text-ink-500">
          Next: the partner assigns a verified engineer. The customer only sees “Service team
          assigned by AnexSECURE”.
        </p>
      )}
    </section>
  );
}

type RingFilter = AllocationRingKm;

/**
 * Nearby partner search + allocate (ADMIN_TRIAGE -> ALLOCATED), or, with
 * mode="reallocate", moving an allocated request to another partner (Phase 4e).
 */
export function AllocationPanel({ t, mode = 'allocate' }: { t: AdminTicketDetail; mode?: PanelMode }) {
  const [includeIneligible, setIncludeIneligible] = useState(false);
  const [ring, setRing] = useState<RingFilter | null>(null);
  const [selected, setSelected] = useState<PartnerCandidate | null>(null);
  const [sort, setSort] = useState<'distance' | 'load' | 'rating'>('distance');
  const reallocating = mode === 'reallocate';
  const query = usePartnerCandidates(t.id, includeIneligible, reallocating ? t.canReallocate : t.canAllocate);

  // The current partner is not a choice when moving the request
  const currentPartnerId = t.allocation?.partnerId;
  const candidates = (query.data?.candidates ?? []).filter((c) => !reallocating || c.partnerId !== currentPartnerId);
  const rings = query.data?.rings ?? ([10, 25, 50] as const);
  const eligibleCount = (r: RingFilter) =>
    candidates.filter((c) => c.eligible && c.ringKm <= r).length;
  // Start on the smallest ring that has someone eligible
  const activeRing: RingFilter =
    ring ?? rings.find((r) => eligibleCount(r) > 0) ?? rings[rings.length - 1];
  const visible = useMemo(() => {
    const list = candidates.filter((c) => c.ringKm <= activeRing);
    const load = (c: PartnerCandidate) => c.openTicketCount / Math.max(1, c.maxOpenTickets);
    const by =
      sort === 'load'
        ? (a: PartnerCandidate, b: PartnerCandidate) => load(a) - load(b) || a.distanceKm - b.distanceKm
        : sort === 'rating'
          ? (a: PartnerCandidate, b: PartnerCandidate) => b.ratingAvg - a.ratingAvg || a.distanceKm - b.distanceKm
          : (a: PartnerCandidate, b: PartnerCandidate) => a.distanceKm - b.distanceKm;
    // eligible partners first, then the chosen order
    return [...list].sort((a, b) => Number(b.eligible) - Number(a.eligible) || by(a, b));
  }, [candidates, activeRing, sort]);
  // Best match: nearest eligible partner that still has room, tie-broken by lighter load
  const bestId = useMemo(() => {
    const pool = candidates.filter((c) => c.eligible && c.openTicketCount < c.maxOpenTickets);
    pool.sort(
      (a, b) =>
        a.distanceKm - b.distanceKm ||
        a.openTicketCount / Math.max(1, a.maxOpenTickets) - b.openTicketCount / Math.max(1, b.maxOpenTickets),
    );
    return pool[0]?.partnerId ?? null;
  }, [candidates]);
  const slaMinutesLeft = t.sla.minutesLeft;

  return (
    <section
      id={reallocating ? 'reallocate' : 'allocate'}
      className="at-card scroll-mt-24 rounded-2xl p-5"
      aria-labelledby="allocate-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="allocate-title"
            className="flex items-center gap-2 text-sm font-bold text-ink-950"
          >
            <Share2 className="h-4 w-4 text-navy-700" aria-hidden="true" />{' '}
            {reallocating ? 'Move to another partner' : 'Allocate partner'}
          </h2>
          <p className="mt-0.5 text-[11px] text-ink-500">
            Verified partners near pincode <span className="font-mono">{t.pincode}</span> with{' '}
            {t.productLine.replace('_', ' ')} service, capacity and a verified skilled engineer.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
          className="btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold"
          aria-label="Refresh partner list"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${query.isFetching ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Search radius"
          className="inline-flex rounded-xl bg-canvas-muted p-1"
        >
          {rings.map((r) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={activeRing === r}
              onClick={() => setRing(r)}
              className={`rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${
                activeRing === r
                  ? 'bg-canvas-card text-navy-700 shadow-sm'
                  : 'text-ink-500 hover:text-ink-900'
              }`}
            >
              ≤ {r} km
              <span className="ml-1 tabular-nums text-ink-400">({eligibleCount(r)})</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ink-500">
          Sort
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
            aria-label="Sort partners"
            className="rounded-lg border border-line bg-canvas-card px-2 py-1 text-[11px] font-bold text-ink-950"
          >
            <option value="distance">Nearest first</option>
            <option value="load">Least busy first</option>
            <option value="rating">Best rated first</option>
          </select>
        </label>
        <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-ink-700">
          <input
            type="checkbox"
            checked={includeIneligible}
            onChange={(e) => setIncludeIneligible(e.target.checked)}
            className="h-3.5 w-3.5 accent-navy-700"
          />
          Show partners who can’t take it
        </label>
        </div>
      </div>

      {t.sla.stageLabel && slaMinutesLeft !== null && (
        <p
          className={`mt-3 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
            t.sla.breached ? 'bg-signalRed-50 text-signalRed-700' : 'bg-canvas-well text-ink-700'
          }`}
        >
          <Clock3 className="h-3.5 w-3.5" />
          {t.sla.stageLabel}: {t.sla.breached ? `late by ${formatTravelMinutes(Math.abs(slaMinutesLeft))}` : `${formatTravelMinutes(slaMinutesLeft)} left`}
        </p>
      )}

      <div className="mt-4 space-y-2.5">
        {query.isPending && (
          <div className="space-y-2.5" aria-busy="true">
            <div className="skeleton h-20 w-full rounded-xl" />
            <div className="skeleton h-20 w-full rounded-xl" />
          </div>
        )}
        {query.isError && (
          <p className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            {query.error.message}
          </p>
        )}
        {query.data && visible.length === 0 && (
          <p className="rounded-xl bg-canvas-muted p-4 text-center text-xs text-ink-500">
            No {includeIneligible ? '' : 'eligible '}partners within {activeRing} km.
            {activeRing < rings[rings.length - 1]
              ? ' Try a wider ring.'
              : ' Escalate to Operations to onboard coverage here.'}
          </p>
        )}
        {visible.map((c) => (
          <CandidateRow
            key={c.partnerId}
            c={c}
            best={c.partnerId === bestId}
            action={reallocating ? 'Move here' : 'Allocate'}
            onAllocate={() => setSelected(c)}
          />
        ))}
      </div>

      {selected &&
        (reallocating ? (
          <ReallocateDialog t={t} partner={selected} onClose={() => setSelected(null)} />
        ) : (
          <AllocateDialog t={t} partner={selected} onClose={() => setSelected(null)} />
        ))}
    </section>
  );
}

function CandidateRow({
  c,
  action,
  onAllocate,
  best = false,
}: {
  c: PartnerCandidate;
  action: string;
  onAllocate: () => void;
  best?: boolean;
}) {
  const travel = estimateTravelMinutes(c.distanceKm);
  const loadPct = Math.min(
    100,
    Math.round((c.openTicketCount / Math.max(1, c.maxOpenTickets)) * 100),
  );
  return (
    <div
      className={`rounded-xl border p-3.5 transition ${
        best
          ? 'border-tealBrand-600/50 bg-canvas-card ring-2 ring-tealBrand-600/15'
          : c.eligible
            ? 'border-line bg-canvas-card hover:border-navy-900/25'
            : 'border-dashed border-line bg-canvas-muted opacity-80'
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <b className="text-[13px] text-ink-950">{c.displayName}</b>
            {best && (
              <span className="rounded-full bg-tealBrand-600 px-2 py-0.5 text-[10px] font-bold text-white">Best match</span>
            )}
            <span className="chip-navy rounded-full px-2 py-0.5 text-[10px] font-bold">
              Tier {c.tier}
            </span>
            {c.pincodeMatch && (
              <span className="chip-teal rounded-full px-2 py-0.5 text-[10px] font-bold">
                Pincode match
              </span>
            )}
            {!c.pincodeMatch && c.coversSite && (
              <span className="chip-teal rounded-full px-2 py-0.5 text-[10px] font-bold">
                In coverage
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-500">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3 w-3" aria-hidden="true" />
              <b className="tabular-nums text-ink-900">{c.distanceKm} km</b>
              {c.city ? ` · ${c.city}` : ''}
            </span>
            <span className="inline-flex items-center gap-1" title="Estimated drive time from the partner's nearest coverage centre">
              <Car className="h-3 w-3" aria-hidden="true" />
              <b className="tabular-nums text-ink-900">≈ {formatTravelMinutes(travel)}</b> drive
            </span>
            <span className="inline-flex items-center gap-1">
              <UsersRound className="h-3 w-3" aria-hidden="true" />
              <b className="tabular-nums text-ink-900">{c.verifiedSkilledEngineers}</b> verified
              engineer
              {c.verifiedSkilledEngineers === 1 ? '' : 's'}
            </span>
            <span className="inline-flex items-center gap-1">
              <Star className="h-3 w-3" aria-hidden="true" />
              <b className="tabular-nums text-ink-900">
                {c.ratingAvg > 0 ? c.ratingAvg.toFixed(1) : 'New'}
              </b>
            </span>
          </div>
          <div className="mt-2 flex items-center gap-2 text-[11px] text-ink-500">
            <div
              className="h-1.5 w-28 overflow-hidden rounded-full bg-canvas-muted"
              role="meter"
              aria-label="Open tickets"
              aria-valuemin={0}
              aria-valuemax={c.maxOpenTickets}
              aria-valuenow={c.openTicketCount}
            >
              <div
                className={`h-full rounded-full ${loadPct >= 100 ? 'bg-signalRed-500' : loadPct >= 75 ? 'bg-coral-500' : 'bg-tealBrand-500'}`}
                style={{ width: `${loadPct}%` }}
              />
            </div>
            <span className="tabular-nums">
              {c.openTicketCount}/{c.maxOpenTickets} open
            </span>
          </div>
          {!c.eligible && (
            <div className="mt-2 flex flex-wrap gap-1">
              {c.reasons.map((r) => (
                <span key={r} className="chip-red rounded-full px-2 py-0.5 text-[10px] font-bold">
                  {INELIGIBLE_REASON_LABELS[r]}
                </span>
              ))}
            </div>
          )}
        </div>
        {c.eligible && (
          <button
            type="button"
            onClick={onAllocate}
            className="btn-royal inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold"
          >
            <Share2 className="h-3.5 w-3.5" /> {action}
          </button>
        )}
      </div>
    </div>
  );
}

function AllocateDialog({
  t,
  partner,
  onClose,
}: {
  t: AdminTicketDetail;
  partner: PartnerCandidate;
  onClose: () => void;
}) {
  const allocate = useAllocateTicket(t.id);
  const [note, setNote] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = allocateTicketSchema.parse({
      partnerId: partner.partnerId,
      note: note.trim() || undefined,
      expectedVersion: t.version,
    });
    const done = await allocate.mutateAsync(parsed).catch(() => null);
    if (done) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="allocate-dialog-title"
    >
      <div
        className="absolute inset-0 bg-scrim/55 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <form
        onSubmit={submit}
        className="at-card relative z-10 w-full max-w-md space-y-4 rounded-2xl p-5"
        noValidate
      >
        <div>
          <h2 id="allocate-dialog-title" className="text-base font-bold text-ink-950">
            Allocate {t.ticketNo} to {partner.displayName}?
          </h2>
          <p className="mt-0.5 text-xs text-ink-500">
            {partner.distanceKm} km away (≈ {formatTravelMinutes(estimateTravelMinutes(partner.distanceKm))} drive) · Tier {partner.tier} · {partner.openTicketCount}/
            {partner.maxOpenTickets} open tickets. The partner is notified; the customer sees
            “Service team assigned by AnexSECURE”.
          </p>
        </div>
        <label className="block text-xs font-bold text-ink-900">
          Note for the partner{' '}
          <span className="font-normal text-ink-500">(optional, internal)</span>
          <textarea
            autoFocus
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Customer prefers a morning visit; gate code at reception"
            className="mt-1.5 w-full resize-none rounded-xl border border-line bg-canvas-muted px-3 py-2 text-sm font-normal text-ink-950 focus:border-navy-500 focus:outline-none"
          />
        </label>
        {allocate.isError && (
          <p className="text-[11px] font-semibold text-signalRed-700" role="alert">
            {allocate.error.message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-line px-4 py-2 text-xs font-bold text-ink-700 hover:bg-canvas-muted"
          >
            Back
          </button>
          <button
            type="submit"
            disabled={allocate.isPending}
            className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
          >
            {allocate.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Allocate
          </button>
        </div>
      </form>
    </div>
  );
}

/** Phase 4e: reason (internal, audited) + optional note for the new partner. */
function ReallocateDialog({
  t,
  partner,
  onClose,
}: {
  t: AdminTicketDetail;
  partner: PartnerCandidate;
  onClose: () => void;
}) {
  const reallocate = useReallocateTicket(t.id);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = reallocateTicketSchema.safeParse({
      partnerId: partner.partnerId,
      reason,
      note: note.trim() || undefined,
      expectedVersion: t.version,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form');
      return;
    }
    setError(null);
    const done = await reallocate.mutateAsync(parsed.data).catch(() => null);
    if (done) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="reallocate-dialog-title">
      <div className="absolute inset-0 bg-scrim/55 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <form onSubmit={submit} className="at-card relative z-10 w-full max-w-md space-y-4 rounded-2xl p-5" noValidate>
        <div>
          <h2 id="reallocate-dialog-title" className="text-base font-bold text-ink-950">
            Move {t.ticketNo} to {partner.displayName}?
          </h2>
          <p className="mt-0.5 text-xs text-ink-500">
            {t.allocation?.partnerName ?? 'The current partner'} loses the request and its engineer the job; a pending
            quote is withdrawn. Target-time clocks keep running. The customer is not texted.
          </p>
        </div>
        <label className="block text-xs font-bold text-ink-900">
          Reason <span className="font-normal text-ink-500">(internal, audited)</span>
          <textarea
            autoFocus
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Partner has not assigned an engineer for 3 hours"
            className="mt-1.5 w-full resize-none rounded-xl border border-line bg-canvas-muted px-3 py-2 text-sm font-normal text-ink-950 focus:border-navy-500 focus:outline-none"
          />
        </label>
        <label className="block text-xs font-bold text-ink-900">
          Note for {partner.displayName} <span className="font-normal text-ink-500">(optional)</span>
          <textarea placeholder="Anything the partner should know (optional)"
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1.5 w-full resize-none rounded-xl border border-line bg-canvas-muted px-3 py-2 text-sm font-normal text-ink-950 focus:border-navy-500 focus:outline-none"
          />
        </label>
        {(error || reallocate.isError) && (
          <p className="text-[11px] font-semibold text-signalRed-700" role="alert">
            {error ?? reallocate.error?.message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-line px-4 py-2 text-xs font-bold text-ink-700 hover:bg-canvas-muted">
            Back
          </button>
          <button type="submit" disabled={reallocate.isPending} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold">
            {reallocate.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Move request
          </button>
        </div>
      </form>
    </div>
  );
}

/** Collapsed "Move to another partner" for an allocated request (Phase 4e). */
export function ReallocateSection({ t }: { t: AdminTicketDetail }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-canvas-card px-3.5 py-2 text-xs font-bold text-navy-700 hover:bg-navy-50"
      >
        <Share2 className="h-3.5 w-3.5" /> Move to another partner
      </button>
    );
  }
  return <AllocationPanel t={t} mode="reallocate" />;
}
