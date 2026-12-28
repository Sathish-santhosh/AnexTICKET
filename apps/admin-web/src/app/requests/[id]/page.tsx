'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Ban,
  Building2,
  CalendarDays,
  EyeOff,
  HardDrive,
  ImageIcon,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Share2,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import {
  adminCompletionOverrideSchema,
  cancelTicketSchema,
  COMPLETION_OTP_MAX_ATTEMPTS,
  HOLD_REASON_LABELS,
  formatRupees,
  PREFERRED_SLOT_LABELS,
  RATE_CARD_UNIT_LABELS,
  type AdminTicketDetail,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { ComplaintsSection, DisputedBadge } from '@/components/complaints-ui';
import { AllocatedPartnerCard, AllocationPanel, ReallocateSection } from '@/components/allocation-panel';
import {
  PriorityBadge,
  PRODUCT_LABEL,
  QuotesSection,
  RatingSection,
  SlaBadge,
  StatusBadge,
  eventLabel,
  formatAge,
  statusLabel,
} from '@/components/ticket-ui';
import { useAuth } from '@/lib/auth-context';
import {
  useAdminCancelTicket,
  useAdminTicketPhotoUrl,
  useAdminTicketQuery,
  useCompleteOverride,
  useLiveAdminTickets,
} from '@/lib/ticket-hooks';

export default function AdminRequestDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(user && user.userType === 'ADMIN' && hasPermission('ticket:read_all'));
  const ticket = useAdminTicketQuery(id, canRead);
  useLiveAdminTickets(canRead);
  const [cancelOpen, setCancelOpen] = useState(false);

  return (
    <AdminShell>
      <div className="space-y-5">
        <Link
          href="/requests"
          className="inline-flex items-center gap-1 text-xs font-bold text-navy-700 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Service requests
        </Link>

        {user && !canRead && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Your role cannot view service requests (needs ticket:read_all).
          </div>
        )}
        {ticket.isPending && canRead && (
          <div className="space-y-4" aria-busy="true">
            <div className="skeleton h-28 w-full rounded-2xl" />
            <div className="skeleton h-80 w-full rounded-2xl" />
          </div>
        )}
        {ticket.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            {ticket.error.message}
          </div>
        )}
        {ticket.data && (
          <Detail
            t={ticket.data}
            canCancel={ticket.data.canCancel && hasPermission('ticket:cancel')}
            canAllocate={ticket.data.canAllocate && hasPermission('ticket:allocate_partner')}
            canReallocate={ticket.data.canReallocate && hasPermission('ticket:allocate_partner')}
            canOverride={ticket.data.field.canOverrideCompletion && hasPermission('ticket:complete_override')}
            canManageComplaints={hasPermission('complaint:resolve')}
            onCancel={() => setCancelOpen(true)}
          />
        )}
        {cancelOpen && ticket.data && (
          <CancelDialog ticketId={ticket.data.id} onClose={() => setCancelOpen(false)} />
        )}
      </div>
    </AdminShell>
  );
}

function Detail({
  t,
  canCancel,
  canAllocate,
  canReallocate,
  canOverride,
  canManageComplaints,
  onCancel,
}: {
  t: AdminTicketDetail;
  canCancel: boolean;
  canAllocate: boolean;
  canReallocate: boolean;
  canOverride: boolean;
  canManageComplaints: boolean;
  onCancel: () => void;
}) {
  const mapsUrl = `https://www.openstreetmap.org/?mlat=${t.site.latitude}&mlon=${t.site.longitude}#map=17/${t.site.latitude}/${t.site.longitude}`;
  return (
    <>
      {/* Header */}
      <section className="at-card rounded-2xl p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-navy-700">{t.ticketNo}</span>
              <StatusBadge status={t.status} />
              <PriorityBadge priority={t.priority} />
              <SlaBadge sla={t.sla} />
              {t.disputed && <DisputedBadge />}
            </div>
            <h1 className="mt-1.5 text-xl font-bold text-ink-950 sm:text-2xl">{t.issueName}</h1>
            <p className="mt-0.5 text-xs text-ink-500">
              {PRODUCT_LABEL[t.productLine]} · raised{' '}
              {new Date(t.createdAt).toLocaleString('en-IN')} · age {formatAge(t.ageMinutes)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canAllocate && (
              <a
                href="#allocate"
                className="btn-royal inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold"
              >
                <Share2 className="h-4 w-4" /> Allocate partner
              </a>
            )}
            {canCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-line bg-canvas-card px-3.5 text-xs font-bold text-signalRed-700 transition hover:bg-signalRed-50"
              >
                <Ban className="h-4 w-4" /> Cancel request
              </button>
            )}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {[
            {
              icon: UserRound,
              label: 'Customer',
              value: t.customer.fullName,
              sub: t.customer.companyName ?? (t.customer.accountType === 'BUSINESS' ? 'Business' : 'Individual'),
            },
            {
              icon: MapPin,
              label: 'Site',
              value: t.site.city,
              sub: `PIN ${t.site.pincode}`,
              href: mapsUrl,
            },
            {
              icon: CalendarDays,
              label: 'Preferred visit',
              value: new Date(`${t.preferredDate}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
              sub: PREFERRED_SLOT_LABELS[t.preferredSlot].split(' (')[0],
            },
            {
              icon: Building2,
              label: 'Partner',
              value: t.allocation?.partnerName ?? 'Not assigned yet',
              sub: t.allocation ? `Tier ${t.allocation.tier}` : canAllocate ? 'Pick one below' : '',
              muted: !t.allocation,
              href: t.allocation ? `/partners/${t.allocation.partnerId}` : canAllocate ? '#allocate' : undefined,
            },
            {
              icon: ShieldCheck,
              label: 'Engineer',
              value: t.engineer?.fullName ?? 'Not assigned yet',
              sub: t.engineer ? t.engineer.anexEngineerId : t.allocation ? 'Partner will assign' : '',
              muted: !t.engineer,
              href: t.engineer ? `/engineers?view=${t.engineer.id}` : undefined,
            },
            {
              icon: ImageIcon,
              label: 'Photos',
              value: `${t.photos.length} from customer`,
              sub: t.photos.length ? 'See below' : 'None uploaded',
              muted: t.photos.length === 0,
              href: t.photos.length ? '#photos' : undefined,
            },
          ].map((f) => {
            const Icon = f.icon;
            const body = (
              <>
                <dt className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-ink-400">
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {f.label}
                </dt>
                <dd className={`mt-1 truncate text-[13px] font-bold ${f.muted ? 'text-ink-400' : 'text-ink-950'}`} title={f.value}>
                  {f.value}
                </dd>
                {f.sub && <dd className="truncate text-[11px] text-ink-500">{f.sub}</dd>}
              </>
            );
            const cls = 'block min-w-0 rounded-xl bg-canvas-well px-3 py-2.5';
            return f.href ? (
              <a
                key={f.label}
                href={f.href}
                {...(f.href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}
                className={`${cls} transition hover:ring-1 hover:ring-navy-900/20`}
              >
                {body}
              </a>
            ) : (
              <div key={f.label} className={cls}>
                {body}
              </div>
            );
          })}
        </dl>
        {t.cancelReason && (
          <p className="mt-3 rounded-xl bg-canvas-muted p-3 text-xs text-ink-700">
            <b className="text-ink-950">Cancel reason:</b> {t.cancelReason}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-7">
          {canAllocate && <AllocationPanel t={t} />}
          {canReallocate && <ReallocateSection t={t} />}
          <FieldVisitCard t={t} canOverride={canOverride} />
          <QuotesSection quotes={t.quotes} />
          <RatingSection rating={t.rating} closeReason={t.closeReason} />
          <ComplaintsSection ticketId={t.id} complaints={t.complaints} canManage={canManageComplaints} />

          {/* Problem */}
          <section className="at-card rounded-2xl p-5">
            <h2 className="text-sm font-bold text-ink-950">Problem reported</h2>
            <p className="mt-2 whitespace-pre-line break-words text-sm text-ink-950">
              {t.description}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-bold">
              <span
                className={
                  t.priorityAnswers.systemDown
                    ? 'chip-red rounded-full px-2.5 py-1'
                    : 'rounded-full bg-canvas-muted px-2.5 py-1 text-ink-500'
                }
              >
                System down: {t.priorityAnswers.systemDown ? 'Yes' : 'No'}
              </span>
              <span
                className={
                  t.priorityAnswers.securityRisk
                    ? 'chip-red rounded-full px-2.5 py-1'
                    : 'rounded-full bg-canvas-muted px-2.5 py-1 text-ink-500'
                }
              >
                Security risk: {t.priorityAnswers.securityRisk ? 'Yes' : 'No'}
              </span>
              <span className="chip-navy rounded-full px-2.5 py-1">
                Devices affected: {t.priorityAnswers.affectedDevices}
              </span>
            </div>
            <div className="mt-4 flex items-center gap-2 text-xs text-ink-700">
              <CalendarDays className="h-4 w-4 text-ink-400" aria-hidden="true" />
              Preferred visit:{' '}
              <b className="text-ink-950">
                {new Date(`${t.preferredDate}T00:00:00`).toLocaleDateString('en-IN', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                })}{' '}
                · {PREFERRED_SLOT_LABELS[t.preferredSlot]}
              </b>
            </div>
            {t.photos.length > 0 && (
              <div id="photos" className="mt-4 scroll-mt-24">
                <h3 className="text-xs font-bold text-ink-900">Photos ({t.photos.length})</h3>
                <div className="mt-2 flex flex-wrap gap-2.5">
                  {t.photos.map((p) => (
                    <Thumb key={p.id} ticketId={t.id} photoId={p.id} name={p.fileName} />
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Timeline */}
          <section className="at-card rounded-2xl p-5">
            <h2 className="text-sm font-bold text-ink-950">Timeline</h2>
            <ol className="relative mt-4 space-y-4 pl-6">
              <span
                aria-hidden="true"
                className="absolute bottom-2 left-[7px] top-2 w-px bg-line"
              />
              {[...t.timeline].reverse().map((e) => (
                <li key={e.id} className="relative">
                  <span
                    aria-hidden="true"
                    className="absolute -left-6 top-1 h-[15px] w-[15px] rounded-full bg-navy-700 ring-4 ring-navy-50"
                  />
                  <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-ink-950">
                    {e.toStatus
                      ? statusLabel(e.toStatus)
                      : eventLabel(e.eventType)}
                    {!e.visibleToCustomer && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-canvas-muted px-2 py-0.5 text-[10px] font-bold text-ink-500">
                        <EyeOff className="h-3 w-3" /> Internal
                      </span>
                    )}
                  </div>
                  {e.note && (
                    <p className="mt-0.5 whitespace-pre-line text-xs text-ink-700">{e.note}</p>
                  )}
                  <div className="mt-0.5 text-[11px] text-ink-500">
                    {new Date(e.at).toLocaleString('en-IN')} ·{' '}
                    {e.actorName ?? e.actorType.toLowerCase()}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="space-y-5 xl:col-span-5">
          <AllocatedPartnerCard t={t} />

          {/* Customer */}
          <section className="at-card rounded-2xl p-5">
            <h2 className="text-sm font-bold text-ink-950">Customer</h2>
            <div className="mt-3 space-y-2 text-xs text-ink-700">
              <div className="flex items-center gap-2">
                {t.customer.accountType === 'BUSINESS' ? (
                  <Building2 className="h-4 w-4 text-ink-400" aria-hidden="true" />
                ) : (
                  <UserRound className="h-4 w-4 text-ink-400" aria-hidden="true" />
                )}
                <b className="text-ink-950">{t.customer.fullName}</b>
                {t.customer.companyName && <span>· {t.customer.companyName}</span>}
              </div>
              {t.customer.phone && (
                <a
                  href={`tel:${t.customer.phone}`}
                  className="flex items-center gap-2 font-mono text-navy-700 hover:underline"
                >
                  <Phone className="h-4 w-4 text-ink-400" aria-hidden="true" /> {t.customer.phone}
                </a>
              )}
              {t.customer.email && (
                <a
                  href={`mailto:${t.customer.email}`}
                  className="flex items-center gap-2 text-navy-700 hover:underline"
                >
                  <Mail className="h-4 w-4 text-ink-400" aria-hidden="true" /> {t.customer.email}
                </a>
              )}
            </div>
          </section>

          {/* Site */}
          <section className="at-card rounded-2xl p-5">
            <h2 className="text-sm font-bold text-ink-950">Site · {t.site.label}</h2>
            <p className="mt-2 text-xs text-ink-700">
              {t.site.addressLine}
              {t.site.landmark ? `, near ${t.site.landmark}` : ''}
              <br />
              {t.site.city}
              {t.site.district && t.site.district !== t.site.city
                ? `, ${t.site.district}`
                : ''}, {t.site.state} <span className="font-mono">{t.site.pincode}</span>
            </p>
            <a
              href={mapsUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1 font-mono text-[11px] text-navy-700 hover:underline"
            >
              <MapPin className="h-3.5 w-3.5" /> {t.site.latitude.toFixed(5)},{' '}
              {t.site.longitude.toFixed(5)}
            </a>
            {t.site.contacts.length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-line pt-3 text-xs">
                {t.site.contacts.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-x-1.5">
                    <b className="text-ink-950">{c.name}</b>
                    {c.designation && <span className="text-ink-500">· {c.designation}</span>}
                    <a href={`tel:${c.phone}`} className="font-mono text-navy-700 hover:underline">
                      {c.phone}
                    </a>
                    {c.isPrimary && (
                      <span className="chip-teal rounded-full px-1.5 py-0.5 text-[9px] font-bold">
                        PRIMARY
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {t.device && (
              <div className="mt-3 flex items-start gap-2 border-t border-line pt-3 text-xs text-ink-700">
                <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
                <div>
                  <b className="text-ink-950">
                    {t.device.deviceType.name}
                    {t.device.quantity > 1 ? ` × ${t.device.quantity}` : ''}
                  </b>
                  <div>
                    {[
                      t.device.brand?.name,
                      t.device.model,
                      t.device.serialNo ? `S/N ${t.device.serialNo}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  {t.device.warrantyTill && (
                    <div className="text-ink-500">Warranty till {t.device.warrantyTill}</div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Rate card */}
          <section className="at-card rounded-2xl p-5">
            <h2 className="text-sm font-bold text-ink-950">Rate card accepted</h2>
            <p className="mt-0.5 text-[11px] text-ink-500">
              {new Date(t.rateCardAcceptedAt).toLocaleString('en-IN')}
            </p>
            {t.rateCard.length === 0 ? (
              <p className="mt-2 text-xs text-ink-500">
                No published rates for this product line at booking time.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-line text-xs">
                {t.rateCard.map((r) => (
                  <li key={r.code} className="flex items-center justify-between gap-3 py-2">
                    <span className="text-ink-950">{r.name}</span>
                    <span className="whitespace-nowrap">
                      <b className="tabular-nums text-ink-950">{formatRupees(r.pricePaise)}</b>{' '}
                      <span className="text-ink-500">{RATE_CARD_UNIT_LABELS[r.unit]}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function Thumb({ ticketId, photoId, name }: { ticketId: string; photoId: string; name: string }) {
  const url = useAdminTicketPhotoUrl(ticketId, photoId);
  if (!url.data) {
    return (
      <div className="flex h-20 w-20 items-center justify-center rounded-xl bg-canvas-muted text-ink-400">
        {url.isError ? (
          <ImageIcon className="h-5 w-5" aria-label="Photo unavailable" />
        ) : (
          <Loader2 className="h-4 w-4 animate-spin" />
        )}
      </div>
    );
  }
  return (
    <a
      href={url.data}
      target="_blank"
      rel="noreferrer"
      title={`Open ${name}`}
      className="block h-20 w-20 overflow-hidden rounded-xl border border-line"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url.data} alt={name} className="h-full w-full object-cover" />
    </a>
  );
}

/** Phase 4c: what happened on site, and the audited completion override. */
function FieldVisitCard({ t, canOverride }: { t: AdminTicketDetail; canOverride: boolean }) {
  const [open, setOpen] = useState(false);
  const f = t.field;
  const hasVisit =
    f.reachedAt || f.workPhotos.length > 0 || f.hold || f.workNotes || f.completionOtpSentAt || f.completedAt;
  if (!hasVisit) return null;
  const before = f.workPhotos.filter((p) => p.stage === 'BEFORE');
  const after = f.workPhotos.filter((p) => p.stage === 'AFTER');
  return (
    <section className="at-card rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-sm font-bold text-ink-950">Field visit</h2>
        {canOverride && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-line bg-canvas-card px-3 text-xs font-bold text-navy-700 transition hover:bg-navy-50"
          >
            <ShieldCheck className="h-4 w-4" /> Complete without OTP
          </button>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
        {f.reachedAt && (
          <div>
            <dt className="font-bold text-ink-500">GPS check-in</dt>
            <dd className="mt-0.5 text-ink-950">
              {new Date(f.reachedAt).toLocaleString('en-IN')}
              {f.reachedDistanceM !== null && <span className="text-ink-500"> · {f.reachedDistanceM} m from pin</span>}
            </dd>
          </div>
        )}
        {f.completionOtpSentAt && (
          <div>
            <dt className="font-bold text-ink-500">Completion OTP</dt>
            <dd className="mt-0.5 text-ink-950">
              Sent {new Date(f.completionOtpSentAt).toLocaleString('en-IN')} ·{' '}
              <span className={f.completionOtpAttempts >= COMPLETION_OTP_MAX_ATTEMPTS ? 'font-bold text-signalRed-700' : ''}>
                {f.completionOtpAttempts}/{COMPLETION_OTP_MAX_ATTEMPTS} wrong attempts
              </span>
            </dd>
          </div>
        )}
        {f.hold && (
          <div className="sm:col-span-2">
            <dt className="font-bold text-ink-500">On hold</dt>
            <dd className="mt-0.5 text-ink-950">
              {HOLD_REASON_LABELS[f.hold.reason]}
              {f.hold.note ? ` — ${f.hold.note}` : ''}
            </dd>
          </div>
        )}
        {f.workNotes && (
          <div className="sm:col-span-2">
            <dt className="font-bold text-ink-500">Engineer&apos;s work notes</dt>
            <dd className="mt-0.5 whitespace-pre-line text-ink-950">{f.workNotes}</dd>
          </div>
        )}
        {f.completedAt && (
          <div className="sm:col-span-2">
            <dt className="font-bold text-ink-500">Completed</dt>
            <dd className="mt-0.5 text-ink-950">
              {new Date(f.completedAt).toLocaleString('en-IN')}
              {f.completionOverrideReason ? (
                <span className="text-ink-700"> · override by AnexSECURE: {f.completionOverrideReason}</span>
              ) : (
                <span className="text-ink-500"> · customer OTP</span>
              )}
            </dd>
          </div>
        )}
      </dl>
      {[
        { label: 'Before', list: before },
        { label: 'After', list: after },
      ].map(
        (g) =>
          g.list.length > 0 && (
            <div key={g.label} className="mt-4">
              <h3 className="text-xs font-bold text-ink-900">
                {g.label} photos ({g.list.length})
              </h3>
              <div className="mt-2 flex flex-wrap gap-2.5">
                {g.list.map((p) => (
                  <Thumb key={p.id} ticketId={t.id} photoId={p.id} name={p.fileName} />
                ))}
              </div>
            </div>
          ),
      )}
      {open && <OverrideDialog ticketId={t.id} onClose={() => setOpen(false)} />}
    </section>
  );
}

function OverrideDialog({ ticketId, onClose }: { ticketId: string; onClose: () => void }) {
  const override = useCompleteOverride(ticketId);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = adminCompletionOverrideSchema.safeParse({ reason });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Reason required');
      return;
    }
    setError(null);
    const done = await override.mutateAsync(parsed.data).catch(() => null);
    if (done) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="override-title">
      <div className="absolute inset-0 bg-scrim/55 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <form onSubmit={submit} className="at-card relative z-10 w-full max-w-md space-y-4 rounded-2xl p-5" noValidate>
        <div>
          <h2 id="override-title" className="text-base font-bold text-ink-950">
            Complete without the customer&apos;s OTP?
          </h2>
          <p className="mt-0.5 text-xs text-ink-500">
            Use only after confirming with the customer (e.g. a recorded call). Your name and reason go to the audit log.
          </p>
        </div>
        <label className="block text-xs font-bold text-ink-900">
          Reason
          <textarea placeholder="e.g. Customer confirmed on a recorded call at 4:10 PM"
            autoFocus
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={Boolean(error)}
            className="mt-1.5 w-full resize-none rounded-xl border border-line bg-canvas-muted px-3 py-2 text-sm font-normal text-ink-950 focus:border-navy-500 focus:outline-none"
          />
        </label>
        {(error || override.isError) && (
          <p className="text-[11px] font-semibold text-signalRed-700">{error ?? override.error?.message}</p>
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
            disabled={override.isPending}
            className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
          >
            {override.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Mark completed
          </button>
        </div>
      </form>
    </div>
  );
}

function CancelDialog({ ticketId, onClose }: { ticketId: string; onClose: () => void }) {
  const cancel = useAdminCancelTicket(ticketId);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = cancelTicketSchema.safeParse({ reason });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Reason required');
      return;
    }
    setError(null);
    const done = await cancel.mutateAsync(parsed.data).catch(() => null);
    if (done) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-title"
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
          <h2 id="cancel-title" className="text-base font-bold text-ink-950">
            Cancel this request?
          </h2>
          <p className="mt-0.5 text-xs text-ink-500">
            The customer is notified and sees the reason in their timeline.
          </p>
        </div>
        <label className="block text-xs font-bold text-ink-900">
          Reason
          <textarea placeholder="e.g. Customer asked to cancel on the phone"
            autoFocus
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={Boolean(error)}
            className="mt-1.5 w-full resize-none rounded-xl border border-line bg-canvas-muted px-3 py-2 text-sm font-normal text-ink-950 focus:border-navy-500 focus:outline-none"
          />
        </label>
        {(error || cancel.isError) && (
          <p className="text-[11px] font-semibold text-signalRed-700">
            {error ?? cancel.error?.message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-line px-4 py-2 text-xs font-bold text-ink-700 hover:bg-canvas-muted"
          >
            Keep
          </button>
          <button
            type="submit"
            disabled={cancel.isPending}
            className="btn-red inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
          >
            {cancel.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Cancel request
          </button>
        </div>
      </form>
    </div>
  );
}
