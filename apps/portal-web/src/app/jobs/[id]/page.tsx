'use client';

import React, { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  Clock3,
  ImageIcon,
  KeyRound,
  LocateFixed,
  MapPin,
  Navigation,
  PauseCircle,
  Phone,
  PlayCircle,
  RefreshCw,
  Send,
  StickyNote,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  addJobNoteSchema,
  COMPLETION_OTP_DIGITS,
  distanceMeters,
  ENGINEER_STATUS_LABELS,
  HOLD_REASON_LABELS,
  HOLD_REASONS,
  holdJobSchema,
  JOB_NOTE_MAX,
  PREFERRED_SLOT_LABELS,
  REACH_MAX_ACCURACY_M,
  REACH_MAX_DISTANCE_M,
  submitCompletionSchema,
  TICKET_PHOTO_MAX_BYTES,
  TICKET_PHOTO_MIME_TYPES,
  WORK_PHOTO_MAX_PER_STAGE,
  type EngineerJobDetail,
  type HoldReason,
  type OfflineActionType,
  type WorkPhotoStage,
} from '@anexticket/shared';
import { EngineerQuotes } from '@/components/engineer-quote';
import { PortalShell } from '@/components/portal-shell';
import {
  ErrorNote,
  Field,
  formatDate,
  Modal,
  PriorityChip,
  ProductIcon,
  SlaChip,
  Spinner,
  StatusChip,
} from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';
import { useAuth } from '@/lib/auth-context';
import {
  engineerKeys,
  fetchJobPhotoUrl,
  getCurrentFix,
  isRetryable,
  uploadWorkPhoto,
  useConfirmOtp,
  useResendOtp,
} from '@/lib/engineer-api';
import { dismissRejected, syncOutbox, useFieldActions, useJobView, type JobView } from '@/lib/offline-sync';
import type { QueuedAction } from '@/lib/offline-outbox';

const ACCEPT = TICKET_PHOTO_MIME_TYPES.join(',');

type FieldActions = ReturnType<typeof useFieldActions>;

const QUEUED_LABELS: Record<OfflineActionType, string> = {
  START_TRAVEL: 'Start travel',
  MARK_REACHED: 'Check in at site',
  START_WORK: 'Start work',
  HOLD: 'Put on hold',
  RESUME: 'Resume',
  SUBMIT_COMPLETION: 'Finish work',
  ADD_NOTE: 'Work note',
  ADD_PHOTO: 'Photo',
};

function mapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

export default function JobDetailPage() {
  return (
    <PortalShell customerOnly={false} engineerOnly>
      <JobDetail />
    </PortalShell>
  );
}

function JobDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { view, isLoading, error, noSignalNoCopy } = useJobView(id, Boolean(user && user.userType === 'ENGINEER'));
  const fa = useFieldActions(view);

  if (!view && (noSignalNoCopy || error)) {
    return (
      <div className="space-y-3">
        <BackLink />
        <ErrorNote
          message={
            noSignalNoCopy
              ? 'No signal, and this job was not opened on this phone before. Open it once with signal to use it offline.'
              : error!.message.includes('not found')
                ? 'This job is not assigned to you. Your service desk may have moved it to another engineer.'
                : error!.message
          }
        />
      </div>
    );
  }
  if (!view || isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full rounded-3xl" />
        <Skeleton className="h-56 w-full rounded-3xl" />
      </div>
    );
  }

  const j = view.job;
  // Quotes need the customer's answer: online only
  const quoteJob = fa.online ? j : { ...j, actions: j.actions.filter((a) => a !== 'CREATE_QUOTE' && a !== 'WITHDRAW_QUOTE') };
  return (
    <div className="space-y-5">
      <BackLink />
      <SyncBanner view={view} online={fa.online} />

      <section className="glass-panel p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <ProductIcon line={j.productLine} />
          <div className="min-w-0">
            <div className="font-mono text-xs font-semibold text-ink-500">{j.ticketNo}</div>
            <h1 className="text-xl font-bold tracking-tight text-ink-950 sm:text-2xl">{j.issueName}</h1>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <StatusChip status={j.status} label={ENGINEER_STATUS_LABELS[j.status]} />
              <PriorityChip priority={j.priority} />
              <SlaChip sla={j.sla} />
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <NextStep job={j} view={view} fa={fa} />
          <EngineerQuotes job={quoteJob} />
          <NoteCard job={j} fa={fa} />
          <WorkPhotos job={j} view={view} />
          <Timeline job={j} />
        </div>
        <div className="space-y-5 lg:col-span-5">
          <SiteCard job={j} />
          <ProblemCard job={j} />
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Phase 4f: offline state, waiting updates, refused updates
   --------------------------------------------------------------------------- */

function SyncBanner({ view, online }: { view: JobView; online: boolean }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [syncing, setSyncing] = useState(false);
  const waiting = view.pending.length;
  if (online && waiting === 0 && view.rejected.length === 0 && view.source === 'live') return null;

  const syncNow = async () => {
    if (!user) return;
    setSyncing(true);
    try {
      await syncOutbox(user.id, qc);
      void qc.invalidateQueries({ queryKey: engineerKeys.job(view.job.id) });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-2" role="status" aria-live="polite">
      {(!online || waiting > 0 || view.source === 'cached') && (
        <div
          className={`flex flex-col gap-2 rounded-2xl p-3.5 text-sm ring-1 sm:flex-row sm:items-center sm:justify-between ${
            online ? 'bg-navy-50 ring-navy-100' : 'bg-brandOrange-50 ring-brandOrange/20'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {online ? (
              <Wifi className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
            ) : (
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-brandOrange" aria-hidden="true" />
            )}
            <div className="text-ink-700">
              <b className="text-ink-950">
                {online ? (waiting > 0 ? 'Back online — syncing your updates' : 'Showing the saved copy') : 'You are offline'}
              </b>
              <p className="text-xs">
                {waiting > 0
                  ? `${waiting} update${waiting === 1 ? '' : 's'} saved on this phone, sent in order when there is signal.`
                  : 'Your updates are saved on this phone and sent automatically when you are back online.'}
                {view.source === 'cached' && view.savedAt ? ` Job details as of ${formatDate(view.savedAt, true)}.` : ''}
              </p>
            </div>
          </div>
          {online && waiting > 0 && (
            <button type="button" onClick={syncNow} disabled={syncing} className="btn-outline min-h-[40px] shrink-0 justify-center !bg-canvas-card">
              {syncing ? <Spinner /> : <RefreshCw className="h-4 w-4" />} Sync now
            </button>
          )}
        </div>
      )}
      {view.rejected.map((a) => (
        <RejectedItem key={a.id} action={a} />
      ))}
    </div>
  );
}

function RejectedItem({ action }: { action: QueuedAction }) {
  const kept =
    action.type === 'ADD_PHOTO'
      ? 'The photo is still on this phone.'
      : action.type === 'HOLD' || action.type === 'SUBMIT_COMPLETION'
        ? 'Your note was kept on the job.'
        : null;
  return (
    <div className="flex items-start justify-between gap-3 rounded-2xl bg-brandRed-50 p-3.5 text-sm ring-1 ring-brandRed/20">
      <div className="text-ink-700">
        <b className="text-ink-950">Not applied: {QUEUED_LABELS[action.type]}</b>
        <p className="text-xs">{action.error?.message ?? 'The server refused this update.'}</p>
        <p className="mt-0.5 text-[11px] text-ink-500">
          Done {formatDate(action.clientAt, true)}. {kept} Tell your service desk if this needs follow-up.
        </p>
      </div>
      <button
        type="button"
        onClick={() => void dismissRejected(action.id)}
        className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-bold text-ink-700 hover:bg-canvas-card"
        aria-label={`Dismiss ${QUEUED_LABELS[action.type]}`}
      >
        <X className="h-3.5 w-3.5" /> Dismiss
      </button>
    </div>
  );
}

function NoteCard({ job, fa }: { job: EngineerJobDetail; fa: FieldActions }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  if (job.status === 'CANCELLED') return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = addJobNoteSchema.safeParse({ note });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Write a short note');
      return;
    }
    setError(null);
    const r = await fa.perform('ADD_NOTE', { note: parsed.data.note });
    if (r) {
      setNote('');
      setSaved(r.queued ? 'Saved on this phone; it syncs when you are back online.' : 'Note added.');
    }
  };

  return (
    <section className="glass-panel p-5" aria-labelledby="job-note-title">
      <h2 id="job-note-title" className="flex items-center gap-2 text-base font-bold text-ink-950">
        <StickyNote className="h-4 w-4 text-ink-500" aria-hidden="true" /> Work note
      </h2>
      <p className="mt-1 text-xs text-ink-500">For you and your desk (parts used, readings, what to check next). Not shown to the customer.</p>
      <form onSubmit={submit} className="mt-3 space-y-2" noValidate>
        <Field label="Note" error={error}>
          {(p) => (
            <textarea placeholder="e.g. Replaced 2 BNC connectors; DVR disk at 80%"
              {...p}
              rows={2}
              maxLength={JOB_NOTE_MAX}
              className="input-light resize-none"
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setSaved(null);
              }}
            />
          )}
        </Field>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={fa.busy || note.trim().length === 0} className="btn-outline min-h-[44px] justify-center">
            {fa.busy ? <Spinner /> : <StickyNote className="h-4 w-4" />} Save note
          </button>
          {saved && <span className="text-xs font-semibold text-tealBrand-700">{saved}</span>}
        </div>
      </form>
    </section>
  );
}

function BackLink() {
  return (
    <Link href="/jobs" className="inline-flex items-center gap-1 text-xs font-bold text-navy-700 hover:underline">
      <ArrowLeft className="h-3.5 w-3.5" /> My jobs
    </Link>
  );
}

/* ---------------------------------------------------------------------------
   Next step: one primary action per status
   --------------------------------------------------------------------------- */

function NextStep({ job, view, fa }: { job: EngineerJobDetail; view: JobView; fa: FieldActions }) {
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [holdOpen, setHoldOpen] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const has = (a: EngineerJobDetail['actions'][number]) => job.actions.includes(a);
  const queued = (stage: WorkPhotoStage) => view.pendingPhotos.filter((p) => p.stage === stage).length;
  const before = job.workPhotos.filter((p) => p.stage === 'BEFORE').length + queued('BEFORE');
  const after = job.workPhotos.filter((p) => p.stage === 'AFTER').length + queued('AFTER');
  const step = (type: 'START_TRAVEL' | 'START_WORK' | 'RESUME') => void fa.perform(type, {});

  const checkIn = async () => {
    setGpsError(null);
    setLocating(true);
    try {
      const fix = await getCurrentFix();
      if (!fa.online) {
        // GPS works without signal: check here so a bad fix is not queued; the server checks again on sync
        if (fix.accuracyM > REACH_MAX_ACCURACY_M) {
          throw new Error(`Location is too rough (±${fix.accuracyM} m). Step outside or turn on precise location and retry.`);
        }
        const d = Math.round(distanceMeters(fix, job.site));
        if (d > REACH_MAX_DISTANCE_M) {
          throw new Error(`You are ${d} m from the site. Check in within ${REACH_MAX_DISTANCE_M} m of the site pin.`);
        }
      }
      await fa.perform('MARK_REACHED', fix);
    } catch (e) {
      setGpsError((e as Error).message);
    } finally {
      setLocating(false);
    }
  };

  const error = fa.error ?? gpsError;
  const busy = fa.busy;

  return (
    <section className="glass-panel p-5 sm:p-6" aria-labelledby="next-step-title">
      <h2 id="next-step-title" className="text-base font-bold text-ink-950">
        {job.status === 'COMPLETED' || job.status === 'CLOSED'
          ? 'Job completed'
          : job.status === 'CANCELLED'
            ? 'Job cancelled'
            : 'Next step'}
      </h2>

      <div className="mt-3 space-y-3">
        {has('START_TRAVEL') && (
          <>
            <p className="text-sm text-ink-700">
              Leaving for the site? Tell the customer you are on the way. Visit slot:{' '}
              <b className="text-ink-950">
                {formatDate(job.preferredDate)} · {PREFERRED_SLOT_LABELS[job.preferredSlot]}
              </b>
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={busy}
                onClick={() => step('START_TRAVEL')}
                className="btn-royal min-h-[48px] justify-center"
              >
                {busy ? <Spinner /> : <Navigation className="h-4 w-4" />} Start travel
              </button>
              <a href={mapsUrl(job.site.latitude, job.site.longitude)} target="_blank" rel="noreferrer" className="btn-outline min-h-[48px] justify-center">
                <MapPin className="h-4 w-4" /> Directions
              </a>
            </div>
          </>
        )}

        {has('MARK_REACHED') && (
          <>
            <p className="text-sm text-ink-700">
              At the site? Check in with your phone&apos;s GPS. You must be within{' '}
              <b className="text-ink-950">{REACH_MAX_DISTANCE_M} m</b> of the site pin.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" disabled={locating} onClick={checkIn} className="btn-royal min-h-[48px] justify-center">
                {locating ? <Spinner /> : <LocateFixed className="h-4 w-4" />}
                {locating ? 'Getting your location…' : "I've reached — check in"}
              </button>
              <a href={mapsUrl(job.site.latitude, job.site.longitude)} target="_blank" rel="noreferrer" className="btn-outline min-h-[48px] justify-center">
                <MapPin className="h-4 w-4" /> Directions
              </a>
            </div>
          </>
        )}

        {job.status === 'REACHED' && (
          <>
            <p className="text-sm text-ink-700">
              Checked in{job.reachedDistanceM !== null ? ` (${job.reachedDistanceM} m from the pin)` : ''}. Take at least one{' '}
              <b className="text-ink-950">before</b> photo of the problem, then start work.
            </p>
            <PhotoCapture job={job} stage="BEFORE" count={before} queued={queued('BEFORE')} fa={fa} />
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={!has('START_WORK') || busy}
                onClick={() => step('START_WORK')}
                className="btn-royal min-h-[48px] justify-center"
                title={has('START_WORK') ? undefined : 'Add a before photo first'}
              >
                {busy ? <Spinner /> : <PlayCircle className="h-4 w-4" />} Start work
              </button>
              <button type="button" onClick={() => setHoldOpen(true)} className="btn-outline min-h-[48px] justify-center">
                <PauseCircle className="h-4 w-4" /> Put on hold
              </button>
            </div>
          </>
        )}

        {job.status === 'IN_PROGRESS' && (
          <>
            <p className="text-sm text-ink-700">
              When the work is done, take at least one <b className="text-ink-950">after</b> photo, then finish. The customer gets a
              completion code by SMS.
            </p>
            <PhotoCapture job={job} stage="AFTER" count={after} queued={queued('AFTER')} fa={fa} />
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={!has('SUBMIT_COMPLETION')}
                onClick={() => setFinishOpen(true)}
                className="btn-royal min-h-[48px] justify-center"
                title={
                  has('SUBMIT_COMPLETION')
                    ? undefined
                    : has('WITHDRAW_QUOTE')
                      ? 'Wait for the customer to answer your quote'
                      : 'Add an after photo first'
                }
              >
                <CheckCircle2 className="h-4 w-4" /> Finish work
              </button>
              <button type="button" onClick={() => setHoldOpen(true)} className="btn-outline min-h-[48px] justify-center">
                <PauseCircle className="h-4 w-4" /> Put on hold
              </button>
            </div>
          </>
        )}

        {job.status === 'ON_HOLD' && (
          <>
            {job.hold && (
              <div className="rounded-2xl bg-brandOrange-50 p-3.5 text-sm ring-1 ring-brandOrange/20">
                <b className="text-ink-950">{job.hold.reasonLabel}</b>
                {job.hold.note && <p className="mt-0.5 text-xs text-ink-700">{job.hold.note}</p>}
              </div>
            )}
            <p className="text-sm text-ink-700">Ready for the follow-up visit? Resume, then check in again at the site.</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => step('RESUME')}
              className="btn-royal min-h-[48px] w-full justify-center sm:w-auto"
            >
              {busy ? <Spinner /> : <PlayCircle className="h-4 w-4" />} Resume — I&apos;m on the way
            </button>
          </>
        )}

        {job.status === 'PENDING_CONFIRMATION' &&
          (view.pending.some((a) => a.type === 'SUBMIT_COMPLETION') ? (
            <p className="rounded-2xl bg-navy-50 p-3.5 text-sm text-ink-700 ring-1 ring-navy-100">
              Finish saved on this phone. The customer gets the completion code as soon as it syncs; then enter the code here.
            </p>
          ) : (
            <OtpEntry job={job} online={fa.online} />
          ))}

        {(job.status === 'COMPLETED' || job.status === 'CLOSED') && (
          <div className="flex items-start gap-3 rounded-2xl bg-tealBrand-50 p-4 ring-1 ring-tealBrand-100">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-tealBrand-700" aria-hidden="true" />
            <p className="text-sm text-ink-700">
              The customer confirmed the work. Nothing more to do on this job.
              {job.rating && (
                <span className="mt-1 block font-semibold text-ink-950">
                  Customer rating: {'★'.repeat(job.rating.stars)}
                  {'☆'.repeat(5 - job.rating.stars)}
                </span>
              )}
            </p>
          </div>
        )}

        {job.status === 'CANCELLED' && (
          <p className="text-sm text-ink-700">AnexSECURE cancelled this request. Do not visit the site.</p>
        )}

        {error && <ErrorNote message={error} />}
      </div>

      {holdOpen && <HoldModal fa={fa} onClose={() => setHoldOpen(false)} />}
      {finishOpen && <FinishModal fa={fa} onClose={() => setFinishOpen(false)} />}
    </section>
  );
}

/* ---------------------------------------------------------------------------
   Camera / gallery capture for BEFORE / AFTER photos. Uploads right away when
   online; without signal (or if the upload drops) the photo stays on this
   phone and is uploaded in order when the job syncs.
   --------------------------------------------------------------------------- */

function PhotoCapture({
  job,
  stage,
  count,
  queued,
  fa,
}: {
  job: EngineerJobDetail;
  stage: WorkPhotoStage;
  count: number;
  queued: number;
  fa: FieldActions;
}) {
  const inputId = useId();
  const qc = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const room = WORK_PHOTO_MAX_PER_STAGE - count;

  const send = async (files: File[]) => {
    setUploading(true);
    try {
      // Anything already waiting for this job goes first, so these wait too
      if (!fa.online || queued > 0) {
        await fa.queuePhotos(stage, files);
        return;
      }
      for (let i = 0; i < files.length; i++) {
        try {
          const latest = await uploadWorkPhoto(job.id, stage, files[i]);
          qc.setQueryData(engineerKeys.job(job.id), latest);
        } catch (e) {
          if (!isRetryable(e)) throw e;
          await fa.queuePhotos(stage, files.slice(i));
          return;
        }
      }
      void qc.invalidateQueries({ queryKey: ['engineer', 'jobs', 'list'] });
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const onPick = (picked: File[]) => {
    const ok: File[] = [];
    let p: string | null = null;
    for (const f of picked) {
      if (!(TICKET_PHOTO_MIME_TYPES as readonly string[]).includes(f.type)) p = `${f.name}: only JPG, PNG or WebP`;
      else if (f.size > TICKET_PHOTO_MAX_BYTES) p = `${f.name}: must be 10 MB or smaller`;
      else if (ok.length >= room) p = `Up to ${WORK_PHOTO_MAX_PER_STAGE} ${stage.toLowerCase()} photos`;
      else ok.push(f);
    }
    setProblem(p);
    if (ok.length) void send(ok);
  };

  return (
    <div className="rounded-2xl bg-canvas-muted p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="text-xs font-bold text-ink-950">
          {stage === 'BEFORE' ? 'Before photos' : 'After photos'} <span className="font-semibold text-ink-500">({count})</span>
          {queued > 0 && (
            <span className="mt-0.5 block text-[11px] font-semibold text-ink-500">
              {queued} saved on this phone, uploads when synced
            </span>
          )}
        </div>
        {room > 0 && (
          <label
            htmlFor={inputId}
            className={`btn-outline min-h-[44px] cursor-pointer !bg-canvas-card ${uploading ? 'pointer-events-none opacity-60' : ''}`}
          >
            {uploading ? <Spinner /> : <Camera className="h-4 w-4" />}
            {uploading ? 'Saving…' : 'Take photo'}
            <input
              id={inputId}
              type="file"
              accept={ACCEPT}
              capture="environment"
              multiple
              className="sr-only"
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []);
                e.target.value = '';
                onPick(picked);
              }}
            />
          </label>
        )}
      </div>
      {problem && (
        <div className="mt-2">
          <ErrorNote message={problem} />
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Completion OTP (the customer reads the code from SMS on site)
   --------------------------------------------------------------------------- */

function OtpEntry({ job, online }: { job: EngineerJobDetail; online: boolean }) {
  const confirm = useConfirmOtp(job.id);
  const resend = useResendOtp(job.id);
  const [otp, setOtp] = useState('');
  const [wait, setWait] = useState(job.completionOtp?.resendInSeconds ?? 0);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => setWait(job.completionOtp?.resendInSeconds ?? 0), [job.completionOtp?.resendInSeconds]);
  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  const attemptsLeft = job.completionOtp?.attemptsLeft ?? 0;
  const valid = new RegExp(`^\\d{${COMPLETION_OTP_DIGITS}}$`).test(otp);

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-700">
        The customer got a {COMPLETION_OTP_DIGITS}-digit completion code by SMS. Ask them to check the work and read out the
        code, or to confirm it themselves in the AnexSECURE portal.
      </p>
      {job.workNotes && (
        <div className="rounded-2xl bg-canvas-muted p-3.5 text-xs text-ink-700">
          <div className="text-[11px] font-bold uppercase tracking-wide text-ink-500">Your work notes</div>
          <p className="mt-1 whitespace-pre-line">{job.workNotes}</p>
        </div>
      )}
      {!online && (
        <p className="rounded-2xl bg-brandOrange-50 p-3.5 text-xs text-ink-700 ring-1 ring-brandOrange/20">
          No signal: the code is checked online. Ask the customer to confirm in their AnexSECURE portal, or enter it here when you are
          back online.
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && online) confirm.mutate(otp, { onSettled: () => setOtp('') });
        }}
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        noValidate
      >
        <div className="flex-1">
          <Field
            label="Customer's completion code"
            hint={attemptsLeft > 0 ? `${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} left` : undefined}
          >
            {(p) => (
              <input
                {...p}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={COMPLETION_OTP_DIGITS}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                className="input-light min-h-[48px] font-mono text-lg tracking-[0.4em]"
                placeholder={'•'.repeat(COMPLETION_OTP_DIGITS)}
                disabled={attemptsLeft === 0}
              />
            )}
          </Field>
        </div>
        <button type="submit" disabled={!valid || !online || confirm.isPending || attemptsLeft === 0} className="btn-royal min-h-[48px] justify-center">
          {confirm.isPending ? <Spinner /> : <KeyRound className="h-4 w-4" />} Confirm
        </button>
      </form>
      {confirm.isError && <ErrorNote message={confirm.error.message} />}
      {attemptsLeft === 0 && (
        <ErrorNote message="Too many wrong codes. AnexSECURE support will confirm this job with the customer." />
      )}

      <div className="flex flex-wrap items-center gap-3 text-xs text-ink-500">
        <button
          type="button"
          disabled={!online || wait > 0 || resend.isPending || attemptsLeft === 0}
          onClick={() => resend.mutate(undefined, { onSuccess: (r) => setPreview(r.devPreviewOtp ?? null) })}
          className="inline-flex items-center gap-1.5 font-bold text-navy-700 hover:underline disabled:cursor-not-allowed disabled:text-ink-400 disabled:no-underline"
        >
          <Send className="h-3.5 w-3.5" /> {wait > 0 ? `Resend code in ${wait}s` : 'Resend code to customer'}
        </button>
        {job.completionOtp && <span>Valid till {formatDate(job.completionOtp.expiresAt, true)}</span>}
      </div>
      {resend.isError && <ErrorNote message={resend.error.message} />}
      {preview && <DevOtpNote otp={preview} />}
    </div>
  );
}

/** Local/dev only: the API returns the code so the flow can be tested without SMS. */
function DevOtpNote({ otp }: { otp: string }) {
  return (
    <p className="rounded-xl bg-navy-50 px-3 py-2 text-[11px] font-semibold text-navy-900">
      Dev preview (not shown in production): customer code <span className="font-mono">{otp}</span>
    </p>
  );
}

/* ---------------------------------------------------------------------------
   Modals
   --------------------------------------------------------------------------- */

function HoldModal({ fa, onClose }: { fa: FieldActions; onClose: () => void }) {
  const [reason, setReason] = useState<HoldReason>('PARTS_REQUIRED');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = holdJobSchema.safeParse({ reason, note });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form');
      return;
    }
    setError(null);
    const done = await fa.perform('HOLD', { reason: parsed.data.reason, note: parsed.data.note });
    if (done) onClose();
  };

  return (
    <Modal open onClose={onClose} title="Put this job on hold" description="The customer sees that a follow-up visit is planned.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <fieldset>
          <legend className="text-xs font-bold text-ink-900">Reason</legend>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {HOLD_REASONS.map((r) => (
              <label
                key={r}
                className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl px-3 text-sm ring-1 ${
                  reason === r ? 'bg-navy-50 font-semibold text-navy-900 ring-navy-500' : 'bg-canvas-card text-ink-700 ring-line'
                }`}
              >
                <input type="radio" name="hold-reason" value={r} checked={reason === r} onChange={() => setReason(r)} className="accent-navy-700" />
                {HOLD_REASON_LABELS[r]}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Note for the customer and your desk" required error={error} hint="e.g. Need an 8-port PoE switch; back tomorrow 11 AM">
          {(p) => (
            <textarea placeholder="e.g. Need an 8-port PoE switch; back tomorrow 11 AM" {...p} rows={3} maxLength={500} className="input-light resize-none" value={note} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
        {fa.error && <ErrorNote message={fa.error} />}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn-outline">
            Back
          </button>
          <button type="submit" disabled={fa.busy} className="btn-royal justify-center">
            {fa.busy && <Spinner />} Put on hold
          </button>
        </div>
      </form>
    </Modal>
  );
}

function FinishModal({ fa, onClose }: { fa: FieldActions; onClose: () => void }) {
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ maskedPhone: string | null; devPreviewOtp?: string; queued?: boolean } | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = submitCompletionSchema.safeParse({ workNotes: notes });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form');
      return;
    }
    setError(null);
    const res = await fa.perform('SUBMIT_COMPLETION', { workNotes: parsed.data.workNotes });
    if (!res) return;
    if (res.queued) setSent({ maskedPhone: null, queued: true });
    else setSent({ maskedPhone: res.result?.otp?.maskedPhone ?? null, devPreviewOtp: res.result?.otp?.devPreviewOtp });
  };

  if (sent) {
    return (
      <Modal open onClose={onClose} title={sent.queued ? 'Finish saved on this phone' : 'Completion code sent'}>
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl bg-tealBrand-50 p-4 ring-1 ring-tealBrand-100">
            <Check className="mt-0.5 h-5 w-5 shrink-0 text-tealBrand-700" aria-hidden="true" />
            <p className="text-sm text-ink-700">
              {sent.queued
                ? `No signal right now. As soon as this phone syncs, the customer gets a ${COMPLETION_OTP_DIGITS}-digit code; then enter it here.`
                : `The customer got a ${COMPLETION_OTP_DIGITS}-digit code${sent.maskedPhone ? ` on ${sent.maskedPhone}` : ''}. Ask them to check the work and share the code with you.`}
            </p>
          </div>
          {sent.devPreviewOtp && <DevOtpNote otp={sent.devPreviewOtp} />}
          <button type="button" onClick={onClose} className="btn-royal w-full justify-center">
            {sent.queued ? 'OK' : 'Enter the code'}
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title="Finish work" description="Describe what you did. The customer sees these notes.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Work done" required error={error} hint="e.g. Replaced faulty PoE switch, re-crimped 2 cables, all 8 cameras recording">
          {(p) => (
            <textarea placeholder="e.g. Replaced faulty PoE switch, all 8 cameras recording" {...p} rows={4} maxLength={2000} className="input-light resize-none" value={notes} onChange={(e) => setNotes(e.target.value)} />
          )}
        </Field>
        {fa.error && <ErrorNote message={fa.error} />}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn-outline">
            Back
          </button>
          <button type="submit" disabled={fa.busy} className="btn-royal justify-center">
            {fa.busy && <Spinner />} Send completion code
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------------------------
   Site, problem, photos, timeline
   --------------------------------------------------------------------------- */

function SiteCard({ job }: { job: EngineerJobDetail }) {
  const s = job.site;
  return (
    <section className="glass-panel p-5">
      <h2 className="text-base font-bold text-ink-950">Customer &amp; site</h2>
      <div className="mt-3 space-y-3 text-sm">
        <div>
          <div className="font-bold text-ink-950">{job.customer.fullName}</div>
          {job.customer.companyName && <div className="text-xs text-ink-500">{job.customer.companyName}</div>}
          {job.customer.phone && (
            <a href={`tel:${job.customer.phone}`} className="mt-1 inline-flex min-h-[40px] items-center gap-1.5 font-semibold text-navy-700">
              <Phone className="h-4 w-4" /> {job.customer.phone}
            </a>
          )}
        </div>
        <div className="rounded-2xl bg-canvas-muted p-3.5 text-xs text-ink-700">
          <b className="text-ink-950">{s.label}</b>
          <br />
          {s.addressLine}
          {s.landmark ? `, near ${s.landmark}` : ''}
          <br />
          {s.city}, {s.state} {s.pincode}
          <a
            href={mapsUrl(s.latitude, s.longitude)}
            target="_blank"
            rel="noreferrer"
            className="mt-2 flex min-h-[40px] items-center gap-1.5 font-bold text-navy-700"
          >
            <MapPin className="h-4 w-4" /> Open in Maps
          </a>
        </div>
        {s.contacts.length > 0 && (
          <ul className="space-y-1.5">
            {s.contacts.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-ink-700">
                  <b className="text-ink-950">{c.name}</b>
                  {c.designation ? ` · ${c.designation}` : ''}
                </span>
                <a href={`tel:${c.phone}`} className="inline-flex min-h-[36px] items-center gap-1 font-semibold text-navy-700">
                  <Phone className="h-3.5 w-3.5" /> Call
                </a>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center gap-1.5 text-xs text-ink-500">
          <Clock3 className="h-3.5 w-3.5" /> Visit {formatDate(job.preferredDate)} · {PREFERRED_SLOT_LABELS[job.preferredSlot]}
        </div>
      </div>
    </section>
  );
}

function ProblemCard({ job }: { job: EngineerJobDetail }) {
  return (
    <section className="glass-panel p-5">
      <h2 className="text-base font-bold text-ink-950">Problem</h2>
      <p className="mt-2 whitespace-pre-line break-words text-sm text-ink-950">{job.description}</p>
      <ul className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-semibold text-ink-700">
        <li className="rounded-full bg-canvas-muted px-2.5 py-1">System down: {job.priorityAnswers.systemDown ? 'Yes' : 'No'}</li>
        <li className="rounded-full bg-canvas-muted px-2.5 py-1">Security risk: {job.priorityAnswers.securityRisk ? 'Yes' : 'No'}</li>
        <li className="rounded-full bg-canvas-muted px-2.5 py-1">Devices affected: {job.priorityAnswers.affectedDevices}</li>
      </ul>
      {job.device && (
        <div className="mt-3 flex items-start gap-2 text-xs text-ink-700">
          <Wrench className="mt-0.5 h-3.5 w-3.5 text-ink-400" aria-hidden="true" />
          <span>
            {[job.device.deviceType.name, job.device.brand?.name, job.device.model].filter(Boolean).join(' · ')}
            {job.device.serialNo ? ` · S/N ${job.device.serialNo}` : ''}
          </span>
        </div>
      )}
      {job.issuePhotos.length > 0 && (
        <div className="mt-3">
          <div className="text-[11px] font-bold uppercase tracking-wide text-ink-500">Customer photos</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {job.issuePhotos.map((p) => (
              <Thumb key={p.id} jobId={job.id} photoId={p.id} name={p.fileName} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function WorkPhotos({ job, view }: { job: EngineerJobDetail; view: JobView }) {
  if (job.workPhotos.length === 0 && view.pendingPhotos.length === 0) return null;
  return (
    <section className="glass-panel p-5">
      <h2 className="text-base font-bold text-ink-950">Work photos</h2>
      {(['BEFORE', 'AFTER'] as const).map((stage) => {
        const list = job.workPhotos.filter((p) => p.stage === stage);
        const waiting = view.pendingPhotos.filter((p) => p.stage === stage);
        if (list.length === 0 && waiting.length === 0) return null;
        return (
          <div key={stage} className="mt-3">
            <div className="text-[11px] font-bold uppercase tracking-wide text-ink-500">{stage === 'BEFORE' ? 'Before' : 'After'}</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {list.map((p) => (
                <Thumb key={p.id} jobId={job.id} photoId={p.id} name={p.fileName} />
              ))}
              {waiting.map((p) => (
                <div
                  key={p.actionId}
                  title={`${p.name}: waiting to upload`}
                  className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line bg-canvas-muted px-1 text-center text-[10px] font-semibold text-ink-500"
                >
                  <WifiOff className="h-4 w-4" aria-hidden="true" /> Waiting to upload
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function Thumb({ jobId, photoId, name }: { jobId: string; photoId: string; name: string }) {
  const url = useQuery({
    // Outside the ['…','tickets'] prefix: ticket invalidations must not refetch every signed URL.
    queryKey: ['photo-url', 'engineer', jobId, photoId],
    queryFn: () => fetchJobPhotoUrl(jobId, photoId),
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

function Timeline({ job }: { job: EngineerJobDetail }) {
  return (
    <section className="glass-panel p-5 sm:p-6" aria-labelledby="job-timeline">
      <h2 id="job-timeline" className="text-base font-bold text-ink-950">
        History
      </h2>
      <ol className="relative mt-4 space-y-4 pl-6">
        <span aria-hidden="true" className="absolute bottom-2 left-[7px] top-2 w-px bg-line" />
        {[...job.timeline].reverse().map((e, i) => (
          <li key={e.id} className="relative">
            <span
              aria-hidden="true"
              className={`absolute -left-6 top-1 h-[15px] w-[15px] rounded-full ring-4 ${
                i === 0 ? 'bg-navy-700 ring-navy-50' : 'bg-tealBrand ring-tealBrand-50'
              }`}
            />
            <div className="text-sm font-semibold text-ink-950">{e.label}</div>
            {e.note && <p className="mt-0.5 whitespace-pre-line text-xs text-ink-700">{e.note}</p>}
            <time dateTime={e.at} className="mt-0.5 block text-[11px] text-ink-500">
              {formatDate(e.at, true)}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}
