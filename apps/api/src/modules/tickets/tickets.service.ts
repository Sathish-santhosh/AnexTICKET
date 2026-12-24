import { HttpStatus, Injectable } from '@nestjs/common';
import { DocumentScanStatus, Prisma, TicketStatus } from '@prisma/client';
import {
  ALLOCATABLE_STATUSES,
  COMPLETION_OTP_MAX_ATTEMPTS,
  HoldReason,
  WorkPhotoDto,
  AdminTicketDetail,
  AdminTicketListQuery,
  AdminTicketSummary,
  CUSTOMER_CANCELLABLE_STATUSES,
  canRaiseComplaint,
  CUSTOMER_STATUS_LABELS,
  CustomerTicketDetail,
  CustomerTicketSummary,
  OPEN_TICKET_STATUSES,
  PARTNER_CAPACITY_STATUSES,
  PHOTO_UPLOAD_STATUSES,
  PREFERRED_DATE_MAX_DAYS_AHEAD,
  Paginated,
  PresignTicketPhotoInput,
  PriorityAnswers,
  ProductLine,
  RateCardSnapshotLine,
  TICKET_PHOTO_MAX_COUNT,
  TICKET_STATUSES,
  TicketListQuery,
  TicketPhotoDto,
  TicketPhotoUploadTicket,
  computeTicketPriority,
  createTicketSchema,
  CloseReason,
  REALLOCATABLE_STATUSES,
} from '@anexticket/shared';
import { z } from 'zod';
import { sha256Hex } from '../../common/crypto/crypto.util';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CustomersService, toContactDto, toDeviceDto } from '../customers/customers.service';
import { sanitizeFileName } from '../storage/file-magic.util';
import { StorageService } from '../storage/storage.service';
import { toWorkPhotoDto } from './work-photos';
import { ServiceCloseService, toRatingDto, withdrawPendingQuote } from './service-close.service';
import { ComplaintsService } from './complaints.service';
import { SlaService, slaBreachedWhere, toSlaDto } from './sla.service';
import { RulesService } from '../rules/rules.service';
import {
  TICKET_OUTBOX_TYPES,
  TicketOutboxPayload,
  appendTicketEvent,
  writeTicketOutbox,
} from './ticket-events';

type CreateTicketParsed = z.output<typeof createTicketSchema>;

const IDEMPOTENCY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Pending photo uploads older than this no longer count against the limit. */
const STALE_UPLOAD_MS = 15 * 60 * 1000;
const ADMIN_FINAL_STATUSES: TicketStatus[] = ['COMPLETED', 'CLOSED', 'CANCELLED'];

const NON_STATUS_EVENT_LABELS: Record<string, string> = {
  PHOTO_ADDED: 'Photo added to your request',
  QUOTE_SENT: 'Quote for extra work',
  QUOTE_APPROVED: 'You approved the quote',
  QUOTE_REJECTED: 'You declined the quote',
  QUOTE_WITHDRAWN: 'Quote withdrawn',
  COMPLAINT_RAISED: 'Complaint raised',
  COMPLAINT_ACKNOWLEDGED: 'Complaint acknowledged',
  COMPLAINT_RESOLVED: 'Complaint resolved',
};

const ticketBaseInclude = {
  serviceCategory: { select: { code: true, name: true } },
  issueType: { select: { code: true, name: true } },
  site: { select: { id: true, label: true, addressLine: true, city: true, pincode: true } },
} satisfies Prisma.TicketInclude;

type TicketBaseRow = Prisma.TicketGetPayload<{ include: typeof ticketBaseInclude }>;

/** Today's date in India (YYYY-MM-DD). */
export function todayInIndia(now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function addDays(isoDay: string, days: number): string {
  const d = new Date(`${isoDay}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function toPhotoDto(a: {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number | null;
  confirmedAt: Date | null;
  createdAt: Date;
}): TicketPhotoDto {
  return {
    id: a.id,
    fileName: a.originalName,
    mimeType: a.mimeType,
    sizeBytes: a.sizeBytes,
    uploadedAt: (a.confirmedAt ?? a.createdAt).toISOString(),
  };
}

function cleanPhotosWhere(ticketId: string): Prisma.TicketAttachmentWhereInput {
  return { ticketId, stage: 'ISSUE', scanStatus: DocumentScanStatus.CLEAN, confirmedAt: { not: null } };
}

@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly customers: CustomersService,
    private readonly storage: StorageService,
    private readonly sla: SlaService,
    private readonly close: ServiceCloseService,
    private readonly complaints: ComplaintsService,
    private readonly rules: RulesService,
  ) {}

  // ---------------------------------------------------------------------------
  // Customer: create
  // ---------------------------------------------------------------------------

  /**
   * Creates a request and moves it straight to the AnexSECURE admin queue
   * (CREATED -> ADMIN_TRIAGE). With an Idempotency-Key, a retry returns the
   * first response instead of creating a duplicate.
   */
  async create(
    userId: string,
    input: CreateTicketParsed,
    idempotencyKey: string | undefined,
    meta: RequestMeta,
  ): Promise<CustomerTicketDetail> {
    const requestHash = sha256Hex(JSON.stringify(input));
    if (idempotencyKey) {
      const replay = await this.findIdempotentReplay(userId, idempotencyKey, requestHash);
      if (replay) return replay;
    }

    const customerId = await this.customers.requireCustomerId(userId);
    const site = await this.customers.requireOwnSite(customerId, input.siteId);
    if (input.deviceId) {
      const device = await this.customers.requireOwnDevice(customerId, input.deviceId);
      if (device.siteId !== site.id) {
        throw new AppException('DEVICE_NOT_AT_SITE', 'This device is not at the chosen site', HttpStatus.BAD_REQUEST);
      }
    }

    const issue = await this.prisma.issueType.findFirst({
      where: { code: input.issueTypeCode, isActive: true, serviceCategory: { code: input.productLine, isActive: true } },
      include: { serviceCategory: { select: { id: true, code: true, name: true } } },
    });
    if (!issue) {
      throw new AppException(
        'ISSUE_TYPE_NOT_FOUND',
        'Choose an issue from the list for this product',
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ field: 'issueTypeCode', message: 'Unknown issue for this product' }],
      );
    }

    const today = todayInIndia();
    const lastDay = addDays(today, PREFERRED_DATE_MAX_DAYS_AHEAD);
    if (input.preferredDate < today || input.preferredDate > lastDay) {
      throw new AppException(
        'VALIDATION_ERROR',
        `Choose a date from today to ${PREFERRED_DATE_MAX_DAYS_AHEAD} days ahead`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ field: 'preferredDate', message: `Must be between ${today} and ${lastDay}` }],
      );
    }

    const rateCard = await this.prisma.rateCardItem.findMany({
      where: { serviceCategoryId: issue.serviceCategory.id, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const snapshot: RateCardSnapshotLine[] = rateCard.map((r) => ({
      code: r.code,
      name: r.name,
      unit: r.unit,
      pricePaise: r.pricePaise,
    }));

    const priority = computeTicketPriority(issue.defaultPriority, input.priorityAnswers);
    const ticketId = newId();
    const now = new Date();
    const triageAt = new Date(now.getTime() + 1);
    const slaDue = await this.sla.dueTimes(priority, now);

    try {
      await this.prisma.$transaction(async (tx) => {
        const [{ nextval }] = await tx.$queryRaw<Array<{ nextval: bigint }>>`SELECT nextval('ticket_no_seq')`;
        const ticketNo = `AS-${today.slice(0, 4)}-${String(nextval).padStart(6, '0')}`;
        await tx.ticket.create({
          data: {
            id: ticketId,
            ticketNo,
            customerId,
            createdByUserId: userId,
            siteId: site.id,
            deviceId: input.deviceId ?? null,
            serviceCategoryId: issue.serviceCategory.id,
            issueTypeId: issue.id,
            priority,
            priorityAnswers: input.priorityAnswers as unknown as Prisma.InputJsonValue,
            description: input.description,
            preferredDate: new Date(`${input.preferredDate}T00:00:00.000Z`),
            preferredSlot: input.preferredSlot,
            pincode: site.pincode,
            latitude: site.latitude,
            longitude: site.longitude,
            status: TicketStatus.ADMIN_TRIAGE,
            rateCardSnapshot: snapshot as unknown as Prisma.InputJsonValue,
            rateCardAcceptedAt: now,
            lastActionAt: triageAt,
            createdAt: now,
            ...slaDue,
          },
        });
        await appendTicketEvent(tx, {
          ticketId,
          fromStatus: null,
          toStatus: TicketStatus.CREATED,
          eventType: 'CREATED',
          actorUserId: userId,
          actorType: 'CUSTOMER',
          at: now,
        });
        await appendTicketEvent(tx, {
          ticketId,
          fromStatus: TicketStatus.CREATED,
          toStatus: TicketStatus.ADMIN_TRIAGE,
          eventType: 'STATUS_CHANGED',
          actorUserId: null,
          actorType: 'SYSTEM',
          at: triageAt,
        });
        await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.created, {
          ticketId,
          ticketNo,
          customerUserId: userId,
          fromStatus: null,
          status: TicketStatus.ADMIN_TRIAGE,
          priority,
          productLine: issue.serviceCategory.code,
          eventType: 'CREATED',
          note: null,
          at: triageAt.toISOString(),
        } satisfies TicketOutboxPayload);

        if (idempotencyKey) {
          // Placeholder row; the response body is filled in below, after the commit.
          await tx.idempotencyKey.create({
            data: {
              userId,
              key: idempotencyKey,
              requestHash,
              responseStatus: 201,
              responseBody: { ticketId } as Prisma.InputJsonValue,
              expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
            },
          });
        }
      });
    } catch (err) {
      if (
        idempotencyKey &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        // A concurrent request with the same key won the race
        const replay = await this.findIdempotentReplay(userId, idempotencyKey, requestHash);
        if (replay) return replay;
      }
      throw err;
    }

    await this.audit.record({
      actorUserId: userId,
      action: 'TICKET_CREATED',
      entity: 'ticket',
      entityId: ticketId,
      after: { productLine: input.productLine, issue: input.issueTypeCode, priority, siteId: site.id },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.getForCustomer(userId, ticketId);
  }

  private async findIdempotentReplay(
    userId: string,
    key: string,
    requestHash: string,
  ): Promise<CustomerTicketDetail | null> {
    const row = await this.prisma.idempotencyKey.findUnique({ where: { userId_key: { userId, key } } });
    if (!row || row.expiresAt < new Date()) return null;
    if (row.requestHash !== requestHash) {
      throw new AppException(
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used for a different request',
        HttpStatus.CONFLICT,
      );
    }
    const ticketId = (row.responseBody as { ticketId?: string }).ticketId;
    return ticketId ? this.getForCustomer(userId, ticketId) : null;
  }

  // ---------------------------------------------------------------------------
  // Customer: read (white-label)
  // ---------------------------------------------------------------------------

  private toCustomerSummary(t: TicketBaseRow): CustomerTicketSummary {
    return {
      id: t.id,
      ticketNo: t.ticketNo,
      productLine: t.serviceCategory.code as ProductLine,
      productName: t.serviceCategory.name,
      issueName: t.issueType.name,
      priority: t.priority,
      status: t.status,
      statusLabel: CUSTOMER_STATUS_LABELS[t.status],
      siteLabel: t.site.label,
      preferredDate: isoDay(t.preferredDate),
      preferredSlot: t.preferredSlot,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.lastActionAt.toISOString(),
    };
  }

  async listForCustomer(userId: string, query: TicketListQuery): Promise<Paginated<CustomerTicketSummary>> {
    const customerId = await this.customers.requireCustomerId(userId);
    const open = OPEN_TICKET_STATUSES as TicketStatus[];
    const q = query.q?.trim();
    const where: Prisma.TicketWhereInput = {
      customerId,
      ...(query.status === 'OPEN' ? { status: { in: open } } : {}),
      ...(query.status === 'CLOSED' ? { status: { notIn: open } } : {}),
      ...(query.productLine ? { serviceCategory: { code: query.productLine } } : {}),
      ...(query.siteId ? { siteId: query.siteId } : {}),
      ...(q
        ? {
            OR: [
              { ticketNo: { contains: q, mode: 'insensitive' } },
              { issueType: { name: { contains: q, mode: 'insensitive' } } },
              { description: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({
        where,
        include: ticketBaseInclude,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return { items: rows.map((t) => this.toCustomerSummary(t)), total, page: query.page, pageSize: query.pageSize };
  }

  private async requireOwnTicket(customerId: string, ticketId: string) {
    const ticket = await this.prisma.ticket.findFirst({
      where: { id: ticketId, customerId },
      include: {
        ...ticketBaseInclude,
        device: { include: { deviceType: { select: { name: true } } } },
        engineer: { select: { fullName: true, anexEngineerId: true } },
        events: { where: { visibleToCustomer: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        attachments: { where: { stage: 'ISSUE', scanStatus: DocumentScanStatus.CLEAN, confirmedAt: { not: null } }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!ticket) {
      throw new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);
    }
    return ticket;
  }

  async getForCustomer(userId: string, ticketId: string): Promise<CustomerTicketDetail> {
    const customerId = await this.customers.requireCustomerId(userId);
    const t = await this.requireOwnTicket(customerId, ticketId);
    const complaints = await this.complaints.forCustomer(t.id);
    return {
      ...this.toCustomerSummary(t),
      description: t.description,
      priorityAnswers: t.priorityAnswers as unknown as PriorityAnswers,
      site: t.site,
      device: t.device
        ? { id: t.device.id, name: [t.device.deviceType.name, t.device.model].filter(Boolean).join(' · ') }
        : null,
      rateCard: t.rateCardSnapshot as unknown as RateCardSnapshotLine[],
      photos: t.attachments.map(toPhotoDto),
      timeline: t.events.map((e) => ({
        id: e.id,
        status: e.toStatus,
        label: e.toStatus ? CUSTOMER_STATUS_LABELS[e.toStatus] : (NON_STATUS_EVENT_LABELS[e.eventType] ?? 'Update'),
        note: e.note,
        at: e.createdAt.toISOString(),
      })),
      // White-label: first name and AnexSECURE ID only (assigned from Phase 4)
      engineer: t.engineer
        ? { firstName: t.engineer.fullName.split(/\s+/)[0], anexEngineerId: t.engineer.anexEngineerId }
        : null,
      canCancel: CUSTOMER_CANCELLABLE_STATUSES.includes(t.status),
      canAddPhotos:
        PHOTO_UPLOAD_STATUSES.includes(t.status) && t.attachments.length < TICKET_PHOTO_MAX_COUNT,
      workPhotos: await this.workPhotos(t.id),
      completion:
        t.status === 'PENDING_CONFIRMATION' || t.completedAt
          ? {
              awaitingOtp: t.status === 'PENDING_CONFIRMATION',
              attemptsLeft: Math.max(0, COMPLETION_OTP_MAX_ATTEMPTS - t.completionOtpAttempts),
              expiresAt:
                t.status === 'PENDING_CONFIRMATION' ? (t.completionOtpExpiresAt?.toISOString() ?? null) : null,
              workNotes: t.workNotes,
              completedAt: t.completedAt?.toISOString() ?? null,
              confirmedBy: (t.completionConfirmedBy as 'CUSTOMER_OTP' | 'ADMIN_OVERRIDE' | null) ?? null,
            }
          : null,
      quotes: await this.close.quotesFor(t.id, false),
      canRate: t.status === 'COMPLETED' && t.ratingStars === null,
      rating: toRatingDto(t),
      // An open complaint holds the auto-close until it is resolved
      autoCloseAt:
        t.status === 'COMPLETED' && t.completedAt && !t.isDisputed
          ? new Date(t.completedAt.getTime() + (await this.rules.closureWindowHours()) * 3600 * 1000).toISOString()
          : null,
      complaints,
      canComplain: canRaiseComplaint(
        t.status,
        t.closedAt,
        complaints.some((c) => c.status !== 'RESOLVED'),
        new Date(),
        (await this.rules.complaints()).afterCloseDays,
      ),
    };
  }

  // ---------------------------------------------------------------------------
  // Cancel (customer and admin)
  // ---------------------------------------------------------------------------

  private async transition(params: {
    ticketId: string;
    allowedFrom: TicketStatus[];
    to: TicketStatus;
    actorUserId: string;
    actorType: 'CUSTOMER' | 'ADMIN';
    note: string;
    extra?: Prisma.TicketUpdateManyMutationInput;
  }): Promise<void> {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: params.ticketId },
      include: {
        serviceCategory: { select: { code: true } },
        customer: { select: { userId: true } },
        engineer: { select: { userId: true } },
      },
    });
    if (!ticket) throw new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);
    if (!params.allowedFrom.includes(ticket.status)) {
      throw new AppException(
        'INVALID_STATUS',
        `This request can no longer be changed (${ticket.status})`,
        HttpStatus.CONFLICT,
      );
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      // Optimistic lock: fails if someone else changed the ticket since we read it
      const cancelling = params.to === TicketStatus.CANCELLED;
      const updated = await tx.ticket.updateMany({
        where: { id: ticket.id, version: ticket.version, status: ticket.status },
        data: {
          ...params.extra,
          // a cancelled request must not keep a live completion code
          ...(cancelling ? { completionOtpHash: null } : {}),
          status: params.to,
          version: { increment: 1 },
          lastActionAt: now,
        },
      });
      if (updated.count !== 1) {
        throw new AppException('CONCURRENT_UPDATE', 'The request changed meanwhile. Please reload.', HttpStatus.CONFLICT);
      }
      // A pending quote cannot be approved on a cancelled request
      if (cancelling) {
        await withdrawPendingQuote(tx, ticket.id, params.actorUserId, params.actorType, now, 'the request was cancelled');
      }
      // Leaving a partner-held status (e.g. cancel after allocation) frees one unit of capacity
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
        eventType: 'STATUS_CHANGED',
        note: params.note,
        at: now.toISOString(),
      });
    });
  }

  async cancelByCustomer(userId: string, ticketId: string, reason: string, meta: RequestMeta) {
    const customerId = await this.customers.requireCustomerId(userId);
    await this.requireOwnTicket(customerId, ticketId);
    await this.transition({
      ticketId,
      allowedFrom: [...CUSTOMER_CANCELLABLE_STATUSES] as TicketStatus[],
      to: TicketStatus.CANCELLED,
      actorUserId: userId,
      actorType: 'CUSTOMER',
      note: `Cancelled by you: ${reason}`,
      extra: { cancelReason: reason, cancelledAt: new Date() },
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'TICKET_CANCELLED_BY_CUSTOMER',
      entity: 'ticket',
      entityId: ticketId,
      reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.getForCustomer(userId, ticketId);
  }

  async cancelByAdmin(adminUserId: string, ticketId: string, reason: string, meta: RequestMeta) {
    const allowed = TICKET_STATUSES.filter((s) => !ADMIN_FINAL_STATUSES.includes(s as TicketStatus)) as TicketStatus[];
    await this.transition({
      ticketId,
      allowedFrom: allowed,
      to: TicketStatus.CANCELLED,
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      note: `Cancelled by AnexSECURE support: ${reason}`,
      extra: { cancelReason: reason, cancelledAt: new Date() },
    });
    await this.audit.record({
      actorUserId: adminUserId,
      action: 'TICKET_CANCELLED_BY_ADMIN',
      entity: 'ticket',
      entityId: ticketId,
      reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.getForAdmin(ticketId);
  }

  // ---------------------------------------------------------------------------
  // Photos (customer, issue stage)
  // ---------------------------------------------------------------------------

  async presignPhoto(
    userId: string,
    ticketId: string,
    input: PresignTicketPhotoInput,
  ): Promise<TicketPhotoUploadTicket> {
    const customerId = await this.customers.requireCustomerId(userId);
    const ticket = await this.requireOwnTicket(customerId, ticketId);
    if (!PHOTO_UPLOAD_STATUSES.includes(ticket.status)) {
      throw new AppException('INVALID_STATUS', 'Photos can only be added while the request is being reviewed', HttpStatus.CONFLICT);
    }
    const inUse = await this.prisma.ticketAttachment.count({
      where: {
        ticketId,
        stage: 'ISSUE',
        OR: [
          { scanStatus: DocumentScanStatus.CLEAN, confirmedAt: { not: null } },
          { confirmedAt: null, createdAt: { gt: new Date(Date.now() - STALE_UPLOAD_MS) } },
        ],
      },
    });
    if (inUse >= TICKET_PHOTO_MAX_COUNT) {
      throw new AppException('PHOTO_LIMIT', `Up to ${TICKET_PHOTO_MAX_COUNT} photos per request`, HttpStatus.CONFLICT);
    }
    const env = loadEnv();
    const photoId = newId();
    const s3Key = `tickets/${ticketId}/issue/${photoId}-${sanitizeFileName(input.fileName)}`;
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
        stage: 'ISSUE',
        bucket: env.S3_BUCKET_TICKET_MEDIA,
        s3Key,
        originalName: input.fileName.slice(0, 255),
        mimeType: input.mimeType,
        uploadedById: userId,
      },
    });
    return { photoId, ...upload };
  }

  async confirmPhoto(userId: string, ticketId: string, photoId: string, meta: RequestMeta) {
    const customerId = await this.customers.requireCustomerId(userId);
    const ticket = await this.requireOwnTicket(customerId, ticketId);
    const photo = await this.prisma.ticketAttachment.findFirst({ where: { id: photoId, ticketId, stage: 'ISSUE' } });
    if (!photo) throw new AppException('PHOTO_NOT_FOUND', 'Photo not found', HttpStatus.NOT_FOUND);
    if (photo.confirmedAt) return this.getForCustomer(userId, ticketId);
    if (!PHOTO_UPLOAD_STATUSES.includes(ticket.status)) {
      throw new AppException('INVALID_STATUS', 'Photos can only be added while the request is being reviewed', HttpStatus.CONFLICT);
    }
    const confirmed = await this.prisma.ticketAttachment.count({ where: cleanPhotosWhere(ticketId) });
    if (confirmed >= TICKET_PHOTO_MAX_COUNT) {
      await this.storage.deleteObjectQuietly(photo.bucket, photo.s3Key);
      throw new AppException('PHOTO_LIMIT', `Up to ${TICKET_PHOTO_MAX_COUNT} photos per request`, HttpStatus.CONFLICT);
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
          eventType: 'PHOTO_ADDED',
          actorUserId: userId,
          actorType: 'CUSTOMER',
          at: now,
        });
        await tx.ticket.update({ where: { id: ticketId }, data: { lastActionAt: now } });
        await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.photoAdded, {
          ticketId,
          ticketNo: ticket.ticketNo,
          customerUserId: userId,
          fromStatus: null,
          status: ticket.status,
          priority: ticket.priority,
          productLine: ticket.serviceCategory.code,
          eventType: 'PHOTO_ADDED',
          note: null,
          at: now.toISOString(),
        });
      }
    });
    await this.audit.record({
      actorUserId: userId,
      action: result.scanStatus === 'CLEAN' ? 'TICKET_PHOTO_ADDED' : 'TICKET_PHOTO_QUARANTINED',
      entity: 'ticket',
      entityId: ticketId,
      after: { photoId, sha256: result.sha256, sizeBytes: result.sizeBytes },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    if (result.scanStatus === 'QUARANTINED') {
      throw new AppException('FILE_QUARANTINED', 'This file failed the security scan and was removed', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    return this.getForCustomer(userId, ticketId);
  }

  /** Any clean, confirmed photo of the ticket: issue photos and the engineer's before/after photos. */
  private async photoUrl(ticketId: string, photoId: string) {
    const photo = await this.prisma.ticketAttachment.findFirst({
      where: {
        id: photoId,
        ticketId,
        stage: { in: ['ISSUE', 'BEFORE', 'AFTER'] },
        scanStatus: DocumentScanStatus.CLEAN,
        confirmedAt: { not: null },
      },
    });
    if (!photo) throw new AppException('PHOTO_NOT_FOUND', 'Photo not found', HttpStatus.NOT_FOUND);
    return this.storage.createPresignedDownloadUrl({
      bucket: photo.bucket,
      s3Key: photo.s3Key,
      downloadFileName: photo.originalName,
    });
  }

  async photoUrlForCustomer(userId: string, ticketId: string, photoId: string) {
    const customerId = await this.customers.requireCustomerId(userId);
    await this.requireOwnTicket(customerId, ticketId);
    return this.photoUrl(ticketId, photoId);
  }

  async photoUrlForAdmin(ticketId: string, photoId: string) {
    return this.photoUrl(ticketId, photoId);
  }

  /** Allocated partner only: another company's request is "not found", never "forbidden". */
  async photoUrlForPartner(partnerId: string, ticketId: string, photoId: string) {
    const owned = await this.prisma.ticket.count({ where: { id: ticketId, partnerId } });
    if (!owned) throw new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);
    return this.photoUrl(ticketId, photoId);
  }

  /** Assigned engineer only: another engineer's job is "not found". */
  async photoUrlForEngineer(engineerId: string, ticketId: string, photoId: string) {
    const owned = await this.prisma.ticket.count({ where: { id: ticketId, engineerId } });
    if (!owned) throw new AppException('TICKET_NOT_FOUND', 'Job not found', HttpStatus.NOT_FOUND);
    return this.photoUrl(ticketId, photoId);
  }

  private async workPhotos(ticketId: string): Promise<WorkPhotoDto[]> {
    const rows = await this.prisma.ticketAttachment.findMany({
      where: {
        ticketId,
        stage: { in: ['BEFORE', 'AFTER'] },
        scanStatus: DocumentScanStatus.CLEAN,
        confirmedAt: { not: null },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toWorkPhotoDto);
  }

  // ---------------------------------------------------------------------------
  // Admin: triage queue (allocation lives in TicketAllocationService)
  // ---------------------------------------------------------------------------

  async listForAdmin(query: AdminTicketListQuery): Promise<Paginated<AdminTicketSummary>> {
    let statusFilter: Prisma.TicketWhereInput = {};
    if (query.status === 'OPEN') statusFilter = { status: { in: OPEN_TICKET_STATUSES as TicketStatus[] } };
    else if (query.status && query.status !== 'ALL') {
      if (!(TICKET_STATUSES as readonly string[]).includes(query.status)) {
        throw new AppException('VALIDATION_ERROR', 'Unknown status filter', HttpStatus.UNPROCESSABLE_ENTITY, [
          { field: 'status', message: 'Unknown status' },
        ]);
      }
      statusFilter = { status: query.status as TicketStatus };
    }
    const q = query.q?.trim();
    const where: Prisma.TicketWhereInput = {
      ...statusFilter,
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.productLine ? { serviceCategory: { code: query.productLine } } : {}),
      ...(query.sla === 'BREACHED' ? { AND: [slaBreachedWhere(new Date())] } : {}),
      ...(q
        ? {
            OR: [
              { ticketNo: { contains: q, mode: 'insensitive' } },
              { pincode: { startsWith: q } },
              { customer: { user: { fullName: { contains: q, mode: 'insensitive' } } } },
              { customer: { user: { phone: { contains: q } } } },
              { customer: { companyName: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({
        where,
        include: {
          ...ticketBaseInclude,
          site: { select: { id: true, label: true, addressLine: true, city: true, pincode: true } },
          customer: { select: { accountType: true, companyName: true, user: { select: { fullName: true } } } },
          partner: { select: { legalName: true, tradeName: true } },
          _count: { select: { attachments: { where: { stage: 'ISSUE', scanStatus: 'CLEAN', confirmedAt: { not: null } } } } },
        },
        // Most urgent first, then oldest first (FIFO inside a priority)
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    const now = Date.now();
    return {
      items: rows.map((t) => ({
        id: t.id,
        ticketNo: t.ticketNo,
        productLine: t.serviceCategory.code as ProductLine,
        issueName: t.issueType.name,
        priority: t.priority,
        status: t.status,
        customerName: t.customer.user.fullName,
        customerType: t.customer.accountType,
        companyName: t.customer.companyName,
        city: t.site.city,
        pincode: t.pincode,
        photoCount: t._count.attachments,
        preferredDate: isoDay(t.preferredDate),
        preferredSlot: t.preferredSlot,
        createdAt: t.createdAt.toISOString(),
        ageMinutes: Math.max(0, Math.floor((now - t.createdAt.getTime()) / 60000)),
        partnerName: t.partner ? t.partner.tradeName || t.partner.legalName : null,
        sla: toSlaDto(t),
        disputed: t.isDisputed,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getForAdmin(ticketId: string): Promise<AdminTicketDetail> {
    const t = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      include: {
        ...ticketBaseInclude,
        site: { include: { contacts: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] } } },
        customer: { include: { user: { select: { id: true, fullName: true, phone: true, email: true } } } },
        device: {
          include: {
            site: { select: { label: true } },
            deviceType: { select: { id: true, code: true, name: true, serviceCategoryCode: true } },
            brand: { select: { id: true, code: true, name: true } },
          },
        },
        events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        attachments: { where: cleanPhotosWhere(ticketId), orderBy: { createdAt: 'asc' } },
        partner: { select: { id: true, legalName: true, tradeName: true, tier: true } },
        engineer: { select: { id: true, fullName: true, anexEngineerId: true, phone: true } },
      },
    });
    if (!t) throw new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);
    const actorIds = [
      ...new Set(
        [...t.events.map((e) => e.actorUserId), t.allocatedByUserId].filter((v): v is string => Boolean(v)),
      ),
    ];
    const actors = await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true } });
    const actorName = new Map(actors.map((a) => [a.id, a.fullName]));
    return {
      id: t.id,
      ticketNo: t.ticketNo,
      productLine: t.serviceCategory.code as ProductLine,
      issueName: t.issueType.name,
      priority: t.priority,
      status: t.status,
      customerName: t.customer.user.fullName,
      customerType: t.customer.accountType,
      companyName: t.customer.companyName,
      city: t.site.city,
      pincode: t.pincode,
      photoCount: t.attachments.length,
      preferredDate: isoDay(t.preferredDate),
      preferredSlot: t.preferredSlot,
      createdAt: t.createdAt.toISOString(),
      ageMinutes: Math.max(0, Math.floor((Date.now() - t.createdAt.getTime()) / 60000)),
      description: t.description,
      priorityAnswers: t.priorityAnswers as unknown as PriorityAnswers,
      customer: {
        userId: t.customer.user.id,
        fullName: t.customer.user.fullName,
        phone: t.customer.user.phone,
        email: t.customer.user.email,
        accountType: t.customer.accountType,
        companyName: t.customer.companyName,
      },
      site: {
        id: t.site.id,
        label: t.site.label,
        addressLine: t.site.addressLine,
        landmark: t.site.landmark,
        city: t.site.city,
        district: t.site.district,
        state: t.site.state,
        pincode: t.site.pincode,
        latitude: t.site.latitude,
        longitude: t.site.longitude,
        contacts: t.site.contacts.map(toContactDto),
      },
      device: t.device ? toDeviceDto(t.device) : null,
      rateCard: t.rateCardSnapshot as unknown as RateCardSnapshotLine[],
      rateCardAcceptedAt: t.rateCardAcceptedAt.toISOString(),
      photos: t.attachments.map(toPhotoDto),
      timeline: t.events.map((e) => ({
        id: e.id,
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        eventType: e.eventType,
        actorType: e.actorType,
        actorName: e.actorUserId ? (actorName.get(e.actorUserId) ?? null) : null,
        note: e.note,
        visibleToCustomer: e.visibleToCustomer,
        at: e.createdAt.toISOString(),
      })),
      cancelReason: t.cancelReason,
      canCancel: !ADMIN_FINAL_STATUSES.includes(t.status),
      partnerName: t.partner ? t.partner.tradeName || t.partner.legalName : null,
      version: t.version,
      allocation:
        t.partner && t.allocatedAt
          ? {
              partnerId: t.partner.id,
              partnerName: t.partner.tradeName || t.partner.legalName,
              legalName: t.partner.legalName,
              tier: t.partner.tier,
              allocatedAt: t.allocatedAt.toISOString(),
              allocatedByName: t.allocatedByUserId ? (actorName.get(t.allocatedByUserId) ?? null) : null,
              note: t.allocationNote,
            }
          : null,
      canAllocate: ALLOCATABLE_STATUSES.includes(t.status),
      canReallocate: Boolean(t.partnerId) && REALLOCATABLE_STATUSES.includes(t.status),
      engineer: t.engineer,
      field: {
        workPhotos: await this.workPhotos(t.id),
        hold:
          t.status === 'ON_HOLD' && t.holdReason
            ? { reason: t.holdReason as HoldReason, note: t.holdNote }
            : null,
        workNotes: t.workNotes,
        reachedAt: t.reachedAt?.toISOString() ?? null,
        reachedDistanceM: t.reachedDistanceM,
        completionOtpSentAt: t.completionOtpSentAt?.toISOString() ?? null,
        completionOtpAttempts: t.completionOtpAttempts,
        completedAt: t.completedAt?.toISOString() ?? null,
        completionOverrideReason: t.completionOverrideReason,
        canOverrideCompletion: t.status === 'PENDING_CONFIRMATION',
      },
      sla: toSlaDto(t),
      quotes: await this.close.quotesFor(t.id),
      rating: toRatingDto(t),
      closeReason: (t.closeReason as CloseReason | null) ?? null,
      disputed: t.isDisputed,
      complaints: await this.complaints.forAdmin(t.id),
    };
  }
}
