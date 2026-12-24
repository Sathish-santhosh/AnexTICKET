import { HttpStatus, Injectable } from '@nestjs/common';
import { DocumentScanStatus, Prisma, TicketStatus } from '@prisma/client';
import {
  AddJobNoteInput,
  AFTER_PHOTO_STATUSES,
  BEFORE_PHOTO_STATUSES,
  COMPLETION_OTP_DIGITS,
  COMPLETION_OTP_MAX_ATTEMPTS,
  COMPLETION_OTP_RESEND_SECONDS,
  COMPLETION_OTP_TTL_HOURS,
  CUSTOMER_STATUS_LABELS,
  CompletionOtpSentResponse,
  ENGINEER_ACTIVE_STATUSES,
  ENGINEER_DONE_STATUSES,
  ENGINEER_STATUS_LABELS,
  EngineerJobAction,
  EngineerJobDetail,
  EngineerJobListQuery,
  EngineerJobSummary,
  EngineerStepInput,
  HOLD_REASON_LABELS,
  HoldJobInput,
  HoldReason,
  LATE_PHOTO_BLOCKED_STATUSES,
  MarkReachedInput,
  PARTNER_CAPACITY_STATUSES,
  Paginated,
  PreferredSlot,
  PresignWorkPhotoInput,
  RateCardSnapshotLine,
  PriorityAnswers,
  ProductLine,
  REACH_MAX_ACCURACY_M,
  REACH_MAX_DISTANCE_M,
  SubmitCompletionInput,
  TicketPhotoUploadTicket,
  WORK_PHOTO_MAX_PER_STAGE,
  WorkPhotoStage,
  distanceMeters,
} from '@anexticket/shared';
import {
  generateNumericOtp,
  hmacSha256Hex,
  timingSafeEqualHex,
} from '../../common/crypto/crypto.util';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { toContactDto, toDeviceDto } from '../customers/customers.service';
import { NotificationsService } from '../notifications/notifications.service';
import { sanitizeFileName } from '../storage/file-magic.util';
import { StorageService } from '../storage/storage.service';
import { firstName } from './partner-tickets.service';
import { TICKET_OUTBOX_TYPES, appendTicketEvent, writeTicketOutbox } from './ticket-events';
import { toWorkPhotoDto } from './work-photos';
import { IdemKey, claimKey, errorBody, runOnce } from './idempotency';
import { ServiceCloseService, toRatingDto } from './service-close.service';
import { SlaFields, SlaService, stampIfLate, toSlaDto } from './sla.service';

/** Pending work-photo uploads older than this no longer count against the limit. */
const STALE_UPLOAD_MS = 15 * 60 * 1000;

/** Non-status events the engineer sees on the job timeline. */
const ENGINEER_EVENT_LABELS: Record<string, string> = {
  PHOTO_ADDED: 'Customer added a photo',
  WORK_PHOTO_ADDED: 'Work photo added',
  COMPLETION_OTP_RESENT: 'Completion OTP sent again',
  COMPLETION_OTP_FAILED: 'Wrong completion OTP entered',
  QUOTE_SENT: 'Quote sent to the customer',
  QUOTE_APPROVED: 'Customer approved the quote',
  QUOTE_REJECTED: 'Customer declined the quote',
  QUOTE_WITHDRAWN: 'Quote withdrawn',
  WORK_NOTE_ADDED: 'Work note',
};

/** ticket_events.note is VARCHAR(1000): longer kept text is split, never cut. */
const EVENT_NOTE_MAX = 1000;

/** Complaints are between the customer and AnexSECURE: not on the engineer's timeline. */
const HIDDEN_FROM_ENGINEER = ['COMPLAINT_RAISED', 'COMPLAINT_ACKNOWLEDGED', 'COMPLAINT_RESOLVED'];

function noteChunks(text: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += EVENT_NOTE_MAX) out.push(text.slice(i, i + EVENT_NOTE_MAX));
  return out.length ? out : [''];
}

/** Offline envelope fields every queued engineer action may carry. */
interface SyncEnvelope {
  expectedFrom?: TicketStatus;
  clientAt?: string;
}

type ActorType = 'ENGINEER' | 'CUSTOMER' | 'ADMIN';

const jobInclude = {
  serviceCategory: { select: { code: true } },
  issueType: { select: { name: true } },
  site: { include: { contacts: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] } } },
  customer: {
    select: { userId: true, companyName: true, user: { select: { fullName: true, phone: true } } },
  },
  device: {
    include: {
      site: { select: { label: true } },
      deviceType: { select: { id: true, code: true, name: true, serviceCategoryCode: true } },
      brand: { select: { id: true, code: true, name: true } },
    },
  },
  engineer: { select: { id: true, userId: true, fullName: true, anexEngineerId: true } },
} satisfies Prisma.TicketInclude;

type JobRow = Prisma.TicketGetPayload<{ include: typeof jobInclude }>;

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Clean, confirmed photos of a stage (what counts for the status rules). */
function cleanStageWhere(
  ticketId: string,
  stage: 'ISSUE' | WorkPhotoStage,
): Prisma.TicketAttachmentWhereInput {
  return { ticketId, stage, scanStatus: DocumentScanStatus.CLEAN, confirmedAt: { not: null } };
}

/** The completion OTP is bound to the ticket: the same digits never verify another request. */
function completionOtpHash(ticketId: string, otp: string): string {
  return hmacSha256Hex(`${ticketId}:COMPLETION:${otp}`, loadEnv().OTP_HMAC_PEPPER);
}

function concurrent(): AppException {
  return new AppException(
    'CONCURRENT_UPDATE',
    'The job changed meanwhile. Please reload.',
    HttpStatus.CONFLICT,
  );
}

/**
 * Phase 4c: the engineer's field visit and its completion.
 * - Engineer: `engineer/me/jobs` — every query is scoped by the caller's engineerId;
 *   another engineer's job reads as "not found".
 * - Customer: confirms completion with the OTP (white-label: no partner fields).
 * - Admin: audited completion override when the customer cannot give the OTP.
 */
@Injectable()
export class FieldVisitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
    private readonly sla: SlaService,
    private readonly close: ServiceCloseService,
  ) {}

  // ---------------------------------------------------------------------------
  // Engineer context
  // ---------------------------------------------------------------------------

  /** The caller's engineer record; must be verified and active to work jobs. */
  async requireEngineer(userId: string): Promise<{ id: string; fullName: string }> {
    const engineer = await this.prisma.engineer.findUnique({
      where: { userId },
      select: {
        id: true,
        fullName: true,
        isActive: true,
        verificationStatus: true,
        partner: { select: { status: true } },
      },
    });
    if (!engineer) {
      throw new AppException('FORBIDDEN', 'Engineer account context required', HttpStatus.FORBIDDEN);
    }
    // An engineer of a suspended partner must not keep progressing jobs (the desk is locked out too)
    if (!engineer.isActive || engineer.verificationStatus !== 'VERIFIED' || engineer.partner.status !== 'ACTIVE') {
      throw new AppException(
        'ENGINEER_INACTIVE',
        'Your engineer ID is not active. Contact your service desk.',
        HttpStatus.FORBIDDEN,
      );
    }
    return { id: engineer.id, fullName: engineer.fullName };
  }

  private async loadJob(engineerId: string, ticketId: string): Promise<JobRow> {
    const t = await this.prisma.ticket.findFirst({
      where: { id: ticketId, engineerId },
      include: jobInclude,
    });
    if (!t) throw new AppException('TICKET_NOT_FOUND', 'Job not found', HttpStatus.NOT_FOUND);
    return t;
  }

  // ---------------------------------------------------------------------------
  // Read
  // ---------------------------------------------------------------------------

  private toSummary(t: SlaFields & {
    id: string;
    ticketNo: string;
    priority: EngineerJobSummary['priority'];
    status: TicketStatus;
    pincode: string;
    preferredDate: Date;
    preferredSlot: string;
    lastActionAt: Date;
    serviceCategory: { code: string };
    issueType: { name: string };
    site: { label: string; city: string };
  }): EngineerJobSummary {
    return {
      id: t.id,
      ticketNo: t.ticketNo,
      productLine: t.serviceCategory.code as ProductLine,
      issueName: t.issueType.name,
      priority: t.priority,
      status: t.status,
      statusLabel: ENGINEER_STATUS_LABELS[t.status],
      siteLabel: t.site.label,
      city: t.site.city,
      pincode: t.pincode,
      preferredDate: isoDay(t.preferredDate),
      preferredSlot: t.preferredSlot as PreferredSlot,
      lastActionAt: t.lastActionAt.toISOString(),
      sla: toSlaDto(t),
    };
  }

  async list(engineerId: string, query: EngineerJobListQuery): Promise<Paginated<EngineerJobSummary>> {
    const statuses =
      query.status === 'ACTIVE'
        ? ENGINEER_ACTIVE_STATUSES
        : query.status === 'DONE'
          ? ENGINEER_DONE_STATUSES
          : null;
    const q = query.q?.trim();
    const where: Prisma.TicketWhereInput = {
      engineerId,
      ...(statuses ? { status: { in: [...statuses] } } : {}),
      ...(query.productLine ? { serviceCategory: { code: query.productLine } } : {}),
      ...(q
        ? {
            OR: [
              { ticketNo: { contains: q, mode: 'insensitive' } },
              { pincode: { startsWith: q } },
              { site: { city: { contains: q, mode: 'insensitive' } } },
              { site: { label: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({
        where,
        include: {
          serviceCategory: { select: { code: true } },
          issueType: { select: { name: true } },
          site: { select: { label: true, city: true } },
        },
        // Active: most urgent first, then the visit date. Done: newest first.
        orderBy:
          query.status === 'ACTIVE'
            ? [{ priority: 'asc' }, { preferredDate: 'asc' }, { createdAt: 'asc' }]
            : [{ lastActionAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return {
      items: rows.map((t) => this.toSummary(t)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  private actionsFor(t: JobRow, beforeCount: number, afterCount: number, pendingQuote: boolean): EngineerJobAction[] {
    const a: EngineerJobAction[] = [];
    switch (t.status) {
      case 'ENGINEER_ASSIGNED':
        a.push('START_TRAVEL');
        break;
      case 'ON_THE_WAY':
        a.push('MARK_REACHED');
        break;
      case 'REACHED':
        if (beforeCount > 0) a.push('START_WORK');
        a.push('HOLD');
        break;
      case 'IN_PROGRESS':
        // A quote waiting for the customer must be answered (or withdrawn) first
        if (afterCount > 0 && !pendingQuote) a.push('SUBMIT_COMPLETION');
        a.push(pendingQuote ? 'WITHDRAW_QUOTE' : 'CREATE_QUOTE', 'HOLD');
        break;
      case 'ON_HOLD':
        a.push('RESUME');
        if (pendingQuote) a.push('WITHDRAW_QUOTE');
        break;
      case 'PENDING_CONFIRMATION':
        a.push('CONFIRM_OTP', 'RESEND_OTP');
        break;
      default:
        break;
    }
    if (BEFORE_PHOTO_STATUSES.includes(t.status) && beforeCount < WORK_PHOTO_MAX_PER_STAGE) {
      a.push('ADD_BEFORE_PHOTO');
    }
    if (AFTER_PHOTO_STATUSES.includes(t.status) && afterCount < WORK_PHOTO_MAX_PER_STAGE) {
      a.push('ADD_AFTER_PHOTO');
    }
    return a;
  }

  async get(engineerId: string, ticketId: string): Promise<EngineerJobDetail> {
    const t = await this.loadJob(engineerId, ticketId);
    const [events, photos, quotes] = await Promise.all([
      this.prisma.ticketEvent.findMany({
        where: {
          ticketId,
          eventType: { notIn: HIDDEN_FROM_ENGINEER },
          OR: [
            { visibleToCustomer: true },
            { eventType: { in: Object.keys(ENGINEER_EVENT_LABELS) } },
          ],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.ticketAttachment.findMany({
        where: {
          ticketId,
          stage: { in: ['ISSUE', 'BEFORE', 'AFTER'] },
          scanStatus: DocumentScanStatus.CLEAN,
          confirmedAt: { not: null },
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.close.quotesFor(ticketId),
    ]);
    const work = photos.filter((p) => p.stage === 'BEFORE' || p.stage === 'AFTER');
    const beforeCount = work.filter((p) => p.stage === 'BEFORE').length;
    const afterCount = work.length - beforeCount;
    const now = Date.now();
    const otpActive = t.status === 'PENDING_CONFIRMATION' && t.completionOtpSentAt && t.completionOtpExpiresAt;

    return {
      ...this.toSummary(t),
      description: t.description,
      priorityAnswers: t.priorityAnswers as unknown as PriorityAnswers,
      customer: {
        fullName: t.customer.user.fullName,
        phone: t.customer.user.phone,
        companyName: t.customer.companyName,
      },
      site: {
        label: t.site.label,
        addressLine: t.site.addressLine,
        landmark: t.site.landmark,
        city: t.site.city,
        state: t.site.state,
        pincode: t.site.pincode,
        latitude: t.site.latitude,
        longitude: t.site.longitude,
        contacts: t.site.contacts.map(toContactDto),
      },
      device: t.device ? toDeviceDto(t.device) : null,
      issuePhotos: photos
        .filter((p) => p.stage === 'ISSUE')
        .map((p) => ({
          id: p.id,
          fileName: p.originalName,
          mimeType: p.mimeType,
          sizeBytes: p.sizeBytes,
          uploadedAt: (p.confirmedAt ?? p.createdAt).toISOString(),
        })),
      workPhotos: work.map(toWorkPhotoDto),
      timeline: events.map((e) => ({
        id: e.id,
        status: e.toStatus,
        label: e.toStatus
          ? ENGINEER_STATUS_LABELS[e.toStatus]
          : (ENGINEER_EVENT_LABELS[e.eventType] ?? 'Update'),
        // Allocation notes are AnexSECURE-internal
        note: e.eventType === 'PARTNER_ALLOCATED' ? null : e.note,
        at: e.createdAt.toISOString(),
      })),
      hold:
        t.status === 'ON_HOLD' && t.holdReason
          ? {
              reason: t.holdReason as HoldReason,
              reasonLabel: HOLD_REASON_LABELS[t.holdReason as HoldReason] ?? t.holdReason,
              note: t.holdNote,
            }
          : null,
      workNotes: t.workNotes,
      reachedDistanceM: t.reachedDistanceM,
      completionOtp: otpActive
        ? {
            sentAt: t.completionOtpSentAt!.toISOString(),
            expiresAt: t.completionOtpExpiresAt!.toISOString(),
            attemptsLeft: Math.max(0, COMPLETION_OTP_MAX_ATTEMPTS - t.completionOtpAttempts),
            resendInSeconds: Math.max(
              0,
              Math.ceil(
                (t.completionOtpSentAt!.getTime() + COMPLETION_OTP_RESEND_SECONDS * 1000 - now) / 1000,
              ),
            ),
          }
        : null,
      version: t.version,
      actions: this.actionsFor(t, beforeCount, afterCount, quotes.some((q) => q.status === 'PENDING')),
      rateCard: (t.rateCardSnapshot as unknown as RateCardSnapshotLine[] | null) ?? [],
      quotes,
      rating: toRatingDto(t),
    };
  }

  // ---------------------------------------------------------------------------
  // Status moves
  // ---------------------------------------------------------------------------

  /**
   * One status move: optimistic lock on version + status, timeline row,
   * outbox event (live updates + notifications) and partner capacity release
   * when the ticket leaves the partner-held statuses. All in one transaction.
   */
  private async move(params: {
    ticket: JobRow;
    to: TicketStatus;
    actorUserId: string;
    actorType: ActorType;
    eventType: string;
    note: string | null;
    expectedVersion?: number;
    data?: Prisma.TicketUpdateManyMutationInput;
    /** Phase 4f: claimed first, so a concurrent duplicate waits and then replays. */
    idem?: IdemKey | null;
  }): Promise<Date> {
    const { ticket } = params;
    if (params.expectedVersion !== undefined && params.expectedVersion !== ticket.version) {
      throw concurrent();
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      if (params.idem) await claimKey(tx, params.idem, 200, { ticketId: ticket.id, status: params.to });
      const updated = await tx.ticket.updateMany({
        where: { id: ticket.id, version: ticket.version, status: ticket.status },
        data: {
          ...params.data,
          status: params.to,
          version: { increment: 1 },
          lastActionAt: now,
        },
      });
      if (updated.count !== 1) throw concurrent();
      if (
        ticket.partnerId &&
        PARTNER_CAPACITY_STATUSES.includes(ticket.status) &&
        !PARTNER_CAPACITY_STATUSES.includes(params.to)
      ) {
        await tx.$executeRaw`
          UPDATE partners SET open_ticket_count = GREATEST(open_ticket_count - 1, 0), updated_at = now()
           WHERE id = ${ticket.partnerId}::uuid`;
      }
      await appendTicketEvent(tx, {
        ticketId: ticket.id,
        fromStatus: ticket.status,
        toStatus: params.to,
        eventType: 'STATUS_CHANGED',
        actorUserId: params.actorUserId,
        actorType: params.actorType,
        note: params.note,
        at: now,
      });
      await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.statusChanged, {
        ticketId: ticket.id,
        ticketNo: ticket.ticketNo,
        customerUserId: ticket.customer.userId,
        partnerId: ticket.partnerId,
        engineerUserId: ticket.engineer?.userId ?? null,
        fromStatus: ticket.status,
        status: params.to,
        priority: ticket.priority,
        productLine: ticket.serviceCategory.code,
        eventType: params.eventType,
        note: params.note,
        at: now.toISOString(),
      });
    });
    return now;
  }

  private requireStatus(t: JobRow, allowed: readonly TicketStatus[], action: string): void {
    if (!allowed.includes(t.status)) {
      throw new AppException(
        'INVALID_STATUS',
        `You cannot ${action} now (job is ${ENGINEER_STATUS_LABELS[t.status].toLowerCase()})`,
        HttpStatus.CONFLICT,
      );
    }
  }

  /**
   * Phase 4f (ADR 012): status check for an action. A queued offline action
   * carries the status it was made in (expectedFrom) instead of the version:
   * it applies while that status still holds. When it no longer does, the
   * action is rejected with 409 and logged; any note it carried is kept on the
   * job as a work note (additive data is never discarded).
   */
  private async checkStatus(
    t: JobRow,
    allowed: readonly TicketStatus[],
    action: string,
    env: SyncEnvelope,
    ctx: { userId: string; meta: RequestMeta; idem: IdemKey | null; keepNote?: string },
  ): Promise<void> {
    if (!env.expectedFrom) {
      this.requireStatus(t, allowed, action);
      return;
    }
    let err: AppException | null = null;
    if (env.expectedFrom !== t.status) {
      err = new AppException(
        'STALE_ACTION',
        `Not applied: when you chose to ${action}, the job was "${ENGINEER_STATUS_LABELS[env.expectedFrom].toLowerCase()}"; it is now "${ENGINEER_STATUS_LABELS[t.status].toLowerCase()}".`,
        HttpStatus.CONFLICT,
        [
          { field: 'status', message: t.status },
          ...(ctx.keepNote ? [{ field: 'note', message: 'Your note was kept on the job' }] : []),
        ],
      );
    } else if (!allowed.includes(t.status)) {
      err = new AppException(
        'INVALID_STATUS',
        `You cannot ${action} now (job is ${ENGINEER_STATUS_LABELS[t.status].toLowerCase()})`,
        HttpStatus.CONFLICT,
        ctx.keepNote ? [{ field: 'note', message: 'Your note was kept on the job' }] : [],
      );
    }
    if (!err) return;
    await this.rejectQueued(t, err, env, ctx, action);
  }

  /**
   * Rejects a queued offline action: stores the outcome under its key (a retry
   * gets the same answer), keeps its note on the job, logs it, then throws.
   */
  private async rejectQueued(
    t: JobRow,
    rejection: AppException,
    env: SyncEnvelope,
    ctx: { userId: string; meta: RequestMeta; idem: IdemKey | null; keepNote?: string },
    action = 'action',
  ): Promise<never> {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      if (ctx.idem) await claimKey(tx, ctx.idem, rejection.getStatus(), errorBody(rejection));
      if (ctx.keepNote) {
        for (const note of noteChunks(ctx.keepNote)) {
          await appendTicketEvent(tx, {
            ticketId: t.id,
            fromStatus: null,
            toStatus: null,
            eventType: 'WORK_NOTE_ADDED',
            actorUserId: ctx.userId,
            actorType: 'ENGINEER',
            note,
            visibleToCustomer: false,
            at: now,
          });
        }
      }
    });
    await this.recordAudit(ctx.userId, 'TICKET_FIELD_ACTION_REJECTED', t.id, ctx.meta, {
      after: {
        action: action,
        code: rejection.code,
        expectedFrom: env.expectedFrom,
        status: t.status,
        clientAt: env.clientAt ?? null,
        noteKept: Boolean(ctx.keepNote),
      },
    });
    throw rejection;
  }

  private async recordAudit(
    actorUserId: string,
    action: string,
    ticketId: string,
    meta: RequestMeta,
    extra: { before?: Record<string, unknown>; after?: Record<string, unknown>; reason?: string } = {},
  ): Promise<void> {
    await this.audit.record({
      actorUserId,
      action,
      entity: 'ticket',
      entityId: ticketId,
      ...extra,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  /** Version check only for online calls: a queued offline action relies on expectedFrom. */
  private static versionFor(input: { expectedVersion?: number } & SyncEnvelope): number | undefined {
    return input.expectedFrom ? undefined : input.expectedVersion;
  }

  /** Audit extra for actions sent with the status envelope (the portal's queue). */
  private static syncAudit(input: SyncEnvelope): Record<string, unknown> {
    return input.expectedFrom ? { expectedFrom: input.expectedFrom, clientAt: input.clientAt ?? null } : {};
  }

  async startTravel(
    engineerId: string,
    userId: string,
    ticketId: string,
    input: EngineerStepInput,
    meta: RequestMeta,
    idem: IdemKey | null = null,
  ): Promise<EngineerJobDetail> {
    return runOnce(
      this.prisma,
      idem,
      async () => {
        const t = await this.loadJob(engineerId, ticketId);
        await this.checkStatus(t, ['ENGINEER_ASSIGNED'], 'start travel', input, { userId, meta, idem });
        await this.move({
          ticket: t,
          to: TicketStatus.ON_THE_WAY,
          actorUserId: userId,
          actorType: 'ENGINEER',
          eventType: 'ENGINEER_ON_THE_WAY',
          note: `${firstName(t.engineer!.fullName)} (AnexSECURE ID ${t.engineer!.anexEngineerId}) is on the way`,
          expectedVersion: FieldVisitService.versionFor(input),
          data: { onTheWayAt: new Date() },
          idem,
        });
        await this.recordAudit(userId, 'TICKET_ENGINEER_ON_THE_WAY', t.id, meta, {
          after: FieldVisitService.syncAudit(input),
        });
        return this.get(engineerId, ticketId);
      },
      () => this.get(engineerId, ticketId),
    );
  }

  async markReached(
    engineerId: string,
    userId: string,
    ticketId: string,
    input: MarkReachedInput,
    meta: RequestMeta,
    idem: IdemKey | null = null,
  ): Promise<EngineerJobDetail> {
    return runOnce(
      this.prisma,
      idem,
      () => this.markReachedOnce(engineerId, userId, ticketId, input, meta, idem),
      () => this.get(engineerId, ticketId),
    );
  }

  private async markReachedOnce(
    engineerId: string,
    userId: string,
    ticketId: string,
    input: MarkReachedInput,
    meta: RequestMeta,
    idem: IdemKey | null,
  ): Promise<EngineerJobDetail> {
    const t = await this.loadJob(engineerId, ticketId);
    await this.checkStatus(t, ['ON_THE_WAY'], 'check in', input, { userId, meta, idem });
    if (input.accuracyM !== undefined && input.accuracyM > REACH_MAX_ACCURACY_M) {
      throw new AppException(
        'GPS_INACCURATE',
        `Location is too rough (±${Math.round(input.accuracyM)} m). Step outside or turn on precise location and retry.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ field: 'accuracyM', message: `Must be within ${REACH_MAX_ACCURACY_M} m` }],
      );
    }
    const distance = Math.round(
      distanceMeters(input, { latitude: t.site.latitude, longitude: t.site.longitude }),
    );
    if (distance > REACH_MAX_DISTANCE_M) {
      throw new AppException(
        'GPS_TOO_FAR',
        `You are ${distance} m from the site. Check in within ${REACH_MAX_DISTANCE_M} m of the site pin.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ field: 'location', message: `distanceM=${distance}` }],
      );
    }
    await this.move({
      ticket: t,
      to: TicketStatus.REACHED,
      actorUserId: userId,
      actorType: 'ENGINEER',
      eventType: 'ENGINEER_REACHED',
      note: null,
      expectedVersion: FieldVisitService.versionFor(input),
      data: {
        ...stampIfLate('REACH', t, new Date()),
        reachedAt: new Date(),
        reachedLatitude: input.latitude,
        reachedLongitude: input.longitude,
        reachedDistanceM: distance,
      },
      idem,
    });
    await this.recordAudit(userId, 'TICKET_ENGINEER_REACHED', t.id, meta, {
      after: { distanceM: distance, accuracyM: input.accuracyM ?? null, ...FieldVisitService.syncAudit(input) },
    });
    return this.get(engineerId, ticketId);
  }

  async startWork(
    engineerId: string,
    userId: string,
    ticketId: string,
    input: EngineerStepInput,
    meta: RequestMeta,
    idem: IdemKey | null = null,
  ): Promise<EngineerJobDetail> {
    return runOnce(
      this.prisma,
      idem,
      async () => {
        const t = await this.loadJob(engineerId, ticketId);
        await this.checkStatus(t, ['REACHED'], 'start work', input, { userId, meta, idem });
        const before = await this.prisma.ticketAttachment.count({ where: cleanStageWhere(t.id, 'BEFORE') });
        if (before === 0) {
          throw new AppException(
            'BEFORE_PHOTO_REQUIRED',
            'Add at least one "before" photo of the site first',
            HttpStatus.UNPROCESSABLE_ENTITY,
          );
        }
        await this.move({
          ticket: t,
          to: TicketStatus.IN_PROGRESS,
          actorUserId: userId,
          actorType: 'ENGINEER',
          eventType: 'WORK_STARTED',
          note: null,
          expectedVersion: FieldVisitService.versionFor(input),
          data: { workStartedAt: new Date() },
          idem,
        });
        await this.recordAudit(userId, 'TICKET_WORK_STARTED', t.id, meta, {
          after: FieldVisitService.syncAudit(input),
        });
        return this.get(engineerId, ticketId);
      },
      () => this.get(engineerId, ticketId),
    );
  }

  async hold(
    engineerId: string,
    userId: string,
    ticketId: string,
    input: HoldJobInput,
    meta: RequestMeta,
    idem: IdemKey | null = null,
  ): Promise<EngineerJobDetail> {
    return runOnce(
      this.prisma,
      idem,
      async () => {
        const t = await this.loadJob(engineerId, ticketId);
        const note = `${HOLD_REASON_LABELS[input.reason]}: ${input.note}`;
        await this.checkStatus(t, ['REACHED', 'IN_PROGRESS'], 'put the job on hold', input, {
          userId,
          meta,
          idem,
          keepNote: `Hold not applied: ${note}`,
        });
        await this.move({
          ticket: t,
          to: TicketStatus.ON_HOLD,
          actorUserId: userId,
          actorType: 'ENGINEER',
          eventType: 'JOB_ON_HOLD',
          note,
          expectedVersion: FieldVisitService.versionFor(input),
          data: { holdReason: input.reason, holdNote: input.note, heldAt: new Date() },
          idem,
        });
        await this.recordAudit(userId, 'TICKET_ON_HOLD', t.id, meta, {
          before: { status: t.status },
          after: FieldVisitService.syncAudit(input),
          reason: `${input.reason}: ${input.note}`,
        });
        return this.get(engineerId, ticketId);
      },
      () => this.get(engineerId, ticketId),
    );
  }

  /** Resuming sends the engineer back ON_THE_WAY: the next visit is checked in by GPS again. */
  async resume(
    engineerId: string,
    userId: string,
    ticketId: string,
    input: EngineerStepInput,
    meta: RequestMeta,
    idem: IdemKey | null = null,
  ): Promise<EngineerJobDetail> {
    return runOnce(
      this.prisma,
      idem,
      async () => {
        const t = await this.loadJob(engineerId, ticketId);
        await this.checkStatus(t, ['ON_HOLD'], 'resume', input, { userId, meta, idem });
        const slaShift = await this.sla.resumeShift(t, new Date());
        await this.move({
          ticket: t,
          to: TicketStatus.ON_THE_WAY,
          actorUserId: userId,
          actorType: 'ENGINEER',
          eventType: 'JOB_RESUMED',
          note: `${firstName(t.engineer!.fullName)} is on the way for the follow-up visit`,
          expectedVersion: FieldVisitService.versionFor(input),
          data: { ...slaShift, holdReason: null, holdNote: null, onTheWayAt: new Date() },
          idem,
        });
        await this.recordAudit(userId, 'TICKET_RESUMED', t.id, meta, {
          before: { holdReason: t.holdReason },
          after: FieldVisitService.syncAudit(input),
        });
        return this.get(engineerId, ticketId);
      },
      () => this.get(engineerId, ticketId),
    );
  }

  /**
   * Phase 4f: a free-text work note. Additive: allowed in any status of the
   * engineer's own job, never pushed to the customer.
   */
  async addNote(
    engineerId: string,
    userId: string,
    ticketId: string,
    input: AddJobNoteInput,
    meta: RequestMeta,
    idem: IdemKey | null = null,
  ): Promise<EngineerJobDetail> {
    return runOnce(
      this.prisma,
      idem,
      async () => {
        const t = await this.loadJob(engineerId, ticketId);
        const now = new Date();
        await this.prisma.$transaction(async (tx) => {
          if (idem) await claimKey(tx, idem, 200, { ticketId: t.id, note: true });
          await appendTicketEvent(tx, {
            ticketId: t.id,
            fromStatus: null,
            toStatus: null,
            eventType: 'WORK_NOTE_ADDED',
            actorUserId: userId,
            actorType: 'ENGINEER',
            note: input.note,
            visibleToCustomer: false,
            at: now,
          });
          await tx.ticket.update({ where: { id: t.id }, data: { lastActionAt: now } });
          await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.updated, {
            ticketId: t.id,
            ticketNo: t.ticketNo,
            customerUserId: t.customer.userId,
            partnerId: t.partnerId,
            engineerUserId: t.engineer?.userId ?? null,
            fromStatus: null,
            status: t.status,
            priority: t.priority,
            productLine: t.serviceCategory.code,
            eventType: 'WORK_NOTE_ADDED',
            note: null,
            at: now.toISOString(),
            internal: true,
          });
        });
        await this.recordAudit(userId, 'TICKET_WORK_NOTE_ADDED', t.id, meta, {
          after: { status: t.status, ...FieldVisitService.syncAudit(input) },
        });
        return this.get(engineerId, ticketId);
      },
      () => this.get(engineerId, ticketId),
    );
  }

  // ---------------------------------------------------------------------------
  // Completion OTP
  // ---------------------------------------------------------------------------

  private newOtp(ticketId: string, now: Date) {
    const otp = generateNumericOtp(COMPLETION_OTP_DIGITS);
    return {
      otp,
      data: {
        completionOtpHash: completionOtpHash(ticketId, otp),
        completionOtpSentAt: now,
        completionOtpExpiresAt: new Date(now.getTime() + COMPLETION_OTP_TTL_HOURS * 3600 * 1000),
      },
    };
  }

  private otpPreview(otp: string): { devPreviewOtp?: string } {
    const env = loadEnv();
    return env.NODE_ENV !== 'production' && env.DEV_EXPOSE_OTP_PREVIEW ? { devPreviewOtp: otp } : {};
  }

  async submitCompletion(
    engineerId: string,
    userId: string,
    ticketId: string,
    input: SubmitCompletionInput,
    meta: RequestMeta,
    idem: IdemKey | null = null,
  ): Promise<CompletionOtpSentResponse> {
    return runOnce(
      this.prisma,
      idem,
      () => this.submitCompletionOnce(engineerId, userId, ticketId, input, meta, idem),
      // Replay: the OTP went out the first time; never send another one here
      async () => ({ job: await this.get(engineerId, ticketId), maskedPhone: null }),
    );
  }

  private async submitCompletionOnce(
    engineerId: string,
    userId: string,
    ticketId: string,
    input: SubmitCompletionInput,
    meta: RequestMeta,
    idem: IdemKey | null,
  ): Promise<CompletionOtpSentResponse> {
    const t = await this.loadJob(engineerId, ticketId);
    await this.checkStatus(t, ['IN_PROGRESS'], 'submit for completion', input, {
      userId,
      meta,
      idem,
      keepNote: `Completion not submitted. Work done: ${input.workNotes}`,
    });
    const keptNote = input.expectedFrom ? [{ field: 'note', message: 'Your work notes were kept on the job' }] : [];
    const after = await this.prisma.ticketAttachment.count({ where: cleanStageWhere(t.id, 'AFTER') });
    let blocked: AppException | null = null;
    if (after === 0) {
      blocked = new AppException(
        'AFTER_PHOTO_REQUIRED',
        'Add at least one "after" photo of the finished work first',
        HttpStatus.UNPROCESSABLE_ENTITY,
        keptNote,
      );
    } else if (await this.close.hasPendingQuote(t.id)) {
      blocked = new AppException(
        'QUOTE_PENDING',
        'The customer has not answered your quote yet. Wait for it or withdraw it first.',
        HttpStatus.UNPROCESSABLE_ENTITY,
        keptNote,
      );
    }
    if (blocked) {
      if (!input.expectedFrom) throw blocked;
      // Sent with the status envelope (queued or live): the work notes are kept even though the job did not move
      await this.rejectQueued(t, blocked, input, {
        userId,
        meta,
        idem,
        keepNote: `Completion not submitted. Work done: ${input.workNotes}`,
      }, 'submit for completion');
    }
    const now = new Date();
    const { otp, data } = this.newOtp(t.id, now);
    await this.move({
      ticket: t,
      to: TicketStatus.PENDING_CONFIRMATION,
      actorUserId: userId,
      actorType: 'ENGINEER',
      eventType: 'COMPLETION_REQUESTED',
      note: `Work done: ${input.workNotes}`,
      expectedVersion: FieldVisitService.versionFor(input),
      data: { ...data, ...stampIfLate('COMPLETE', t, now), completionOtpAttempts: 0, workNotes: input.workNotes },
      idem,
    });
    const maskedPhone = await this.notifications.sendCompletionOtp(t.id, otp);
    await this.recordAudit(userId, 'TICKET_COMPLETION_REQUESTED', t.id, meta, {
      after: { afterPhotos: after, ...FieldVisitService.syncAudit(input) },
    });
    return { job: await this.get(engineerId, ticketId), maskedPhone, ...this.otpPreview(otp) };
  }

  /** New code, same attempt counter (a resend never buys extra guesses). */
  async resendOtp(
    engineerId: string,
    userId: string,
    ticketId: string,
    meta: RequestMeta,
  ): Promise<CompletionOtpSentResponse> {
    const t = await this.loadJob(engineerId, ticketId);
    this.requireStatus(t, ['PENDING_CONFIRMATION'], 'resend the OTP');
    const now = new Date();
    if (
      t.completionOtpSentAt &&
      now.getTime() - t.completionOtpSentAt.getTime() < COMPLETION_OTP_RESEND_SECONDS * 1000
    ) {
      throw new AppException(
        'OTP_RESEND_TOO_SOON',
        `Wait ${COMPLETION_OTP_RESEND_SECONDS} seconds between OTP sends`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (t.completionOtpAttempts >= COMPLETION_OTP_MAX_ATTEMPTS) {
      throw new AppException(
        'OTP_LOCKED',
        'Too many wrong codes. AnexSECURE support must confirm this job.',
        HttpStatus.LOCKED,
      );
    }
    const { otp, data } = this.newOtp(t.id, now);
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.updateMany({
        where: { id: t.id, version: t.version, status: t.status },
        data: { ...data, version: { increment: 1 }, lastActionAt: now },
      });
      if (updated.count !== 1) throw concurrent();
      await appendTicketEvent(tx, {
        ticketId: t.id,
        fromStatus: null,
        toStatus: null,
        eventType: 'COMPLETION_OTP_RESENT',
        actorUserId: userId,
        actorType: 'ENGINEER',
        visibleToCustomer: false,
        at: now,
      });
    });
    const maskedPhone = await this.notifications.sendCompletionOtp(t.id, otp);
    await this.recordAudit(userId, 'TICKET_COMPLETION_OTP_RESENT', t.id, meta);
    return { job: await this.get(engineerId, ticketId), maskedPhone, ...this.otpPreview(otp) };
  }

  /**
   * Checks the completion OTP and moves PENDING_CONFIRMATION -> COMPLETED.
   * A wrong code burns one attempt (committed even though the call fails);
   * after COMPLETION_OTP_MAX_ATTEMPTS only an admin override can complete.
   */
  private async verifyOtpAndComplete(
    t: JobRow,
    otp: string,
    actorUserId: string,
    actorType: 'ENGINEER' | 'CUSTOMER',
    meta: RequestMeta,
  ): Promise<void> {
    if (t.status !== 'PENDING_CONFIRMATION' || !t.completionOtpHash || !t.completionOtpExpiresAt) {
      throw new AppException(
        'INVALID_STATUS',
        'This request is not waiting for a completion code',
        HttpStatus.CONFLICT,
      );
    }
    if (t.completionOtpAttempts >= COMPLETION_OTP_MAX_ATTEMPTS) {
      throw new AppException(
        'OTP_LOCKED',
        'Too many wrong codes. AnexSECURE support will confirm this request.',
        HttpStatus.LOCKED,
      );
    }
    if (t.completionOtpExpiresAt.getTime() < Date.now()) {
      throw new AppException(
        'OTP_EXPIRED',
        'This code has expired. Ask the engineer to send a new one.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    // Claim the attempt atomically BEFORE comparing, so parallel guesses cannot exceed the limit.
    const claimed = await this.prisma.ticket.updateMany({
      where: {
        id: t.id,
        status: 'PENDING_CONFIRMATION',
        completionOtpAttempts: { lt: COMPLETION_OTP_MAX_ATTEMPTS },
      },
      data: { completionOtpAttempts: { increment: 1 } },
    });
    if (claimed.count === 0) {
      throw new AppException(
        'OTP_LOCKED',
        'Too many wrong codes. AnexSECURE support will confirm this request.',
        HttpStatus.LOCKED,
      );
    }
    if (!timingSafeEqualHex(completionOtpHash(t.id, otp), t.completionOtpHash)) {
      await this.prisma.$transaction(async (tx) => {
        await appendTicketEvent(tx, {
          ticketId: t.id,
          fromStatus: null,
          toStatus: null,
          eventType: 'COMPLETION_OTP_FAILED',
          actorUserId,
          actorType,
          visibleToCustomer: false,
        });
      });
      const left = Math.max(0, COMPLETION_OTP_MAX_ATTEMPTS - t.completionOtpAttempts - 1);
      await this.recordAudit(actorUserId, 'TICKET_COMPLETION_OTP_FAILED', t.id, meta, {
        after: { attemptsLeft: left },
      });
      throw new AppException(
        left > 0 ? 'OTP_INVALID' : 'OTP_LOCKED',
        left > 0
          ? `Wrong code. ${left} attempt${left === 1 ? '' : 's'} left.`
          : 'Too many wrong codes. AnexSECURE support will confirm this request.',
        left > 0 ? HttpStatus.UNPROCESSABLE_ENTITY : HttpStatus.LOCKED,
      );
    }
    const now = new Date();
    await this.move({
      ticket: t,
      to: TicketStatus.COMPLETED,
      actorUserId,
      actorType,
      eventType: 'TICKET_COMPLETED',
      note: 'Service completion confirmed',
      data: {
        completedAt: now,
        completionConfirmedBy: 'CUSTOMER_OTP',
        completionOtpHash: null,
      },
    });
    await this.recordAudit(actorUserId, 'TICKET_COMPLETED', t.id, meta, {
      after: { confirmedBy: 'CUSTOMER_OTP', enteredBy: actorType },
    });
  }

  /** On site: the customer tells the engineer the code. */
  async confirmOtpByEngineer(
    engineerId: string,
    userId: string,
    ticketId: string,
    otp: string,
    meta: RequestMeta,
  ): Promise<EngineerJobDetail> {
    const t = await this.loadJob(engineerId, ticketId);
    await this.verifyOtpAndComplete(t, otp, userId, 'ENGINEER', meta);
    return this.get(engineerId, ticketId);
  }

  /** The customer enters the code in the portal. Caller checks ownership. */
  async confirmOtpByCustomer(
    customerId: string,
    userId: string,
    ticketId: string,
    otp: string,
    meta: RequestMeta,
  ): Promise<void> {
    const t = await this.prisma.ticket.findFirst({
      where: { id: ticketId, customerId },
      include: jobInclude,
    });
    if (!t) throw new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);
    await this.verifyOtpAndComplete(t, otp, userId, 'CUSTOMER', meta);
  }

  /** AnexSECURE support completes without the OTP (customer unreachable, OTP locked). Always audited. */
  async overrideCompletion(
    adminUserId: string,
    ticketId: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<void> {
    const t = await this.prisma.ticket.findUnique({ where: { id: ticketId }, include: jobInclude });
    if (!t) throw new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);
    if (t.status !== 'PENDING_CONFIRMATION') {
      throw new AppException(
        'INVALID_STATUS',
        `Only a request awaiting the customer's OTP can be completed by override (this one is ${CUSTOMER_STATUS_LABELS[t.status].toLowerCase()})`,
        HttpStatus.CONFLICT,
      );
    }
    const now = new Date();
    await this.move({
      ticket: t,
      to: TicketStatus.COMPLETED,
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      eventType: 'TICKET_COMPLETED',
      note: 'Service completion confirmed by AnexSECURE support',
      data: {
        completedAt: now,
        completionConfirmedBy: 'ADMIN_OVERRIDE',
        completionOverrideReason: reason,
        completionOtpHash: null,
      },
    });
    await this.recordAudit(adminUserId, 'TICKET_COMPLETION_OVERRIDE', t.id, meta, {
      before: { status: t.status, otpAttempts: t.completionOtpAttempts },
      after: { status: 'COMPLETED', confirmedBy: 'ADMIN_OVERRIDE' },
      reason,
    });
  }

  // ---------------------------------------------------------------------------
  // Work photos (BEFORE / AFTER)
  // ---------------------------------------------------------------------------

  /**
   * Stage rule. A photo queued offline (capturedStatus set) is checked against
   * the status it was taken in, so it is kept even if the job moved on or a
   * queued status change was rejected (ADR 012); only a cancelled job refuses it.
   */
  private requirePhotoStage(t: JobRow, stage: WorkPhotoStage, capturedStatus?: TicketStatus | null): void {
    const allowed = stage === 'BEFORE' ? BEFORE_PHOTO_STATUSES : AFTER_PHOTO_STATUSES;
    const ok = capturedStatus
      ? allowed.includes(capturedStatus) && !LATE_PHOTO_BLOCKED_STATUSES.includes(t.status)
      : allowed.includes(t.status);
    if (!ok) {
      throw new AppException(
        'INVALID_STATUS',
        stage === 'BEFORE'
          ? '"Before" photos are added on site, before or during the work'
          : '"After" photos are added while the work is in progress',
        HttpStatus.CONFLICT,
      );
    }
  }

  async presignWorkPhoto(
    engineerId: string,
    userId: string,
    ticketId: string,
    input: PresignWorkPhotoInput,
  ): Promise<TicketPhotoUploadTicket> {
    const t = await this.loadJob(engineerId, ticketId);
    this.requirePhotoStage(t, input.stage, input.expectedFrom);
    const inUse = await this.prisma.ticketAttachment.count({
      where: {
        ticketId,
        stage: input.stage,
        OR: [
          { scanStatus: DocumentScanStatus.CLEAN, confirmedAt: { not: null } },
          { confirmedAt: null, createdAt: { gt: new Date(Date.now() - STALE_UPLOAD_MS) } },
        ],
      },
    });
    if (inUse >= WORK_PHOTO_MAX_PER_STAGE) {
      throw new AppException(
        'PHOTO_LIMIT',
        `Up to ${WORK_PHOTO_MAX_PER_STAGE} ${input.stage.toLowerCase()} photos per job`,
        HttpStatus.CONFLICT,
      );
    }
    const env = loadEnv();
    const photoId = newId();
    const s3Key = `tickets/${ticketId}/${input.stage.toLowerCase()}/${photoId}-${sanitizeFileName(input.fileName)}`;
    const upload = await this.storage.createPresignedUploadPost({
      bucket: env.S3_BUCKET_TICKET_MEDIA,
      s3Key,
      mimeType: input.mimeType,
      maxBytes: input.sizeBytes,
    });
    await this.prisma.ticketAttachment.create({
      data: {
        id: photoId,
        ticketId,
        stage: input.stage,
        bucket: env.S3_BUCKET_TICKET_MEDIA,
        s3Key,
        originalName: input.fileName.slice(0, 255),
        mimeType: input.mimeType,
        uploadedById: userId,
        capturedStatus: input.expectedFrom ?? null,
        clientCapturedAt: input.clientAt ? new Date(input.clientAt) : null,
      },
    });
    return { photoId, ...upload };
  }

  async confirmWorkPhoto(
    engineerId: string,
    userId: string,
    ticketId: string,
    photoId: string,
    meta: RequestMeta,
  ): Promise<EngineerJobDetail> {
    const t = await this.loadJob(engineerId, ticketId);
    const photo = await this.prisma.ticketAttachment.findFirst({
      where: { id: photoId, ticketId, stage: { in: ['BEFORE', 'AFTER'] } },
    });
    if (!photo) throw new AppException('PHOTO_NOT_FOUND', 'Photo not found', HttpStatus.NOT_FOUND);
    if (photo.confirmedAt) return this.get(engineerId, ticketId);
    const stage = photo.stage as WorkPhotoStage;
    this.requirePhotoStage(t, stage, photo.capturedStatus);
    const confirmed = await this.prisma.ticketAttachment.count({ where: cleanStageWhere(ticketId, stage) });
    if (confirmed >= WORK_PHOTO_MAX_PER_STAGE) {
      await this.storage.deleteObjectQuietly(photo.bucket, photo.s3Key);
      throw new AppException(
        'PHOTO_LIMIT',
        `Up to ${WORK_PHOTO_MAX_PER_STAGE} ${stage.toLowerCase()} photos per job`,
        HttpStatus.CONFLICT,
      );
    }
    const result = await this.storage.verifyUploadedObject({
      bucket: photo.bucket,
      s3Key: photo.s3Key,
      declaredMime: photo.mimeType,
    });
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.ticketAttachment.update({
        where: { id: photoId },
        data: {
          scanStatus: result.scanStatus,
          sha256: result.sha256,
          sizeBytes: result.sizeBytes,
          confirmedAt: now,
        },
      });
      if (result.scanStatus === 'CLEAN') {
        await appendTicketEvent(tx, {
          ticketId,
          fromStatus: null,
          toStatus: null,
          eventType: 'WORK_PHOTO_ADDED',
          actorUserId: userId,
          actorType: 'ENGINEER',
          note: `${stage === 'BEFORE' ? 'Before photo' : 'After photo'}${photo.capturedStatus ? ' (taken offline)' : ''}`,
          visibleToCustomer: false,
          at: now,
        });
        await tx.ticket.update({ where: { id: ticketId }, data: { lastActionAt: now } });
        await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.photoAdded, {
          ticketId,
          ticketNo: t.ticketNo,
          customerUserId: t.customer.userId,
          partnerId: t.partnerId,
          engineerUserId: t.engineer?.userId ?? null,
          fromStatus: null,
          status: t.status,
          priority: t.priority,
          productLine: t.serviceCategory.code,
          eventType: 'WORK_PHOTO_ADDED',
          note: null,
          at: now.toISOString(),
        });
      }
    });
    await this.recordAudit(
      userId,
      result.scanStatus === 'CLEAN' ? 'TICKET_WORK_PHOTO_ADDED' : 'TICKET_PHOTO_QUARANTINED',
      ticketId,
      meta,
      { after: { photoId, stage, sha256: result.sha256, sizeBytes: result.sizeBytes } },
    );
    if (result.scanStatus === 'QUARANTINED') {
      throw new AppException(
        'FILE_QUARANTINED',
        'This file failed the security scan and was removed',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    return this.get(engineerId, ticketId);
  }
}
