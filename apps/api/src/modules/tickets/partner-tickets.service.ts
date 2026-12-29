import { HttpStatus, Injectable } from '@nestjs/common';
import { DocumentScanStatus, Prisma, TicketStatus } from '@prisma/client';
import {
  AssignEngineerInput,
  AssignableEngineer,
  ChangeEngineerInput,
  ENGINEER_ASSIGNABLE_STATUSES,
  ENGINEER_CHANGEABLE_STATUSES,
  RETURNABLE_STATUSES,
  ReturnToAdminInput,
  HOLD_REASON_LABELS,
  HoldReason,
  PARTNER_STATUS_LABELS,
  PARTNER_TICKET_FILTER_STATUSES,
  Paginated,
  PartnerTicketDetail,
  PartnerTicketListQuery,
  PartnerTicketSummary,
  PreferredSlot,
  PriorityAnswers,
  ProductLine,
  distanceMeters,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { toContactDto, toDeviceDto } from '../customers/customers.service';
import { TICKET_OUTBOX_TYPES, appendTicketEvent, writeTicketOutbox } from './ticket-events';
import { toWorkPhotoDto } from './work-photos';
import { SLA_MISSED_WHERE, SlaService, slaBreachedWhere, stampIfLate, toSlaDto } from './sla.service';
import { istDateStart } from '../self-service/ist-time';
import { toQuoteDto, toRatingDto, withdrawPendingQuote } from './service-close.service';

/** Statuses in which an engineer is busy with a request. */
const ENGINEER_BUSY_STATUSES: TicketStatus[] = [
  'ENGINEER_ASSIGNED',
  'ON_THE_WAY',
  'REACHED',
  'IN_PROGRESS',
  'ON_HOLD',
  'PENDING_CONFIRMATION',
];

/** Non-status timeline events the partner desk may see, with their wording. */
const PARTNER_EVENT_LABELS: Record<string, string> = {
  PHOTO_ADDED: 'Customer added a photo',
  PARTNER_ALLOCATED: 'Allocated to you by AnexSECURE',
  WORK_PHOTO_ADDED: 'Engineer added a work photo',
  QUOTE_SENT: 'Engineer sent a quote',
  QUOTE_APPROVED: 'Customer approved the quote',
  QUOTE_REJECTED: 'Customer declined the quote',
  QUOTE_WITHDRAWN: 'Quote withdrawn',
  SLA_BREACHED: 'Target time missed',
  SLA_REMINDER: 'Target time reminder',
  SLA_ESCALATED: 'Escalated by AnexSECURE',
  COMPLETION_OTP_RESENT: 'Completion OTP sent again',
  COMPLETION_OTP_FAILED: 'Wrong completion OTP entered',
  ENGINEER_CHANGED: 'Engineer changed',
  WORK_NOTE_ADDED: 'Engineer added a note',
  COMPLAINT_RAISED: 'Customer raised a complaint (handled by AnexSECURE)',
  COMPLAINT_ACKNOWLEDGED: 'AnexSECURE acknowledged the complaint',
  COMPLAINT_RESOLVED: 'AnexSECURE resolved the complaint',
};

/** Phase 4f: the partner sees that a complaint exists, never its text or AnexSECURE's reply. */
const NOTE_HIDDEN_FROM_PARTNER = new Set(['PARTNER_ALLOCATED', 'COMPLAINT_RAISED', 'COMPLAINT_ACKNOWLEDGED', 'COMPLAINT_RESOLVED']);

const summaryInclude = {
  serviceCategory: { select: { code: true } },
  issueType: { select: { name: true } },
  site: { select: { city: true } },
  engineer: { select: { id: true, fullName: true, anexEngineerId: true, phone: true } },
} satisfies Prisma.TicketInclude;

type SummaryRow = Prisma.TicketGetPayload<{ include: typeof summaryInclude }>;

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

/**
 * Partner desk (Phase 4b): the requests AnexSECURE allocated to this company,
 * and engineer assignment (ALLOCATED -> ENGINEER_ASSIGNED). Every query is
 * scoped by partnerId: another company's request reads as "not found".
 */
@Injectable()
export class PartnerTicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sla: SlaService,
  ) {}

  private toSummary(t: SummaryRow): PartnerTicketSummary {
    return {
      id: t.id,
      ticketNo: t.ticketNo,
      productLine: t.serviceCategory.code as ProductLine,
      issueName: t.issueType.name,
      priority: t.priority,
      status: t.status,
      statusLabel: PARTNER_STATUS_LABELS[t.status],
      city: t.site.city,
      pincode: t.pincode,
      preferredDate: isoDay(t.preferredDate),
      preferredSlot: t.preferredSlot as PreferredSlot,
      allocatedAt: t.allocatedAt?.toISOString() ?? null,
      minutesSinceAllocation: t.allocatedAt
        ? Math.max(0, Math.floor((Date.now() - t.allocatedAt.getTime()) / 60000))
        : null,
      engineer: t.engineer,
      sla: toSlaDto(t),
      disputed: t.isDisputed,
    };
  }

  async list(
    partnerId: string,
    query: PartnerTicketListQuery,
  ): Promise<Paginated<PartnerTicketSummary>> {
    const q = query.q?.trim();
    const and: Prisma.TicketWhereInput[] = [];
    if (query.sla === 'BREACHED') and.push(slaBreachedWhere(new Date()));
    if (query.sla === 'MISSED') and.push(SLA_MISSED_WHERE);
    if (q) {
      and.push({
        OR: [
          { ticketNo: { contains: q, mode: 'insensitive' } },
          { pincode: { startsWith: q } },
          { site: { city: { contains: q, mode: 'insensitive' } } },
          { customer: { user: { fullName: { contains: q, mode: 'insensitive' } } } },
          { customer: { companyName: { contains: q, mode: 'insensitive' } } },
        ],
      });
    }
    const where: Prisma.TicketWhereInput = {
      partnerId,
      ...(query.status === 'ALL'
        ? {}
        : { status: { in: [...PARTNER_TICKET_FILTER_STATUSES[query.status]] } }),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.productLine ? { serviceCategory: { code: query.productLine } } : {}),
      ...(query.engineerId === 'UNASSIGNED'
        ? { engineerId: null }
        : query.engineerId
          ? { engineerId: query.engineerId }
          : {}),
      ...(query.from || query.to
        ? {
            allocatedAt: {
              ...(query.from ? { gte: istDateStart(query.from) } : {}),
              ...(query.to ? { lt: istDateStart(query.to, 1) } : {}),
            },
          }
        : {}),
      ...(and.length ? { AND: and } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({
        where,
        include: summaryInclude,
        // Most urgent first, then the longest waiting since allocation
        orderBy: [{ priority: 'asc' }, { allocatedAt: 'asc' }, { createdAt: 'asc' }],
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

  private async assignableEngineers(
    partnerId: string,
    productLine: string,
    site?: { latitude: number; longitude: number },
  ): Promise<AssignableEngineer[]> {
    const engineers = await this.prisma.engineer.findMany({
      where: {
        partnerId,
        isActive: true,
        verificationStatus: 'VERIFIED',
        user: { status: 'ACTIVE' },
      },
      include: { skills: { select: { serviceCategoryCode: true } } },
      orderBy: { fullName: 'asc' },
    });
    if (engineers.length === 0) return [];
    const busy = await this.prisma.ticket.groupBy({
      by: ['engineerId'],
      where: {
        engineerId: { in: engineers.map((e) => e.id) },
        status: { in: ENGINEER_BUSY_STATUSES },
      },
      _count: { _all: true },
    });
    const jobs = new Map(busy.map((b) => [b.engineerId, b._count._all]));
    const ids = engineers.map((e) => e.id);
    const [done, currentSites, coverage] = await Promise.all([
      this.prisma.ticket.groupBy({
        by: ['engineerId'],
        where: { engineerId: { in: ids }, status: { in: ['COMPLETED', 'CLOSED'] } },
        _count: { _all: true },
        _avg: { ratingStars: true },
      }),
      site
        ? this.prisma.ticket.findMany({
            where: { engineerId: { in: ids }, status: { in: ENGINEER_BUSY_STATUSES } },
            select: { engineerId: true, latitude: true, longitude: true },
            orderBy: { updatedAt: 'desc' },
          })
        : Promise.resolve([]),
      site
        ? this.prisma.partnerCoverage.findMany({
            where: { partnerId },
            select: { pincode: true, latitude: true, longitude: true },
          })
        : Promise.resolve([]),
    ]);
    const doneMap = new Map(done.map((d) => [d.engineerId, d]));
    const current = new Map<string, { latitude: number; longitude: number }>();
    for (const c of currentSites) if (c.engineerId && !current.has(c.engineerId)) current.set(c.engineerId, c);
    const km = (p: { latitude: number; longitude: number }) =>
      site ? Math.round(distanceMeters(p, site) / 100) / 10 : null;
    const nearestBase = coverage.length && site ? Math.min(...coverage.map((c) => km(c) ?? Infinity)) : null;
    const position = (e: (typeof engineers)[number]): Pick<AssignableEngineer, 'distanceKm' | 'distanceFrom'> => {
      if (!site) return { distanceKm: null, distanceFrom: null };
      const job = current.get(e.id);
      if (job) return { distanceKm: km(job), distanceFrom: 'CURRENT_JOB' };
      const home = e.pincode ? coverage.find((c) => c.pincode === e.pincode) : undefined;
      if (home) return { distanceKm: km(home), distanceFrom: 'HOME_AREA' };
      if (nearestBase !== null && Number.isFinite(nearestBase)) return { distanceKm: nearestBase, distanceFrom: 'BASE' };
      return { distanceKm: null, distanceFrom: null };
    };
    return (
      engineers
        .map((e) => {
          const d = doneMap.get(e.id);
          const avg = d?._avg.ratingStars;
          return {
            id: e.id,
            fullName: e.fullName,
            anexEngineerId: e.anexEngineerId,
            hasSkill: e.skills.some((s) => s.serviceCategoryCode === productLine),
            activeJobs: jobs.get(e.id) ?? 0,
            city: e.city,
            pincode: e.pincode,
            experienceYears: e.experienceYears,
            completedTotal: d?._count._all ?? 0,
            ratingAvg: avg === null || avg === undefined ? null : Math.round(avg * 10) / 10,
            ...position(e),
          };
        })
        // Skilled first, then the least busy
        .sort((a, b) => Number(b.hasSkill) - Number(a.hasSkill) || a.activeJobs - b.activeJobs)
    );
  }

  async get(partnerId: string, ticketId: string): Promise<PartnerTicketDetail> {
    const t = await this.prisma.ticket.findFirst({
      where: { id: ticketId, partnerId },
      include: {
        ...summaryInclude,
        site: { include: { contacts: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] } } },
        customer: {
          select: { companyName: true, user: { select: { fullName: true, phone: true } } },
        },
        device: {
          include: {
            site: { select: { label: true } },
            deviceType: { select: { id: true, code: true, name: true, serviceCategoryCode: true } },
            brand: { select: { id: true, code: true, name: true } },
          },
        },
        events: {
          where: {
            OR: [
              { visibleToCustomer: true },
              { eventType: { in: Object.keys(PARTNER_EVENT_LABELS) } },
            ],
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
        attachments: {
          where: {
            stage: { in: ['ISSUE', 'BEFORE', 'AFTER'] },
            scanStatus: DocumentScanStatus.CLEAN,
            confirmedAt: { not: null },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!t) throw new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);

    const canAssign = ENGINEER_ASSIGNABLE_STATUSES.includes(t.status);
    const canChange = ENGINEER_CHANGEABLE_STATUSES.includes(t.status);
    // Internal events from before this partner's allocation (another desk's, an earlier allocation) are
    // not theirs to see; system SLA events about the request itself are
    const since = t.allocatedAt?.getTime() ?? 0;
    const events = t.events.filter(
      (e) => e.visibleToCustomer || e.actorType === 'SYSTEM' || e.createdAt.getTime() >= since,
    );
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
      photos: t.attachments.filter((a) => a.stage === 'ISSUE').map((a) => ({
        id: a.id,
        fileName: a.originalName,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        uploadedAt: (a.confirmedAt ?? a.createdAt).toISOString(),
      })),
      timeline: events.map((e) => ({
        id: e.id,
        status: e.toStatus,
        label: e.toStatus
          ? PARTNER_STATUS_LABELS[e.toStatus]
          : (PARTNER_EVENT_LABELS[e.eventType] ?? 'Update'),
        // The allocation event's note is AnexSECURE-internal (distance, tier); its note to you is allocationNote
        note: NOTE_HIDDEN_FROM_PARTNER.has(e.eventType) ? null : e.note,
        at: e.createdAt.toISOString(),
      })),
      allocationNote: t.allocationNote,
      version: t.version,
      canAssignEngineer: canAssign,
      canChangeEngineer: canChange,
      canReturnToAdmin: RETURNABLE_STATUSES.includes(t.status),
      assignableEngineers:
        canAssign || canChange
          ? (await this.assignableEngineers(partnerId, t.serviceCategory.code, { latitude: t.latitude, longitude: t.longitude })).filter((e) => e.id !== t.engineerId)
          : [],
      field: {
        workPhotos: t.attachments.filter((a) => a.stage !== 'ISSUE').map(toWorkPhotoDto),
        hold:
          t.status === 'ON_HOLD' && t.holdReason
            ? {
                reason: t.holdReason as HoldReason,
                reasonLabel: HOLD_REASON_LABELS[t.holdReason as HoldReason] ?? t.holdReason,
                note: t.holdNote,
              }
            : null,
        workNotes: t.workNotes,
        reachedAt: t.reachedAt?.toISOString() ?? null,
        reachedDistanceM: t.reachedDistanceM,
        completionOtpSentAt: t.completionOtpSentAt?.toISOString() ?? null,
        completedAt: t.completedAt?.toISOString() ?? null,
        // The override reason stays AnexSECURE-internal
        confirmedBy: (t.completionConfirmedBy as 'CUSTOMER_OTP' | 'ADMIN_OVERRIDE' | null) ?? null,
      },
      quotes: (
        await this.prisma.ticketQuote.findMany({ where: { ticketId: t.id }, orderBy: { quoteNo: 'desc' } })
      ).map(toQuoteDto),
      rating: toRatingDto(t),
    };
  }

  async assignEngineer(
    partnerId: string,
    actorUserId: string,
    ticketId: string,
    input: AssignEngineerInput,
    meta: RequestMeta,
  ): Promise<void> {
    const ticket = await this.loadOwnTicket(partnerId, ticketId);
    if (!ENGINEER_ASSIGNABLE_STATUSES.includes(ticket.status)) {
      throw new AppException(
        'INVALID_STATUS',
        `An engineer can only be assigned to a newly allocated request (this one is ${PARTNER_STATUS_LABELS[ticket.status].toLowerCase()})`,
        HttpStatus.CONFLICT,
      );
    }
    if (input.expectedVersion !== undefined && input.expectedVersion !== ticket.version) {
      throw new AppException(
        'CONCURRENT_UPDATE',
        'The request changed meanwhile. Please reload.',
        HttpStatus.CONFLICT,
      );
    }

    const engineer = await this.requireEligibleEngineer(partnerId, input.engineerId, ticket.serviceCategory.code);

    // Customer-facing wording: AnexSECURE certified engineer, first name + ID only (white-label)
    const customerNote = `Your engineer: ${firstName(engineer.fullName)} (AnexSECURE ID ${engineer.anexEngineerId})`;
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.updateMany({
        where: { id: ticket.id, partnerId, version: ticket.version, status: ticket.status },
        data: {
          status: TicketStatus.ENGINEER_ASSIGNED,
          engineerId: engineer.id,
          version: { increment: 1 },
          lastActionAt: now,
          ...stampIfLate('ASSIGN', ticket, now),
        },
      });
      if (updated.count !== 1) {
        throw new AppException(
          'CONCURRENT_UPDATE',
          'The request changed meanwhile. Please reload.',
          HttpStatus.CONFLICT,
        );
      }
      await appendTicketEvent(tx, {
        ticketId: ticket.id,
        fromStatus: ticket.status,
        toStatus: TicketStatus.ENGINEER_ASSIGNED,
        eventType: 'STATUS_CHANGED',
        actorUserId,
        actorType: 'PARTNER_USER',
        note: customerNote,
        at: now,
      });
      await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.statusChanged, {
        ticketId: ticket.id,
        ticketNo: ticket.ticketNo,
        customerUserId: ticket.customer.userId,
        partnerId,
        engineerUserId: engineer.userId,
        fromStatus: ticket.status,
        status: TicketStatus.ENGINEER_ASSIGNED,
        priority: ticket.priority,
        productLine: ticket.serviceCategory.code,
        eventType: 'ENGINEER_ASSIGNED',
        note: customerNote,
        at: now.toISOString(),
      });
    });

    await this.audit.record({
      actorUserId,
      action: 'TICKET_ENGINEER_ASSIGNED',
      entity: 'ticket',
      entityId: ticket.id,
      before: { status: ticket.status, engineerId: ticket.engineerId },
      after: { status: TicketStatus.ENGINEER_ASSIGNED, engineerId: engineer.id, partnerId },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  private async loadOwnTicket(partnerId: string, ticketId: string) {
    const ticket = await this.prisma.ticket.findFirst({
      where: { id: ticketId, partnerId },
      include: {
        serviceCategory: { select: { code: true } },
        customer: { select: { userId: true } },
        engineer: { select: { id: true, userId: true, fullName: true } },
        partner: { select: { legalName: true, tradeName: true } },
      },
    });
    if (!ticket) throw new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);
    return ticket;
  }

  private requireVersion(ticket: { version: number }, expectedVersion: number | undefined): void {
    if (expectedVersion !== undefined && expectedVersion !== ticket.version) {
      throw new AppException('CONCURRENT_UPDATE', 'The request changed meanwhile. Please reload.', HttpStatus.CONFLICT);
    }
  }

  /** Verified, active, skilled engineer of this partner, or 422 with every problem. */
  private async requireEligibleEngineer(partnerId: string, engineerId: string, productLine: string) {
    const engineer = await this.prisma.engineer.findFirst({
      where: { id: engineerId, partnerId },
      include: {
        skills: { select: { serviceCategoryCode: true } },
        user: { select: { status: true } },
      },
    });
    const problems: string[] = [];
    if (!engineer) problems.push('Engineer not found in your company');
    else {
      if (engineer.verificationStatus !== 'VERIFIED') problems.push('Engineer is not verified by AnexSECURE');
      if (!engineer.isActive || engineer.user.status !== 'ACTIVE') problems.push('Engineer account is inactive');
      if (!engineer.skills.some((s) => s.serviceCategoryCode === productLine)) {
        problems.push(`Engineer has no ${productLine.replace('_', ' ')} skill`);
      }
    }
    if (!engineer || problems.length > 0) {
      throw new AppException(
        'ENGINEER_NOT_ELIGIBLE',
        problems.join('; '),
        HttpStatus.UNPROCESSABLE_ENTITY,
        problems.map((message) => ({ field: 'engineerId', message })),
      );
    }
    return engineer;
  }

  /**
   * Phase 4e: hands the job to another engineer of the same company.
   * Allowed before on-site work starts, or while the job is on hold; the job
   * goes back to ENGINEER_ASSIGNED for the new engineer, the old one loses it,
   * a pending quote is withdrawn and the SLA clocks keep running.
   */
  async changeEngineer(
    partnerId: string,
    actorUserId: string,
    ticketId: string,
    input: ChangeEngineerInput,
    meta: RequestMeta,
  ): Promise<void> {
    const ticket = await this.loadOwnTicket(partnerId, ticketId);
    if (!ENGINEER_CHANGEABLE_STATUSES.includes(ticket.status)) {
      throw new AppException(
        'INVALID_STATUS',
        ticket.status === 'REACHED' || ticket.status === 'IN_PROGRESS'
          ? 'The engineer is working on site. Ask them to put the job on hold first.'
          : `The engineer cannot be changed now (${PARTNER_STATUS_LABELS[ticket.status].toLowerCase()})`,
        HttpStatus.CONFLICT,
      );
    }
    this.requireVersion(ticket, input.expectedVersion);
    if (ticket.engineerId === input.engineerId) {
      throw new AppException('SAME_ENGINEER', 'This engineer already has the job', HttpStatus.UNPROCESSABLE_ENTITY, [
        { field: 'engineerId', message: 'Choose a different engineer' },
      ]);
    }
    const engineer = await this.requireEligibleEngineer(partnerId, input.engineerId, ticket.serviceCategory.code);
    const now = new Date();
    // Leaving ON_HOLD gives back the paused completion time, as a resume would
    const slaShift = ticket.status === 'ON_HOLD' ? await this.sla.resumeShift(ticket, now) : {};
    const customerNote = `Your engineer has changed: ${firstName(engineer.fullName)} (AnexSECURE ID ${engineer.anexEngineerId})`;

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.updateMany({
        where: { id: ticket.id, partnerId, version: ticket.version, status: ticket.status },
        data: {
          ...slaShift,
          status: TicketStatus.ENGINEER_ASSIGNED,
          engineerId: engineer.id,
          holdReason: null,
          holdNote: null,
          version: { increment: 1 },
          lastActionAt: now,
        },
      });
      if (updated.count !== 1) {
        throw new AppException('CONCURRENT_UPDATE', 'The request changed meanwhile. Please reload.', HttpStatus.CONFLICT);
      }
      await withdrawPendingQuote(tx, ticket.id, actorUserId, 'PARTNER_USER', now);
      await appendTicketEvent(tx, {
        ticketId: ticket.id,
        fromStatus: null,
        toStatus: null,
        eventType: 'ENGINEER_CHANGED',
        actorUserId,
        actorType: 'PARTNER_USER',
        note: `${ticket.engineer?.fullName ?? 'Previous engineer'} -> ${engineer.fullName}: ${input.reason}`,
        visibleToCustomer: false,
        at: now,
      });
      await appendTicketEvent(tx, {
        ticketId: ticket.id,
        fromStatus: ticket.status,
        toStatus: TicketStatus.ENGINEER_ASSIGNED,
        eventType: 'STATUS_CHANGED',
        actorUserId,
        actorType: 'PARTNER_USER',
        note: customerNote,
        at: new Date(now.getTime() + 1),
      });
      await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.statusChanged, {
        ticketId: ticket.id,
        ticketNo: ticket.ticketNo,
        customerUserId: ticket.customer.userId,
        partnerId,
        engineerUserId: engineer.userId,
        previousEngineerUserId: ticket.engineer?.userId ?? null,
        fromStatus: ticket.status,
        status: TicketStatus.ENGINEER_ASSIGNED,
        priority: ticket.priority,
        productLine: ticket.serviceCategory.code,
        // Same alert as a first assignment: the new engineer is told about the job
        eventType: 'ENGINEER_ASSIGNED',
        note: customerNote,
        at: now.toISOString(),
      });
    });

    await this.audit.record({
      actorUserId,
      action: 'TICKET_ENGINEER_CHANGED',
      entity: 'ticket',
      entityId: ticket.id,
      before: { status: ticket.status, engineerId: ticket.engineerId },
      after: { status: TicketStatus.ENGINEER_ASSIGNED, engineerId: engineer.id, partnerId },
      reason: input.reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  /**
   * Phase 4e: the desk cannot serve the request (before the visit begins).
   * It goes back to the AnexSECURE queue (ADMIN_TRIAGE) for a new allocation;
   * this partner's capacity is released and it loses access.
   */
  async returnToAdmin(
    partnerId: string,
    actorUserId: string,
    ticketId: string,
    input: ReturnToAdminInput,
    meta: RequestMeta,
  ): Promise<void> {
    const ticket = await this.loadOwnTicket(partnerId, ticketId);
    if (!RETURNABLE_STATUSES.includes(ticket.status)) {
      throw new AppException(
        'INVALID_STATUS',
        'The visit has already begun. Contact AnexSECURE operations to move this request.',
        HttpStatus.CONFLICT,
      );
    }
    this.requireVersion(ticket, input.expectedVersion);
    const now = new Date();
    const partnerName = ticket.partner?.tradeName || ticket.partner?.legalName || 'Partner';
    const customerNote = "We're arranging the right engineer for your visit";

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.updateMany({
        where: { id: ticket.id, partnerId, version: ticket.version, status: ticket.status },
        data: {
          status: TicketStatus.ADMIN_TRIAGE,
          partnerId: null,
          engineerId: null,
          allocatedAt: null,
          allocatedByUserId: null,
          allocationNote: null,
          version: { increment: 1 },
          lastActionAt: now,
        },
      });
      if (updated.count !== 1) {
        throw new AppException('CONCURRENT_UPDATE', 'The request changed meanwhile. Please reload.', HttpStatus.CONFLICT);
      }
      await tx.$executeRaw`
        UPDATE partners SET open_ticket_count = GREATEST(open_ticket_count - 1, 0), updated_at = now()
         WHERE id = ${partnerId}::uuid`;
      await appendTicketEvent(tx, {
        ticketId: ticket.id,
        fromStatus: null,
        toStatus: null,
        eventType: 'PARTNER_RETURNED',
        actorUserId,
        actorType: 'PARTNER_USER',
        note: `Returned by ${partnerName}: ${input.reason}`,
        visibleToCustomer: false,
        at: now,
      });
      await appendTicketEvent(tx, {
        ticketId: ticket.id,
        fromStatus: ticket.status,
        toStatus: TicketStatus.ADMIN_TRIAGE,
        eventType: 'STATUS_CHANGED',
        actorUserId,
        actorType: 'PARTNER_USER',
        note: customerNote,
        at: new Date(now.getTime() + 1),
      });
      await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.statusChanged, {
        ticketId: ticket.id,
        ticketNo: ticket.ticketNo,
        customerUserId: ticket.customer.userId,
        partnerId: null,
        engineerUserId: null,
        previousPartnerId: partnerId,
        previousEngineerUserId: ticket.engineer?.userId ?? null,
        fromStatus: ticket.status,
        status: TicketStatus.ADMIN_TRIAGE,
        priority: ticket.priority,
        productLine: ticket.serviceCategory.code,
        eventType: 'PARTNER_RETURNED',
        note: customerNote,
        at: now.toISOString(),
      });
    });

    await this.audit.record({
      actorUserId,
      action: 'TICKET_RETURNED_BY_PARTNER',
      entity: 'ticket',
      entityId: ticket.id,
      before: { status: ticket.status, partnerId, engineerId: ticket.engineerId },
      after: { status: TicketStatus.ADMIN_TRIAGE, partnerId: null },
      reason: input.reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }
}
