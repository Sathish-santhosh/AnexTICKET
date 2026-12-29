'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowLeftRight,
  Undo2,
  Car,
  Clock3,
  Star,
  UserRound,
  CalendarDays,
  HardDrive,
  ImageIcon,
  Loader2,
  MapPin,
  MessageSquareText,
  Phone,
  UserRoundCheck,
  Wrench,
} from 'lucide-react';
import {
  PREFERRED_SLOT_LABELS,
  assignEngineerSchema,
  estimateTravelMinutes,
  formatTravelMinutes,
  changeEngineerSchema,
  returnToAdminSchema,
  type AssignableEngineer,
  type PartnerTicketDetail,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import {
  PriorityBadge,
  PRODUCT_LABEL,
  QuotesSection,
  RatingSection,
  SlaBadge,
  StatusBadge,
  formatAge,
} from '@/components/ticket-ui';
import { PartnerComplaintFlag } from '@/components/complaints-ui';
import { useAuth } from '@/lib/auth-context';
import {
  useAssignEngineer,
  useChangeEngineer,
  useReturnToAdmin,
  useLivePartnerTickets,
  usePartnerTicketPhotoUrl,
  usePartnerTicketQuery,
} from '@/lib/partner-ticket-hooks';

export default function PartnerRequestDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(
    user && user.userType === 'PARTNER_USER' && hasPermission('ticket:assign_engineer'),
  );
  const ticket = usePartnerTicketQuery(id, canRead);
  useLivePartnerTickets(canRead);

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <Link
          href="/partner/requests"
          className="inline-flex items-center gap-1 text-xs font-bold text-navy-700 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Service requests
        </Link>
        {user && !canRead && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Your role cannot view service requests (needs ticket:assign_engineer).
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
        {ticket.data && <Detail t={ticket.data} />}
      </div>
    </AdminShell>
  );
}

function Detail({ t }: { t: PartnerTicketDetail }) {
  const mapsUrl = `https://www.openstreetmap.org/?mlat=${t.site.latitude}&mlon=${t.site.longitude}#map=17/${t.site.latitude}/${t.site.longitude}`;
  return (
    <>
      <section className="at-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-bold text-navy-700">{t.ticketNo}</span>
          <StatusBadge status={t.status} label={t.statusLabel} />
          <PriorityBadge priority={t.priority} />
          <SlaBadge sla={t.sla} />
          {t.disputed && <PartnerComplaintFlag />}
        </div>
        <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <h1 className="text-xl font-bold text-ink-950 sm:text-2xl">{t.issueName}</h1>
          {t.canAssignEngineer && t.assignableEngineers.length > 0 && (
            <a href="#assign" className="btn-royal inline-flex min-h-[38px] shrink-0 items-center gap-1.5 self-start rounded-xl px-3.5 text-xs font-bold">
              <Wrench className="h-4 w-4" /> Assign engineer
            </a>
          )}
        </div>
        <p className="mt-0.5 text-xs text-ink-500">
          {PRODUCT_LABEL[t.productLine]}
          {t.allocatedAt && (
            <>
              {' '}
              · allocated by AnexSECURE {new Date(t.allocatedAt).toLocaleString('en-IN')}
              {t.minutesSinceAllocation !== null && ` (${formatAge(t.minutesSinceAllocation)} ago)`}
            </>
          )}
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {(
            [
              {
                icon: UserRound,
                label: 'Customer',
                value: t.customer.fullName,
                sub: t.customer.companyName ?? 'Individual',
                href: t.customer.phone ? `tel:${t.customer.phone}` : undefined,
              },
              { icon: MapPin, label: 'Site', value: t.site.city, sub: `PIN ${t.site.pincode} · open map`, href: mapsUrl },
              {
                icon: CalendarDays,
                label: 'Preferred visit',
                value: new Date(`${t.preferredDate}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
                sub: PREFERRED_SLOT_LABELS[t.preferredSlot].split(' (')[0],
              },
              {
                icon: UserRoundCheck,
                label: 'Engineer',
                value: t.engineer?.fullName ?? 'Not assigned yet',
                sub: t.engineer ? t.engineer.anexEngineerId : t.canAssignEngineer ? 'Pick one below' : '',
                muted: !t.engineer,
                href: t.engineer ? `/partner/engineers?view=${t.engineer.id}` : t.canAssignEngineer ? '#assign' : undefined,
              },
              {
                icon: ImageIcon,
                label: 'Photos',
                value: `${t.photos.length} from customer`,
                sub: t.field.workPhotos.length ? `${t.field.workPhotos.length} from the visit` : t.photos.length ? 'See below' : 'None uploaded',
                muted: t.photos.length + t.field.workPhotos.length === 0,
                href: t.photos.length ? '#photos' : undefined,
              },
              {
                icon: Clock3,
                label: 'With you for',
                value: t.minutesSinceAllocation !== null ? formatAge(t.minutesSinceAllocation) : '-',
                sub: t.sla.stageLabel ?? (t.allocatedAt ? new Date(t.allocatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''),
              },
            ] as Array<{ icon: typeof UserRound; label: string; value: string; sub?: string; muted?: boolean; href?: string }>
          ).map((f) => {
            const body = (
              <>
                <dt className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-ink-400">
                  <f.icon className="h-3.5 w-3.5" aria-hidden="true" /> {f.label}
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
        {t.allocationNote && (
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-canvas-muted p-3 text-xs text-ink-700">
            <MessageSquareText
              className="mt-0.5 h-4 w-4 shrink-0 text-ink-400"
              aria-hidden="true"
            />
            <span>
              <b className="text-ink-950">Note from AnexSECURE:</b> {t.allocationNote}
            </span>
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-7">
          <EngineerSection t={t} />
          <FieldVisitSection t={t} />
          <QuotesSection quotes={t.quotes} />
          <RatingSection rating={t.rating} />

          <section className="at-card rounded-2xl p-5">
            <h2 className="text-sm font-bold text-ink-950">Problem reported</h2>
            <p className="mt-2 whitespace-pre-line break-words text-sm text-ink-950">
              {t.description}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-bold">
              {t.priorityAnswers.systemDown && (
                <span className="chip-red rounded-full px-2.5 py-1">System down</span>
              )}
              {t.priorityAnswers.securityRisk && (
                <span className="chip-red rounded-full px-2.5 py-1">Security risk</span>
              )}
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
              <div id="photos" className="mt-4 flex scroll-mt-24 flex-wrap gap-2.5">
                {t.photos.map((p) => (
                  <Thumb key={p.id} ticketId={t.id} photoId={p.id} name={p.fileName} />
                ))}
              </div>
            )}
          </section>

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
                  <div className="text-[13px] font-semibold text-ink-950">{e.label}</div>
                  {e.note && (
                    <p className="mt-0.5 whitespace-pre-line text-xs text-ink-700">{e.note}</p>
                  )}
                  <div className="mt-0.5 text-[11px] text-ink-500">
                    {new Date(e.at).toLocaleString('en-IN')}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="space-y-5 xl:col-span-5">
          <section className="at-card rounded-2xl p-5">
            <h2 className="text-sm font-bold text-ink-950">Customer</h2>
            <div className="mt-3 space-y-2 text-xs text-ink-700">
              <div>
                <b className="text-ink-950">{t.customer.fullName}</b>
                {t.customer.companyName && <span> · {t.customer.companyName}</span>}
              </div>
              {t.customer.phone && (
                <a
                  href={`tel:${t.customer.phone}`}
                  className="flex items-center gap-2 font-mono text-navy-700 hover:underline"
                >
                  <Phone className="h-4 w-4 text-ink-400" aria-hidden="true" /> {t.customer.phone}
                </a>
              )}
              <p className="text-[11px] text-ink-500">
                Introduce yourselves as the AnexSECURE service team. Do not share your company
                details with the customer.
              </p>
            </div>
          </section>

          <section className="at-card rounded-2xl p-5">
            <h2 className="text-sm font-bold text-ink-950">Site · {t.site.label}</h2>
            <p className="mt-2 text-xs text-ink-700">
              {t.site.addressLine}
              {t.site.landmark ? `, near ${t.site.landmark}` : ''}
              <br />
              {t.site.city}, {t.site.state} <span className="font-mono">{t.site.pincode}</span>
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
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function EngineerSection({ t }: { t: PartnerTicketDetail }) {
  if (t.engineer) {
    return (
      <section className="at-card rounded-2xl p-5" aria-labelledby="eng-title">
        <h2 id="eng-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
          <UserRoundCheck className="h-4 w-4 text-tealBrand-600" aria-hidden="true" /> Engineer
        </h2>
        <div className="mt-2 text-xs text-ink-700">
          <b className="text-ink-950">{t.engineer.fullName}</b> ·{' '}
          <span className="font-mono">{t.engineer.anexEngineerId}</span> ·{' '}
          <a href={`tel:${t.engineer.phone}`} className="font-mono text-navy-700 hover:underline">
            {t.engineer.phone}
          </a>
        </div>
        <p className="mt-2 text-[11px] text-ink-500">
          The customer sees only the engineer’s first name and AnexSECURE ID.
        </p>
        <HandOverActions t={t} />
      </section>
    );
  }
  if (!t.canAssignEngineer) return null;
  return <AssignEngineerForm t={t} />;
}

/** Phase 4e: change engineer / return to AnexSECURE. */
function HandOverActions({ t }: { t: PartnerTicketDetail }) {
  const [dialog, setDialog] = useState<'change' | 'return' | null>(null);
  const onSite = t.status === 'REACHED' || t.status === 'IN_PROGRESS';
  if (!t.canChangeEngineer && !t.canReturnToAdmin && !onSite) return null;
  return (
    <div className="mt-3 border-t border-line pt-3">
      {onSite && (
        <p className="text-[11px] text-ink-500">To change the engineer while they are on site, ask them to put the job on hold first.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {t.canChangeEngineer && (
          <button
            type="button"
            onClick={() => setDialog('change')}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-line px-3 text-xs font-bold text-navy-700 hover:bg-navy-50"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" /> Change engineer
          </button>
        )}
        {t.canReturnToAdmin && (
          <button
            type="button"
            onClick={() => setDialog('return')}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-line px-3 text-xs font-bold text-ink-700 hover:bg-canvas-muted"
          >
            <Undo2 className="h-3.5 w-3.5" /> Return to AnexSECURE
          </button>
        )}
      </div>
      {dialog === 'change' && <ChangeEngineerDialog t={t} onClose={() => setDialog(null)} />}
      {dialog === 'return' && <ReturnDialog t={t} onClose={() => setDialog(null)} />}
    </div>
  );
}

function DialogFrame({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-scrim/55 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div className="at-card relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl p-5">{children}</div>
    </div>
  );
}

const textareaClass =
  'mt-1.5 w-full resize-none rounded-xl border border-line bg-canvas-muted px-3 py-2 text-sm font-normal text-ink-950 focus:border-navy-500 focus:outline-none';

function ChangeEngineerDialog({ t, onClose }: { t: PartnerTicketDetail; onClose: () => void }) {
  const change = useChangeEngineer(t.id);
  const skilled = t.assignableEngineers.filter((e) => e.hasSkill);
  const bestId = useMemo(() => bestEngineerId(t.assignableEngineers), [t.assignableEngineers]);
  const sorted = useMemo(() => sortEngineers(t.assignableEngineers, 'best', bestId), [t.assignableEngineers, bestId]);
  const [engineerId, setEngineerId] = useState(bestId);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = changeEngineerSchema.safeParse({ engineerId, reason, expectedVersion: t.version });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form');
      return;
    }
    setError(null);
    const done = await change.mutateAsync(parsed.data).catch(() => null);
    if (done) onClose();
  };

  return (
    <DialogFrame title="Change engineer" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div>
          <h2 className="text-base font-bold text-ink-950">Change engineer for {t.ticketNo}</h2>
          <p className="mt-0.5 text-xs text-ink-500">
            {t.engineer?.fullName} loses the job. The new engineer starts from “assigned” and checks in by GPS again;
            photos stay with the request and a pending quote is withdrawn.
          </p>
        </div>
        {skilled.length === 0 ? (
          <p className="rounded-xl bg-canvas-muted p-3 text-xs text-ink-700">No other verified engineer with this skill.</p>
        ) : (
          <fieldset className="space-y-2">
            <legend className="text-xs font-bold text-ink-900">New engineer</legend>
            {sorted.map((e) => (
              <EngineerOption key={e.id} e={e} best={e.id === bestId} checked={engineerId === e.id} onChange={() => setEngineerId(e.id)} />
            ))}
          </fieldset>
        )}
        <label className="block text-xs font-bold text-ink-900">
          Reason <span className="font-normal text-ink-500">(AnexSECURE sees it; the customer does not)</span>
          <textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Ravi is unwell today" className={textareaClass} />
        </label>
        {(error || change.isError) && (
          <p className="text-[11px] font-semibold text-signalRed-700" role="alert">
            {error ?? change.error?.message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-line px-4 py-2 text-xs font-bold text-ink-700 hover:bg-canvas-muted">
            Back
          </button>
          <button
            type="submit"
            disabled={change.isPending || !engineerId}
            className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-50"
          >
            {change.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Change engineer
          </button>
        </div>
      </form>
    </DialogFrame>
  );
}

function ReturnDialog({ t, onClose }: { t: PartnerTicketDetail; onClose: () => void }) {
  const ret = useReturnToAdmin(t.id);
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = returnToAdminSchema.safeParse({ reason, expectedVersion: t.version });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form');
      return;
    }
    setError(null);
    const done = await ret.mutateAsync(parsed.data).catch(() => null);
    if (done) router.replace('/partner/requests');
  };

  return (
    <DialogFrame title="Return to AnexSECURE" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div>
          <h2 className="text-base font-bold text-ink-950">Return {t.ticketNo} to AnexSECURE?</h2>
          <p className="mt-0.5 text-xs text-ink-500">
            AnexSECURE allocates it to another service desk. You will no longer see this request
            {t.engineer ? ' and your engineer loses the job' : ''}.
          </p>
        </div>
        <label className="block text-xs font-bold text-ink-900">
          Reason
          <textarea
            autoFocus
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. No engineer free in this area this week"
            className={textareaClass}
          />
        </label>
        {(error || ret.isError) && (
          <p className="text-[11px] font-semibold text-signalRed-700" role="alert">
            {error ?? ret.error?.message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-line px-4 py-2 text-xs font-bold text-ink-700 hover:bg-canvas-muted">
            Back
          </button>
          <button type="submit" disabled={ret.isPending} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold">
            {ret.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Return request
          </button>
        </div>
      </form>
    </DialogFrame>
  );
}

/** Phase 4c: what the engineer did on site. */
function FieldVisitSection({ t }: { t: PartnerTicketDetail }) {
  const f = t.field;
  if (!f.reachedAt && f.workPhotos.length === 0 && !f.hold && !f.workNotes && !f.completedAt) return null;
  const groups = [
    { label: 'Before', list: f.workPhotos.filter((p) => p.stage === 'BEFORE') },
    { label: 'After', list: f.workPhotos.filter((p) => p.stage === 'AFTER') },
  ];
  return (
    <section className="at-card rounded-2xl p-5">
      <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
        <Wrench className="h-4 w-4 text-tealBrand-600" aria-hidden="true" /> Field visit
      </h2>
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
        {f.completionOtpSentAt && !f.completedAt && (
          <div>
            <dt className="font-bold text-ink-500">Completion OTP</dt>
            <dd className="mt-0.5 text-ink-950">Sent {new Date(f.completionOtpSentAt).toLocaleString('en-IN')}</dd>
          </div>
        )}
        {f.hold && (
          <div className="sm:col-span-2">
            <dt className="font-bold text-ink-500">On hold</dt>
            <dd className="mt-0.5 text-ink-950">
              {f.hold.reasonLabel}
              {f.hold.note ? ` — ${f.hold.note}` : ''}
            </dd>
          </div>
        )}
        {f.workNotes && (
          <div className="sm:col-span-2">
            <dt className="font-bold text-ink-500">Work notes</dt>
            <dd className="mt-0.5 whitespace-pre-line text-ink-950">{f.workNotes}</dd>
          </div>
        )}
        {f.completedAt && (
          <div className="sm:col-span-2">
            <dt className="font-bold text-ink-500">Completed</dt>
            <dd className="mt-0.5 text-ink-950">
              {new Date(f.completedAt).toLocaleString('en-IN')} ·{' '}
              {f.confirmedBy === 'ADMIN_OVERRIDE' ? 'confirmed by AnexSECURE support' : 'customer OTP'}
            </dd>
          </div>
        )}
      </dl>
      {groups.map(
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
    </section>
  );
}

type EngineerSort = 'best' | 'distance' | 'load' | 'rating';

/** Best match: has the skill, then the fewest jobs in hand, then the nearest. */
function bestEngineerId(list: AssignableEngineer[]): string {
  const pool = list.filter((e) => e.hasSkill);
  pool.sort(
    (a, b) =>
      a.activeJobs - b.activeJobs ||
      (a.distanceKm ?? Number.MAX_SAFE_INTEGER) - (b.distanceKm ?? Number.MAX_SAFE_INTEGER) ||
      (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0),
  );
  return pool[0]?.id ?? '';
}

function sortEngineers(list: AssignableEngineer[], sort: EngineerSort, bestId: string): AssignableEngineer[] {
  const far = Number.MAX_SAFE_INTEGER;
  const by =
    sort === 'distance'
      ? (a: AssignableEngineer, b: AssignableEngineer) => (a.distanceKm ?? far) - (b.distanceKm ?? far) || a.activeJobs - b.activeJobs
      : sort === 'load'
        ? (a: AssignableEngineer, b: AssignableEngineer) => a.activeJobs - b.activeJobs || (a.distanceKm ?? far) - (b.distanceKm ?? far)
        : sort === 'rating'
          ? (a: AssignableEngineer, b: AssignableEngineer) => (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0) || b.completedTotal - a.completedTotal
          : (a: AssignableEngineer, b: AssignableEngineer) =>
              Number(b.id === bestId) - Number(a.id === bestId) || a.activeJobs - b.activeJobs || (a.distanceKm ?? far) - (b.distanceKm ?? far);
  // engineers with the skill always come first
  return [...list].sort((a, b) => Number(b.hasSkill) - Number(a.hasSkill) || by(a, b));
}

function SortSelect({ value, onChange }: { value: EngineerSort; onChange: (v: EngineerSort) => void }) {
  return (
    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ink-500">
      Sort
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as EngineerSort)}
        aria-label="Sort engineers"
        className="rounded-lg border border-line bg-canvas-card px-2 py-1 text-[11px] font-bold text-ink-950"
      >
        <option value="best">Best match first</option>
        <option value="distance">Nearest first</option>
        <option value="load">Least busy first</option>
        <option value="rating">Best rated first</option>
      </select>
    </label>
  );
}

function AssignEngineerForm({ t }: { t: PartnerTicketDetail }) {
  const assign = useAssignEngineer(t.id);
  const bestId = useMemo(() => bestEngineerId(t.assignableEngineers), [t.assignableEngineers]);
  const [sort, setSort] = useState<EngineerSort>('best');
  const sorted = useMemo(() => sortEngineers(t.assignableEngineers, sort, bestId), [t.assignableEngineers, sort, bestId]);
  const [engineerId, setEngineerId] = useState<string>(bestId);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = assignEngineerSchema.safeParse({ engineerId, expectedVersion: t.version });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Choose an engineer');
      return;
    }
    setError(null);
    await assign.mutateAsync(parsed.data).catch(() => null);
  };

  return (
    <section
      id="assign"
      className="at-card scroll-mt-24 rounded-2xl border-l-4 border-l-brandRed p-5"
      aria-labelledby="assign-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="assign-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
            <Wrench className="h-4 w-4 text-navy-700" aria-hidden="true" /> Assign an engineer
          </h2>
          <p className="mt-0.5 text-[11px] text-ink-500">
            Only verified engineers with {PRODUCT_LABEL[t.productLine]} skill can take this request. Distance and drive
            time are estimates.
          </p>
        </div>
        {t.assignableEngineers.length > 1 && <SortSelect value={sort} onChange={setSort} />}
      </div>
      {t.sla.stageLabel && t.sla.minutesLeft !== null && (
        <p
          className={`mt-3 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
            t.sla.breached ? 'bg-signalRed-50 text-signalRed-700' : 'bg-canvas-well text-ink-700'
          }`}
        >
          <Clock3 className="h-3.5 w-3.5" />
          {t.sla.stageLabel}:{' '}
          {t.sla.breached ? `late by ${formatTravelMinutes(Math.abs(t.sla.minutesLeft))}` : `${formatTravelMinutes(t.sla.minutesLeft)} left`}
        </p>
      )}
      {t.assignableEngineers.length === 0 ? (
        <p className="mt-3 rounded-xl bg-canvas-muted p-3 text-xs text-ink-700">
          You have no verified engineers yet. Add engineers on the{' '}
          <Link href="/partner/engineers" className="font-bold text-navy-700 hover:underline">
            Engineers page
          </Link>{' '}
          and verify them there.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-3 space-y-3" noValidate>
          <fieldset className="space-y-2">
            <legend className="sr-only">Engineer</legend>
            {sorted.map((e) => (
              <EngineerOption
                key={e.id}
                e={e}
                best={e.id === bestId}
                slaMinutesLeft={t.sla.breached ? null : t.sla.minutesLeft}
                checked={engineerId === e.id}
                onChange={() => setEngineerId(e.id)}
              />
            ))}
          </fieldset>
          {(error || assign.isError) && (
            <p className="text-[11px] font-semibold text-signalRed-700" role="alert">
              {error ?? assign.error?.message}
            </p>
          )}
          <button
            type="submit"
            disabled={assign.isPending || !engineerId}
            className="btn-royal inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold disabled:opacity-50"
          >
            {assign.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Assign engineer
          </button>
        </form>
      )}
      <HandOverActions t={t} />
    </section>
  );
}

const FROM_LABEL: Record<NonNullable<AssignableEngineer['distanceFrom']>, string> = {
  CURRENT_JOB: 'from their current job',
  HOME_AREA: 'from their home area',
  BASE: 'from your nearest coverage area',
};

function EngineerOption({
  e,
  checked,
  onChange,
  best = false,
  slaMinutesLeft = null,
}: {
  e: AssignableEngineer;
  checked: boolean;
  onChange: () => void;
  best?: boolean;
  slaMinutesLeft?: number | null;
}) {
  const travel = e.distanceKm !== null ? estimateTravelMinutes(e.distanceKm) : null;
  const tight = travel !== null && slaMinutesLeft !== null && travel > slaMinutesLeft;
  return (
    <label
      className={`flex items-start gap-3 rounded-xl border p-3 text-xs transition ${
        e.hasSkill ? 'cursor-pointer border-line hover:bg-canvas-muted' : 'cursor-not-allowed border-dashed border-line opacity-60'
      } ${checked ? 'border-navy-500 bg-navy-50' : ''} ${best && !checked ? 'ring-2 ring-tealBrand-600/15' : ''}`}
    >
      <input
        type="radio"
        name="engineer"
        value={e.id}
        checked={checked}
        disabled={!e.hasSkill}
        onChange={onChange}
        className="mt-0.5 h-4 w-4 accent-navy-700"
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <b className="text-ink-950">{e.fullName}</b>
          <span className="font-mono text-ink-500">{e.anexEngineerId}</span>
          {best && <span className="rounded-full bg-tealBrand-600 px-2 py-0.5 text-[10px] font-bold text-white">Best match</span>}
          {!e.hasSkill && <span className="rounded-full bg-canvas-muted px-2 py-0.5 text-[10px] font-bold text-ink-500">No skill for this product</span>}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-500">
          {e.distanceKm !== null ? (
            <span className="inline-flex items-center gap-1" title={e.distanceFrom ? `Straight-line distance ${FROM_LABEL[e.distanceFrom]}` : undefined}>
              <MapPin className="h-3 w-3" aria-hidden="true" />
              <b className="tabular-nums text-ink-900">{e.distanceKm} km</b>
              {e.distanceFrom && <span className="hidden sm:inline">{FROM_LABEL[e.distanceFrom]}</span>}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3 w-3" aria-hidden="true" /> Distance unknown
            </span>
          )}
          {travel !== null && (
            <span className={`inline-flex items-center gap-1 ${tight ? 'font-bold text-signalRed-700' : ''}`}>
              <Car className="h-3 w-3" aria-hidden="true" />
              <b className={`tabular-nums ${tight ? '' : 'text-ink-900'}`}>≈ {formatTravelMinutes(travel)}</b> drive
              {tight && ' (longer than the target time left)'}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <Wrench className="h-3 w-3" aria-hidden="true" />
            <b className={`tabular-nums ${e.activeJobs ? 'text-coral-600' : 'text-tealBrand-700'}`}>
              {e.activeJobs ? `${e.activeJobs} job${e.activeJobs === 1 ? '' : 's'} in hand` : 'Free now'}
            </b>
          </span>
          <span className="inline-flex items-center gap-1">
            <Star className="h-3 w-3" aria-hidden="true" />
            {e.ratingAvg !== null ? <b className="tabular-nums text-ink-900">{e.ratingAvg.toFixed(1)}</b> : 'No ratings'} · {e.completedTotal} done
          </span>
          {(e.city || e.experienceYears !== null) && (
            <span>
              {[e.city, e.experienceYears !== null ? `${e.experienceYears} yr experience` : null].filter(Boolean).join(' · ')}
            </span>
          )}
        </div>
      </div>
    </label>
  );
}

function Thumb({ ticketId, photoId, name }: { ticketId: string; photoId: string; name: string }) {
  const url = usePartnerTicketPhotoUrl(ticketId, photoId);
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
