import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, TicketStatus } from '@prisma/client';
import {
  ALLOCATABLE_STATUSES,
  ALLOCATION_MAX_RING_KM,
  AllocateTicketInput,
  INELIGIBLE_REASON_LABELS,
  IneligibleReason,
  PartnerCandidate,
  PartnerCandidatesResponse,
  PartnerTier,
  Priority,
  ProductLine,
  REALLOCATABLE_STATUSES,
  ReallocateTicketInput,
  ringForDistanceKm,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TiersService } from '../catalog/tiers.service';
import { withdrawPendingQuote } from './service-close.service';
import { SlaService } from './sla.service';
import { TICKET_OUTBOX_TYPES, appendTicketEvent, writeTicketOutbox } from './ticket-events';

interface CandidateRow {
  partner_id: string;
  legal_name: string;
  trade_name: string | null;
  tier: PartnerTier;
  city: string | null;
  pincode: string | null;
  approval_status: string;
  status: string;
  documents_valid: boolean;
  max_open_tickets: number;
  open_ticket_count: number;
  max_radius_km: number;
  rating_avg: number;
  distance_km: number;
  pincode_match: boolean;
  covers_site: boolean;
  has_service: boolean;
  verified_engineers: number;
  blocked: boolean;
}

/** Applies the v4.0 allocation rules (spec §2.2) to one nearby partner. */
export function ineligibleReasons(row: CandidateRow): IneligibleReason[] {
  const reasons: IneligibleReason[] = [];
  if (row.approval_status !== 'APPROVED') reasons.push('NOT_APPROVED');
  if (row.status !== 'ACTIVE') reasons.push('NOT_ACTIVE');
  if (!row.documents_valid) reasons.push('DOCUMENTS_INVALID');
  if (!row.has_service) reasons.push('NO_SERVICE_FOR_PRODUCT');
  // Inside a coverage circle, a coverage pincode, or within the partner's tier travel radius
  if (!(row.pincode_match || row.covers_site || row.distance_km <= row.max_radius_km)) {
    reasons.push('OUTSIDE_SERVICE_RADIUS');
  }
  if (row.open_ticket_count >= row.max_open_tickets) reasons.push('AT_CAPACITY');
  if (row.verified_engineers < 1) reasons.push('NO_VERIFIED_ENGINEER');
  if (row.blocked) reasons.push('BLOCKED_FOR_CUSTOMER');
  return reasons;
}

function toCandidate(row: CandidateRow, rings: readonly number[]): PartnerCandidate {
  const reasons = ineligibleReasons(row);
  const distanceKm = Math.round(row.distance_km * 10) / 10;
  return {
    partnerId: row.partner_id,
    displayName: row.trade_name || row.legal_name,
    legalName: row.legal_name,
    tier: row.tier,
    city: row.city,
    pincode: row.pincode,
    distanceKm,
    // A pincode match can sit just past 50 km from the coverage centre: keep it in the outer ring
    ringKm: ringForDistanceKm(distanceKm, rings) ?? Math.max(...rings),
    pincodeMatch: row.pincode_match,
    coversSite: row.covers_site,
    openTicketCount: row.open_ticket_count,
    maxOpenTickets: row.max_open_tickets,
    verifiedSkilledEngineers: row.verified_engineers,
    ratingAvg: Number(row.rating_avg),
    eligible: reasons.length === 0,
    reasons,
  };
}

/**
 * Admin-first allocation (ADMIN_TRIAGE -> ALLOCATED).
 * Search: PostGIS over partner_coverage (GIST on center / coverage_area) within
 * the outer ring, then the eligibility rules. Allocate: one transaction with an
 * optimistic lock on the ticket and an atomic capacity check on the partner.
 */
@Injectable()
export class TicketAllocationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sla: SlaService,
    private readonly tiers: TiersService,
  ) {}

  private async loadTicket(ticketId: string) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      include: {
        serviceCategory: { select: { code: true } },
        customer: { select: { userId: true } },
        engineer: { select: { userId: true } },
        partner: { select: { legalName: true, tradeName: true } },
      },
    });
    if (!ticket)
      throw new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);
    return ticket;
  }

  private async queryCandidates(
    ticketId: string,
    productLine: string,
    partnerId?: string,
  ): Promise<CandidateRow[]> {
    // Search out to the widest service range an admin offers (default 50 km)
    const maxMeters = Math.max(ALLOCATION_MAX_RING_KM, ...(await this.tiers.rangeOptions())) * 1000;
    const onlyPartner = partnerId
      ? Prisma.sql`AND c.partner_id = ${partnerId}::uuid`
      : Prisma.empty;
    return this.prisma.$queryRaw<CandidateRow[]>`
      WITH t AS (
        SELECT id, location, pincode, customer_id FROM tickets WHERE id = ${ticketId}::uuid
      ),
      cov AS (
        SELECT c.partner_id,
               MIN(ST_Distance(c.center, t.location)) / 1000.0 AS distance_km,
               BOOL_OR(c.pincode = t.pincode) AS pincode_match,
               BOOL_OR(ST_Covers(c.coverage_area, t.location)) AS covers_site
          FROM partner_coverage c CROSS JOIN t
         WHERE c.is_active
           AND (c.pincode = t.pincode OR ST_DWithin(c.center, t.location, ${maxMeters}))
           ${onlyPartner}
         GROUP BY c.partner_id
      )
      SELECT p.id AS partner_id, p.legal_name, p.trade_name, p.tier::text AS tier, p.city, p.pincode,
             p.approval_status::text AS approval_status, p.status::text AS status, p.documents_valid,
             p.max_open_tickets, p.open_ticket_count, p.max_radius_km, p.rating_avg::float8 AS rating_avg,
             cov.distance_km::float8 AS distance_km, cov.pincode_match, cov.covers_site,
             EXISTS (
               SELECT 1 FROM partner_services s
                WHERE s.partner_id = p.id AND s.is_active AND s.service_category_code = ${productLine}
             ) AS has_service,
             (
               SELECT COUNT(*)::int FROM engineers e
                WHERE e.partner_id = p.id AND e.is_active AND e.verification_status = 'VERIFIED'
                  AND EXISTS (
                    SELECT 1 FROM engineer_skills k
                     WHERE k.engineer_id = e.id AND k.service_category_code = ${productLine}
                  )
             ) AS verified_engineers,
             EXISTS (
               SELECT 1 FROM partner_customer_blocks b CROSS JOIN t
                WHERE b.partner_id = p.id AND b.customer_id = t.customer_id
             ) AS blocked
        FROM cov JOIN partners p ON p.id = cov.partner_id
       ORDER BY cov.distance_km ASC, p.rating_avg DESC
       LIMIT 200`;
  }

  async searchCandidates(
    ticketId: string,
    includeIneligible: boolean,
  ): Promise<PartnerCandidatesResponse> {
    const ticket = await this.loadTicket(ticketId);
    const rows = await this.queryCandidates(ticket.id, ticket.serviceCategory.code);
    const rings = await this.tiers.rangeOptions();
    const all = rows.map((r) => toCandidate(r, rings));
    // Eligible first (nearest, then best rated), ineligible after them
    const candidates = includeIneligible
      ? [...all.filter((c) => c.eligible), ...all.filter((c) => !c.eligible)]
      : all.filter((c) => c.eligible);
    return {
      ticketId: ticket.id,
      ticketNo: ticket.ticketNo,
      status: ticket.status,
      productLine: ticket.serviceCategory.code as ProductLine,
      priority: ticket.priority as Priority,
      pincode: ticket.pincode,
      rings,
      candidates,
      searchedAt: new Date().toISOString(),
    };
  }

  /** One partner's eligibility for this ticket, or the same errors the allocation UI explains. */
  private async requireEligiblePartner(
    ticket: { id: string; serviceCategory: { code: string } },
    partnerId: string,
  ): Promise<PartnerCandidate> {
    const [row] = await this.queryCandidates(
      ticket.id,
      ticket.serviceCategory.code,
      partnerId,
    );
    if (!row) {
      throw new AppException(
        'PARTNER_NOT_ELIGIBLE',
        `This partner has no coverage within ${Math.max(ALLOCATION_MAX_RING_KM, ...(await this.tiers.rangeOptions()))} km of the site`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ field: 'partnerId', message: INELIGIBLE_REASON_LABELS.OUTSIDE_SERVICE_RADIUS }],
      );
    }
    const candidate = toCandidate(row, await this.tiers.rangeOptions());
    // Capacity alone is a race with another allocation, not a bad choice: same answer as the atomic claim below
    if (candidate.reasons.length === 1 && candidate.reasons[0] === 'AT_CAPACITY') {
      throw new AppException(
        'PARTNER_AT_CAPACITY',
        `${candidate.displayName} just reached capacity or changed status. Choose another partner.`,
        HttpStatus.CONFLICT,
      );
    }
    if (!candidate.eligible) {
      throw new AppException(
        'PARTNER_NOT_ELIGIBLE',
        `${candidate.displayName} cannot take this request: ${candidate.reasons
          .map((r) => INELIGIBLE_REASON_LABELS[r].toLowerCase())
          .join(', ')}`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        candidate.reasons.map((r) => ({
          field: 'partnerId',
          message: INELIGIBLE_REASON_LABELS[r],
        })),
      );
    }

    return candidate;
  }

  async allocate(
    adminUserId: string,
    ticketId: string,
    input: AllocateTicketInput,
    meta: RequestMeta,
  ): Promise<void> {
    const ticket = await this.loadTicket(ticketId);
    if (!ALLOCATABLE_STATUSES.includes(ticket.status)) {
      throw new AppException(
        'INVALID_STATUS',
        `Only requests awaiting review can be allocated (this one is ${ticket.status})`,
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

    const candidate = await this.requireEligiblePartner(ticket, input.partnerId);

    const note = input.note?.trim() || null;
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.updateMany({
        where: { id: ticket.id, version: ticket.version, status: ticket.status },
        data: {
          status: TicketStatus.ALLOCATED,
          partnerId: candidate.partnerId,
          allocatedAt: now,
          allocatedByUserId: adminUserId,
          allocationNote: note,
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
      // Atomic capacity claim: concurrent allocations to the same partner can never overshoot
      const claimed = await tx.$executeRaw`
        UPDATE partners
           SET open_ticket_count = open_ticket_count + 1, updated_at = now()
         WHERE id = ${candidate.partnerId}::uuid
           AND open_ticket_count < max_open_tickets
           AND status = 'ACTIVE' AND approval_status = 'APPROVED' AND documents_valid`;
      if (claimed !== 1) {
        throw new AppException(
          'PARTNER_AT_CAPACITY',
          `${candidate.displayName} just reached capacity or changed status. Choose another partner.`,
          HttpStatus.CONFLICT,
        );
      }
      // Customer sees only the white-labelled status; partner name stays in the internal event
      await appendTicketEvent(tx, {
        ticketId: ticket.id,
        fromStatus: ticket.status,
        toStatus: TicketStatus.ALLOCATED,
        eventType: 'STATUS_CHANGED',
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        note: null,
        at: now,
      });
      await appendTicketEvent(tx, {
        ticketId: ticket.id,
        fromStatus: null,
        toStatus: null,
        eventType: 'PARTNER_ALLOCATED',
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        note: `Allocated to ${candidate.displayName} (${candidate.distanceKm} km, Tier ${candidate.tier})${note ? `: ${note}` : ''}`,
        visibleToCustomer: false,
        at: now,
      });
      await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.statusChanged, {
        ticketId: ticket.id,
        ticketNo: ticket.ticketNo,
        customerUserId: ticket.customer.userId,
        partnerId: candidate.partnerId,
        fromStatus: ticket.status,
        status: TicketStatus.ALLOCATED,
        priority: ticket.priority,
        productLine: ticket.serviceCategory.code,
        eventType: 'PARTNER_ALLOCATED',
        note: null,
        at: now.toISOString(),
      });
    });

    await this.audit.record({
      actorUserId: adminUserId,
      action: 'TICKET_ALLOCATED',
      entity: 'ticket',
      entityId: ticket.id,
      before: { status: ticket.status, partnerId: null },
      after: {
        status: TicketStatus.ALLOCATED,
        partnerId: candidate.partnerId,
        distanceKm: candidate.distanceKm,
      },
      reason: note,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  /**
   * Phase 4e: moves an allocated request to another partner (ALLOCATED … ON_HOLD,
   * never while the engineer is on site). The old partner's capacity is released
   * and its engineer loses the job; the new partner must pass the usual rules.
   * SLA clocks keep running; a pending quote is withdrawn.
   */
  async reallocate(adminUserId: string, ticketId: string, input: ReallocateTicketInput, meta: RequestMeta): Promise<void> {
    const ticket = await this.loadTicket(ticketId);
    if (!REALLOCATABLE_STATUSES.includes(ticket.status) || !ticket.partnerId) {
      throw new AppException(
        'INVALID_STATUS',
        ticket.status === 'REACHED' || ticket.status === 'IN_PROGRESS'
          ? 'The engineer is working on site. Ask the partner to put the job on hold first.'
          : `Only an allocated request can be moved to another partner (this one is ${ticket.status})`,
        HttpStatus.CONFLICT,
      );
    }
    if (input.expectedVersion !== undefined && input.expectedVersion !== ticket.version) {
      throw new AppException('CONCURRENT_UPDATE', 'The request changed meanwhile. Please reload.', HttpStatus.CONFLICT);
    }
    if (input.partnerId === ticket.partnerId) {
      throw new AppException('SAME_PARTNER', 'The request is already with this partner', HttpStatus.UNPROCESSABLE_ENTITY, [
        { field: 'partnerId', message: 'Choose a different partner' },
      ]);
    }
    const candidate = await this.requireEligiblePartner(ticket, input.partnerId);
    const fromPartnerId = ticket.partnerId;
    const fromName = ticket.partner?.tradeName || ticket.partner?.legalName || 'previous partner';
    const note = input.note?.trim() || null;
    const now = new Date();
    const slaShift = ticket.status === 'ON_HOLD' ? await this.sla.resumeShift(ticket, now) : {};
    const customerNote = "We're arranging the right engineer for your visit";

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.updateMany({
        where: { id: ticket.id, version: ticket.version, status: ticket.status, partnerId: fromPartnerId },
        data: {
          ...slaShift,
          status: TicketStatus.ALLOCATED,
          partnerId: candidate.partnerId,
          engineerId: null,
          holdReason: null,
          holdNote: null,
          allocatedAt: now,
          allocatedByUserId: adminUserId,
          allocationNote: note,
          version: { increment: 1 },
          lastActionAt: now,
        },
      });
      if (updated.count !== 1) {
        throw new AppException('CONCURRENT_UPDATE', 'The request changed meanwhile. Please reload.', HttpStatus.CONFLICT);
      }
      await tx.$executeRaw`
        UPDATE partners SET open_ticket_count = GREATEST(open_ticket_count - 1, 0), updated_at = now()
         WHERE id = ${fromPartnerId}::uuid`;
      const claimed = await tx.$executeRaw`
        UPDATE partners
           SET open_ticket_count = open_ticket_count + 1, updated_at = now()
         WHERE id = ${candidate.partnerId}::uuid
           AND open_ticket_count < max_open_tickets
           AND status = 'ACTIVE' AND approval_status = 'APPROVED' AND documents_valid`;
      if (claimed !== 1) {
        throw new AppException(
          'PARTNER_AT_CAPACITY',
          `${candidate.displayName} just reached capacity or changed status. Choose another partner.`,
          HttpStatus.CONFLICT,
        );
      }
      await withdrawPendingQuote(tx, ticket.id, adminUserId, 'ADMIN', now);
      await appendTicketEvent(tx, {
        ticketId: ticket.id,
        fromStatus: null,
        toStatus: null,
        eventType: 'PARTNER_REALLOCATED',
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        note: `Moved from ${fromName} to ${candidate.displayName}: ${input.reason}`,
        visibleToCustomer: false,
        at: now,
      });
      await appendTicketEvent(tx, {
        ticketId: ticket.id,
        fromStatus: ticket.status,
        toStatus: TicketStatus.ALLOCATED,
        eventType: 'STATUS_CHANGED',
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        note: customerNote,
        at: new Date(now.getTime() + 1),
      });
      await appendTicketEvent(tx, {
        ticketId: ticket.id,
        fromStatus: null,
        toStatus: null,
        eventType: 'PARTNER_ALLOCATED',
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        note: `Allocated to ${candidate.displayName} (${candidate.distanceKm} km, Tier ${candidate.tier})${note ? `: ${note}` : ''}`,
        visibleToCustomer: false,
        at: new Date(now.getTime() + 2),
      });
      await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.statusChanged, {
        ticketId: ticket.id,
        ticketNo: ticket.ticketNo,
        customerUserId: ticket.customer.userId,
        partnerId: candidate.partnerId,
        engineerUserId: null,
        previousPartnerId: fromPartnerId,
        previousEngineerUserId: ticket.engineer?.userId ?? null,
        fromStatus: ticket.status,
        status: TicketStatus.ALLOCATED,
        priority: ticket.priority,
        productLine: ticket.serviceCategory.code,
        eventType: 'PARTNER_REALLOCATED',
        note: customerNote,
        at: now.toISOString(),
      });
    });

    await this.audit.record({
      actorUserId: adminUserId,
      action: 'TICKET_REALLOCATED',
      entity: 'ticket',
      entityId: ticket.id,
      before: { status: ticket.status, partnerId: fromPartnerId, engineerId: ticket.engineerId },
      after: { status: TicketStatus.ALLOCATED, partnerId: candidate.partnerId, distanceKm: candidate.distanceKm },
      reason: input.reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }
}
