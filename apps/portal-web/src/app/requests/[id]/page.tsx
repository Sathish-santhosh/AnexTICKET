'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Ban,
  CalendarDays,
  Check,
  CheckCircle2,
  HardDrive,
  ImageIcon,
  MapPin,
  UserRoundCheck,
  X,
} from 'lucide-react';
import {
  cancelTicketSchema,
  formatRupees,
  PREFERRED_SLOT_LABELS,
  RATE_CARD_UNIT_LABELS,
  type CustomerTicketDetail,
  type TicketStatus,
} from '@anexticket/shared';
import { QuoteCards, RatingCard } from '@/components/close-cards';
import { CompletionCard } from '@/components/completion-card';
import { ComplaintCard } from '@/components/complaint-card';
import { PhotoPicker } from '@/components/photo-picker';
import { PortalShell } from '@/components/portal-shell';
import {
  ErrorNote,
  Field,
  formatDate,
  Modal,
  PriorityChip,
  ProductIcon,
  Spinner,
  StatusChip,
} from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';
import { fetchTicketPhotoUrl, useCancelTicket, useMyTicket, useUploadTicketPhotos } from '@/lib/customer-api';

/** Customer-facing progress stages and the statuses each one covers. */
const STAGES: Array<{ label: string; statuses: TicketStatus[] }> = [
  { label: 'Received', statuses: ['CREATED'] },
  { label: 'Under review', statuses: ['ADMIN_TRIAGE', 'REOPENED'] },
  { label: 'Engineer assigned', statuses: ['ALLOCATED', 'ENGINEER_ASSIGNED'] },
  { label: 'On the way', statuses: ['ON_THE_WAY', 'REACHED'] },
  { label: 'Work in progress', statuses: ['IN_PROGRESS', 'ON_HOLD'] },
  { label: 'Completed', statuses: ['PENDING_CONFIRMATION', 'COMPLETED', 'CLOSED'] },
];

function stageIndex(status: TicketStatus): number {
  return Math.max(0, STAGES.findIndex((s) => s.statuses.includes(status)));
}

export default function RequestDetailPage() {
  return (
    <PortalShell>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-3xl" />}>
        <RequestDetail />
      </Suspense>
    </PortalShell>
  );
}

function RequestDetail() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const ticket = useMyTicket(id);
  const [showCreated, setShowCreated] = useState(params.get('created') === '1');
  const photoErrors = Number(params.get('photoErrors') ?? 0);
  const [cancelOpen, setCancelOpen] = useState(false);

  if (ticket.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 w-full rounded-3xl" />
        <Skeleton className="h-72 w-full rounded-3xl" />
      </div>
    );
  }
  if (ticket.isError) {
    return (
      <div className="space-y-3">
        <BackLink />
        <ErrorNote
          message={ticket.error.message.includes('not found') ? 'This request was not found in your account.' : ticket.error.message}
        />
      </div>
    );
  }

  const t = ticket.data;
  const cancelled = t.status === 'CANCELLED';
  const current = stageIndex(t.status);

  return (
    <div className="space-y-5">
      <BackLink />

      {showCreated && (
        <div role="status" className="flex items-start gap-3 rounded-2xl bg-tealBrand-50 p-4 ring-1 ring-tealBrand-100">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-tealBrand-700" aria-hidden="true" />
          <div className="min-w-0 flex-1 text-sm">
            <b className="text-ink-950">Request raised — reference {t.ticketNo}</b>
            <p className="mt-0.5 text-xs text-ink-700">
              The AnexSECURE team will review it shortly. You will get updates here, by SMS and by email.
              {photoErrors > 0 && (
                <span className="mt-1 block font-semibold text-signalRed-700">
                  {photoErrors} photo{photoErrors === 1 ? '' : 's'} could not be uploaded — you can add them below.
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowCreated(false);
              router.replace(`/requests/${t.id}`);
            }}
            className="rounded-lg p-1 text-ink-500 hover:bg-white/60"
            aria-label="Dismiss"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Header */}
      <section className="glass-panel p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <ProductIcon line={t.productLine} />
            <div className="min-w-0">
              <div className="font-mono text-xs font-semibold text-ink-500">{t.ticketNo}</div>
              <h1 className="text-xl font-bold tracking-tight text-ink-950 sm:text-2xl">{t.issueName}</h1>
              <div className="mt-0.5 text-xs text-ink-500">
                {t.productName} · raised {formatDate(t.createdAt, true)}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <StatusChip status={t.status} />
                <PriorityChip priority={t.priority} />
              </div>
            </div>
          </div>
          {t.canCancel && (
            <button
              type="button"
              onClick={() => setCancelOpen(true)}
              className="btn-outline shrink-0 self-start !text-signalRed-700 hover:!border-signalRed-100"
            >
              <Ban className="h-4 w-4" /> Cancel request
            </button>
          )}
        </div>

        {/* Progress */}
        {cancelled ? (
          <div className="mt-5 rounded-2xl bg-canvas-muted p-4 text-sm text-ink-700">
            <b className="text-ink-950">This request was cancelled.</b> Raise a new request any time if you still need help.
          </div>
        ) : (
          <div className="mt-6">
            <p className="text-sm font-semibold text-ink-950" aria-live="polite">
              {t.statusLabel}
            </p>
            <ol className="mt-4 grid grid-cols-6 gap-1" aria-label="Request progress">
              {STAGES.map((s, i) => {
                const done = i < current || (i === current && ['COMPLETED', 'CLOSED'].includes(t.status));
                const active = i === current && !done;
                return (
                  <li key={s.label} className="min-w-0">
                    <span
                      className={`block h-2 rounded-full ${done ? 'bg-tealBrand' : active ? 'animate-pulse bg-navy-700' : 'bg-line'}`}
                      aria-hidden="true"
                    />
                    <span
                      className={`mt-1.5 hidden truncate text-[11px] font-semibold md:block ${
                        active ? 'text-ink-950' : done ? 'text-tealBrand-700' : 'text-ink-400'
                      }`}
                    >
                      {s.label}
                    </span>
                    <span className="sr-only">
                      {s.label}: {done ? 'done' : active ? 'current step' : 'upcoming'}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </section>

      <QuoteCards ticket={t} />
      <CompletionCard ticket={t} />
      <RatingCard ticket={t} />
      <ComplaintCard ticket={t} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Timeline */}
        <section className="glass-panel p-5 sm:p-6 lg:col-span-7" aria-labelledby="timeline-title">
          <h2 id="timeline-title" className="text-base font-bold text-ink-950">
            Updates
          </h2>
          <ol className="relative mt-4 space-y-5 pl-6">
            <span aria-hidden="true" className="absolute bottom-2 left-[7px] top-2 w-px bg-line" />
            {[...t.timeline].reverse().map((e, i) => (
              <li key={e.id} className="relative">
                <span
                  aria-hidden="true"
                  className={`absolute -left-6 top-1 flex h-[15px] w-[15px] items-center justify-center rounded-full ring-4 ${
                    i === 0 ? 'bg-navy-700 ring-navy-50' : 'bg-tealBrand ring-tealBrand-50'
                  }`}
                >
                  {i !== 0 && <Check className="h-2.5 w-2.5 text-white" />}
                </span>
                <div className="text-sm font-semibold text-ink-950">{e.label}</div>
                {e.note && <p className="mt-0.5 whitespace-pre-line text-xs text-ink-700">{e.note}</p>}
                <time dateTime={e.at} className="mt-0.5 block text-[11px] text-ink-500">
                  {formatDate(e.at, true)}
                </time>
              </li>
            ))}
          </ol>
        </section>

        <div className="space-y-5 lg:col-span-5">
          {/* Engineer */}
          <section className="glass-panel p-5">
            <h2 className="text-base font-bold text-ink-950">Your engineer</h2>
            {t.engineer ? (
              <div className="mt-3 flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-navy-50 text-navy-900">
                  <UserRoundCheck className="h-5 w-5" />
                </span>
                <div>
                  <div className="text-sm font-bold text-ink-950">{t.engineer.firstName}</div>
                  <div className="font-mono text-[11px] text-ink-500">AnexSECURE ID {t.engineer.anexEngineerId}</div>
                </div>
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-ink-500">
                {cancelled
                  ? 'No engineer was assigned.'
                  : 'A certified AnexSECURE engineer is assigned after review. You will see their name and ID here.'}
              </p>
            )}
          </section>

          {/* Details */}
          <section className="glass-panel p-5">
            <h2 className="text-base font-bold text-ink-950">Details</h2>
            <dl className="mt-3 space-y-3 text-xs">
              <DetailRow icon={MapPin} label="Site">
                <b className="text-ink-950">{t.site.label}</b>
                <br />
                {t.site.addressLine}, {t.site.city} {t.site.pincode}
              </DetailRow>
              {t.device && (
                <DetailRow icon={HardDrive} label="Device">
                  {t.device.name}
                </DetailRow>
              )}
              <DetailRow icon={CalendarDays} label="Preferred visit">
                {formatDate(t.preferredDate)} · {PREFERRED_SLOT_LABELS[t.preferredSlot]}
              </DetailRow>
            </dl>
            <div className="mt-4 rounded-2xl bg-canvas-muted p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-ink-500">Problem</div>
              <p className="mt-1 whitespace-pre-line break-words text-sm text-ink-950">{t.description}</p>
              <ul className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-semibold text-ink-700">
                <li className="rounded-full bg-canvas-card px-2.5 py-1 ring-1 ring-line">
                  System down: {t.priorityAnswers.systemDown ? 'Yes' : 'No'}
                </li>
                <li className="rounded-full bg-canvas-card px-2.5 py-1 ring-1 ring-line">
                  Security risk: {t.priorityAnswers.securityRisk ? 'Yes' : 'No'}
                </li>
                <li className="rounded-full bg-canvas-card px-2.5 py-1 ring-1 ring-line">
                  Devices affected: {t.priorityAnswers.affectedDevices}
                </li>
              </ul>
            </div>
          </section>

          <PhotosSection ticket={t} />
          <WorkPhotosSection ticket={t} />

          {t.rateCard.length > 0 && (
            <section className="glass-panel p-5">
              <h2 className="text-base font-bold text-ink-950">Rate card you accepted</h2>
              <ul className="mt-3 divide-y divide-line text-xs">
                {t.rateCard.map((r) => (
                  <li key={r.code} className="flex items-center justify-between gap-3 py-2">
                    <span className="font-semibold text-ink-950">{r.name}</span>
                    <span className="whitespace-nowrap">
                      <b className="tabular-nums text-ink-950">{formatRupees(r.pricePaise)}</b>{' '}
                      <span className="text-ink-500">{RATE_CARD_UNIT_LABELS[r.unit]}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      {cancelOpen && <CancelModal ticketId={t.id} onClose={() => setCancelOpen(false)} />}
    </div>
  );
}

function BackLink() {
  return (
    <Link href="/requests" className="inline-flex items-center gap-1 text-xs font-bold text-navy-700 hover:underline">
      <ArrowLeft className="h-3.5 w-3.5" /> My requests
    </Link>
  );
}

function DetailRow({
  icon: Icon,
  label,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-2.5">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
      <div className="min-w-0">
        <dt className="text-[11px] font-bold uppercase tracking-wide text-ink-500">{label}</dt>
        <dd className="mt-0.5 text-ink-700">{children}</dd>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Photos: signed thumbnails + add more while under review
   --------------------------------------------------------------------------- */

function PhotoThumb({ ticketId, photoId, name }: { ticketId: string; photoId: string; name: string }) {
  const url = useQuery({
    // Outside the ['…','tickets'] prefix: ticket invalidations must not refetch every signed URL.
    queryKey: ['photo-url', 'customer', ticketId, photoId],
    queryFn: () => fetchTicketPhotoUrl(ticketId, photoId),
    staleTime: 4 * 60_000, // signed URLs are short-lived
    refetchOnWindowFocus: true, // renew an expired URL when the user comes back to the tab
  });
  if (!url.data) {
    return (
      <div className="flex h-20 w-20 items-center justify-center rounded-xl bg-canvas-muted text-ink-400">
        {url.isError ? <ImageIcon className="h-5 w-5" aria-label="Photo unavailable" /> : <Spinner />}
      </div>
    );
  }
  return (
    <a
      href={url.data}
      target="_blank"
      rel="noreferrer"
      className="block h-20 w-20 overflow-hidden rounded-xl border border-line focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-500"
      title={`Open ${name}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url.data} alt={name} className="h-full w-full object-cover" />
    </a>
  );
}

function PhotosSection({ ticket }: { ticket: CustomerTicketDetail }) {
  const [files, setFiles] = useState<File[]>([]);
  const upload = useUploadTicketPhotos(ticket.id, (done) => setFiles((prev) => prev.filter((f) => f !== done)));

  if (ticket.photos.length === 0 && !ticket.canAddPhotos) return null;
  return (
    <section className="glass-panel p-5">
      <h2 className="text-base font-bold text-ink-950">Photos</h2>
      {ticket.photos.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2.5">
          {ticket.photos.map((p) => (
            <PhotoThumb key={p.id} ticketId={ticket.id} photoId={p.id} name={p.fileName} />
          ))}
        </div>
      )}
      {ticket.canAddPhotos && (
        <div className="mt-3">
          <PhotoPicker files={files} onChange={setFiles} existingCount={ticket.photos.length} disabled={upload.isPending} />
          {upload.isError && (
            <div className="mt-2">
              <ErrorNote message={upload.error.message} />
            </div>
          )}
          {files.length > 0 && (
            <button
              type="button"
              disabled={upload.isPending}
              onClick={() => upload.mutate(files, { onSuccess: () => setFiles([]) })}
              className="btn-royal mt-3"
            >
              {upload.isPending && <Spinner />} Upload {files.length} photo{files.length === 1 ? '' : 's'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** The engineer's before / after photos (Phase 4c). */
function WorkPhotosSection({ ticket }: { ticket: CustomerTicketDetail }) {
  if (ticket.workPhotos.length === 0) return null;
  return (
    <section className="glass-panel p-5">
      <h2 className="text-base font-bold text-ink-950">Engineer&apos;s photos</h2>
      {(['BEFORE', 'AFTER'] as const).map((stage) => {
        const list = ticket.workPhotos.filter((p) => p.stage === stage);
        if (list.length === 0) return null;
        return (
          <div key={stage} className="mt-3">
            <div className="text-[11px] font-bold uppercase tracking-wide text-ink-500">
              {stage === 'BEFORE' ? 'Before the work' : 'After the work'}
            </div>
            <div className="mt-2 flex flex-wrap gap-2.5">
              {list.map((p) => (
                <PhotoThumb key={p.id} ticketId={ticket.id} photoId={p.id} name={p.fileName} />
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/* ---------------------------------------------------------------------------
   Cancel
   --------------------------------------------------------------------------- */

function CancelModal({ ticketId, onClose }: { ticketId: string; onClose: () => void }) {
  const cancel = useCancelTicket(ticketId);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = cancelTicketSchema.safeParse({ reason });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Tell us why');
      return;
    }
    setError(null);
    const done = await cancel.mutateAsync(parsed.data).catch(() => null);
    if (done) onClose();
  };

  return (
    <Modal open onClose={onClose} title="Cancel this request?" description="You can raise a new request any time.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Reason" required error={error} hint="e.g. The problem fixed itself, or raised by mistake">
          {(p) => (
            <textarea placeholder="e.g. The problem fixed itself" {...p} rows={3} maxLength={500} className="input-light resize-none" value={reason} onChange={(e) => setReason(e.target.value)} />
          )}
        </Field>
        {cancel.isError && <ErrorNote message={cancel.error.message} />}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn-outline">
            Keep request
          </button>
          <button
            type="submit"
            disabled={cancel.isPending}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-brandRed px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-95 disabled:opacity-60"
          >
            {cancel.isPending && <Spinner />} Cancel request
          </button>
        </div>
      </form>
    </Modal>
  );
}
