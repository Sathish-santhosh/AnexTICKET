import { HttpStatus, Injectable } from '@nestjs/common';
import { DocumentScanStatus, Prisma, TicketStatus } from '@prisma/client';
import {
  AssignEngineerInput,
  AssignableEngineer,
  ENGINEER_ASSIGNABLE_STATUSES,
  PARTNER_STATUS_LABELS,
  PARTNER_TICKET_FILTER_STATUSES,
  Paginated,
  PartnerTicketDetail,
  PartnerTicketListQuery,
  PartnerTicketSummary,
  PreferredSlot,
  PriorityAnswers,
  ProductLine,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { toContactDto, toDeviceDto } from '../customers/customers.service';
import { TICKET_OUTBOX_TYPES, appendTicketEvent, writeTicketOutbox } from './ticket-events';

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
};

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
    };
  }

  async list(
    partnerId: string,
    query: PartnerTicketListQuery,
  ): Promise<Paginated<PartnerTicketSummary>> {
    const where: Prisma.TicketWhereInput = {
      partnerId,
      ...(query.status === 'ALL'
        ? {}
        : { status: { in: [...PARTNER_TICKET_FILTER_STATUSES[query.status]] } }),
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
    return (
      engineers
        .map((e) => ({
          id: e.id,
          fullName: e.fullName,
          anexEngineerId: e.anexEngineerId,
          hasSkill: e.skills.some((s) => s.serviceCategoryCode === productLine),
          activeJobs: jobs.get(e.id) ?? 0,
        }))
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
            deviceType: { select: { id: true, code: true, name: true } },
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
            stage: 'ISSUE',
            scanStatus: DocumentScanStatus.CLEAN,
            confirmedAt: { not: null },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!t) throw new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);

    const canAssign = ENGINEER_ASSIGNABLE_STATUSES.includes(t.status);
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
      photos: t.attachments.map((a) => ({
        id: a.id,
        fileName: a.originalName,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        uploadedAt: (a.confirmedAt ?? a.createdAt).toISOString(),
      })),
      timeline: t.events.map((e) => ({
        id: e.id,
        status: e.toStatus,
        label: e.toStatus
          ? PARTNER_STATUS_LABELS[e.toStatus]
          : (PARTNER_EVENT_LABELS[e.eventType] ?? 'Update'),
        // The allocation event's note is AnexSECURE-internal (distance, tier); its note to you is allocationNote
        note: e.eventType === 'PARTNER_ALLOCATED' ? null : e.note,
        at: e.createdAt.toISOString(),
      })),
      allocationNote: t.allocationNote,
      version: t.version,
      canAssignEngineer: canAssign,
      assignableEngineers: canAssign
        ? await this.assignableEngineers(partnerId, t.serviceCategory.code)
        : [],
    };
  }

  async assignEngineer(
    partnerId: string,
    actorUserId: string,
    ticketId: string,
    input: AssignEngineerInput,
    meta: RequestMeta,
  ): Promise<void> {
    const ticket = await this.prisma.ticket.findFirst({
      where: { id: ticketId, partnerId },
      include: {
        serviceCategory: { select: { code: true } },
        customer: { select: { userId: true } },
      },
    });
    if (!ticket)
      throw new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);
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

    const engineer = await this.prisma.engineer.findFirst({
      where: { id: input.engineerId, partnerId },
      include: {
        skills: { select: { serviceCategoryCode: true } },
        user: { select: { status: true } },
      },
    });
    const problems: string[] = [];
    if (!engineer) problems.push('Engineer not found in your company');
    else {
      if (engineer.verificationStatus !== 'VERIFIED')
        problems.push('Engineer is not verified by AnexSECURE');
      if (!engineer.isActive || engineer.user.status !== 'ACTIVE')
        problems.push('Engineer account is inactive');
      if (!engineer.skills.some((s) => s.serviceCategoryCode === ticket.serviceCategory.code)) {
        problems.push(`Engineer has no ${ticket.serviceCategory.code.replace('_', ' ')} skill`);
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
}
