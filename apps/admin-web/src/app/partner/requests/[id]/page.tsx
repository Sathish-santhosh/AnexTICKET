'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowLeftRight,
  Undo2,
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
        <h1 className="mt-1.5 text-xl font-bold text-ink-950 sm:text-2xl">{t.issueName}</h1>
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
              <div className="mt-4 flex flex-wrap gap-2.5">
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
  const [engineerId, setEngineerId] = useState(skilled[0]?.id ?? '');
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
            {t.assignableEngineers.map((e) => (
              <EngineerOption key={e.id} e={e} checked={engineerId === e.id} onChange={() => setEngineerId(e.id)} />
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

function AssignEngineerForm({ t }: { t: PartnerTicketDetail }) {
  const assign = useAssignEngineer(t.id);
  const skilled = t.assignableEngineers.filter((e) => e.hasSkill);
  const [engineerId, setEngineerId] = useState<string>(skilled[0]?.id ?? '');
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
      className="at-card rounded-2xl border-l-4 border-l-brandRed p-5"
      aria-labelledby="assign-title"
    >
      <h2 id="assign-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
        <Wrench className="h-4 w-4 text-navy-700" aria-hidden="true" /> Assign an engineer
      </h2>
      <p className="mt-0.5 text-[11px] text-ink-500">
        Only AnexSECURE-verified engineers with {PRODUCT_LABEL[t.productLine]} skill can take this
        request.
      </p>
      {t.assignableEngineers.length === 0 ? (
        <p className="mt-3 rounded-xl bg-canvas-muted p-3 text-xs text-ink-700">
          You have no verified engineers yet. Add engineers on the{' '}
          <Link href="/partner" className="font-bold text-navy-700 hover:underline">
            Partner Desk
          </Link>{' '}
          and wait for AnexSECURE verification.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-3 space-y-3" noValidate>
          <fieldset className="space-y-2">
            <legend className="sr-only">Engineer</legend>
            {t.assignableEngineers.map((e) => (
              <EngineerOption
                key={e.id}
                e={e}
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

function EngineerOption({
  e,
  checked,
  onChange,
}: {
  e: AssignableEngineer;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label
      className={`flex items-center gap-3 rounded-xl border p-3 text-xs ${
        e.hasSkill
          ? 'cursor-pointer border-line hover:bg-canvas-muted'
          : 'cursor-not-allowed border-dashed border-line opacity-60'
      } ${checked ? 'border-navy-500 bg-navy-50' : ''}`}
    >
      <input
        type="radio"
        name="engineer"
        value={e.id}
        checked={checked}
        disabled={!e.hasSkill}
        onChange={onChange}
        className="h-4 w-4 accent-navy-700"
      />
      <div className="min-w-0 flex-1">
        <b className="text-ink-950">{e.fullName}</b>{' '}
        <span className="font-mono text-ink-500">{e.anexEngineerId}</span>
        <div className="text-[11px] text-ink-500">
          {e.hasSkill
            ? `${e.activeJobs} active job${e.activeJobs === 1 ? '' : 's'}`
            : 'No skill for this product line'}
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
