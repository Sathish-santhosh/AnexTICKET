'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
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
  type AssignableEngineer,
  type PartnerTicketDetail,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { PriorityBadge, PRODUCT_LABEL, StatusBadge, formatAge } from '@/components/ticket-ui';
import { useAuth } from '@/lib/auth-context';
import {
  useAssignEngineer,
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
    <AdminShell>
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
      </section>
    );
  }
  if (!t.canAssignEngineer) return null;
  return <AssignEngineerForm t={t} />;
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
