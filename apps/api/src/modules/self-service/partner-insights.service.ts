import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, TicketStatus } from '@prisma/client';
import {
  PARTNER_TICKET_FILTER_STATUSES,
  type PartnerDashboard,
  type PartnerDashboardEngineerRow,
  type ProductLine,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { PrismaService } from '../../prisma/prisma.service';
import { SLA_MISSED_WHERE, slaBreachedWhere } from '../tickets/sla.service';
import { istMonthKeys, istMonthStart, round1 } from './ist-time';

/** An engineer has a job in hand in these statuses. */
export const ENGINEER_BUSY_STATUSES: TicketStatus[] = [
  'ENGINEER_ASSIGNED',
  'ON_THE_WAY',
  'REACHED',
  'IN_PROGRESS',
  'ON_HOLD',
  'PENDING_CONFIRMATION',
];
export const DONE_STATUSES: TicketStatus[] = ['COMPLETED', 'CLOSED'];
const IN_FIELD_STATUSES: TicketStatus[] = ['ENGINEER_ASSIGNED', 'ON_THE_WAY', 'REACHED', 'IN_PROGRESS'];
const TREND_MONTHS = 6;
const QUALITY_WINDOW_MS = 90 * 24 * 60 * 60_000;
/** Enough rows for a 90-day quality window of any partner; averages over more add nothing. */
const QUALITY_SAMPLE_LIMIT = 2000;

type MonthRow = { month: string; n: number };

/**
 * Partner dashboard: one read of the company's engineers and allocated
 * requests. Every query is scoped by partnerId.
 */
@Injectable()
export class PartnerInsightsService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard(partnerId: string, now = new Date()): Promise<PartnerDashboard> {
    const monthStart = istMonthStart(now);
    const trendStart = istMonthStart(now, TREND_MONTHS - 1);
    const qualitySince = new Date(now.getTime() - QUALITY_WINDOW_MS);
    const done = { partnerId, status: { in: DONE_STATUSES }, completedAt: { not: null } } satisfies Prisma.TicketWhereInput;

    const [
      partner,
      coveragePincodes,
      engineers,
      statusGroups,
      receivedThisMonth,
      completedThisMonth,
      completedTotal,
      slaBreachedNow,
      slaMissedThisMonth,
      disputed,
      rating,
      recentDone,
      productGroups,
      receivedTrend,
      completedTrend,
      busyByEngineer,
      monthByEngineer,
      totalByEngineer,
      ratingByEngineer,
    ] = await Promise.all([
      this.prisma.partner.findUnique({
        where: { id: partnerId },
        select: {
          legalName: true,
          tradeName: true,
          tier: true,
          status: true,
          documentsValid: true,
          maxOpenTickets: true,
          openTicketCount: true,
        },
      }),
      this.prisma.partnerCoverage.count({ where: { partnerId, isActive: true } }),
      this.prisma.engineer.findMany({
        where: { partnerId },
        select: {
          id: true,
          fullName: true,
          anexEngineerId: true,
          phone: true,
          verificationStatus: true,
          isActive: true,
          createdAt: true,
          // KYC presence only (never the encrypted values)
          dateOfBirth: true,
          addressLine: true,
          emergencyContactPhone: true,
          aadhaarHash: true,
          bankAccountLast4: true,
          onboardingEmailSentAt: true,
          user: { select: { status: true, mustChangePassword: true, passwordHash: true } },
          skills: { select: { serviceCategoryCode: true } },
        },
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.ticket.groupBy({ by: ['status'], where: { partnerId }, _count: { _all: true } }),
      this.prisma.ticket.count({ where: { partnerId, allocatedAt: { gte: monthStart } } }),
      this.prisma.ticket.count({ where: { ...done, completedAt: { gte: monthStart } } }),
      this.prisma.ticket.count({ where: done }),
      this.prisma.ticket.count({ where: { partnerId, AND: [slaBreachedWhere(now)] } }),
      this.prisma.ticket.count({ where: { partnerId, allocatedAt: { gte: monthStart }, AND: [SLA_MISSED_WHERE] } }),
      this.prisma.ticket.count({ where: { partnerId, isDisputed: true } }),
      this.prisma.ticket.aggregate({
        where: { partnerId, ratingStars: { not: null } },
        _avg: { ratingStars: true },
        _count: { ratingStars: true },
      }),
      this.prisma.ticket.findMany({
        where: { ...done, completedAt: { gte: qualitySince } },
        select: {
          allocatedAt: true,
          completedAt: true,
          slaAssignBreachedAt: true,
          slaReachBreachedAt: true,
          slaCompleteBreachedAt: true,
        },
        orderBy: { completedAt: 'desc' },
        take: QUALITY_SAMPLE_LIMIT,
      }),
      this.prisma.ticket.groupBy({
        by: ['serviceCategoryId'],
        where: { partnerId, allocatedAt: { gte: qualitySince } },
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<MonthRow[]>`
        SELECT to_char(allocated_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month, count(*)::int AS n
        FROM tickets
        WHERE partner_id = ${partnerId}::uuid AND allocated_at >= ${trendStart}
        GROUP BY 1`,
      this.prisma.$queryRaw<MonthRow[]>`
        SELECT to_char(completed_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month, count(*)::int AS n
        FROM tickets
        WHERE partner_id = ${partnerId}::uuid AND completed_at >= ${trendStart}
          AND status IN ('COMPLETED', 'CLOSED')
        GROUP BY 1`,
      this.prisma.ticket.groupBy({
        by: ['engineerId'],
        where: { partnerId, engineerId: { not: null }, status: { in: ENGINEER_BUSY_STATUSES } },
        _count: { _all: true },
      }),
      this.prisma.ticket.groupBy({
        by: ['engineerId'],
        where: { ...done, engineerId: { not: null }, completedAt: { gte: monthStart } },
        _count: { _all: true },
      }),
      this.prisma.ticket.groupBy({
        by: ['engineerId'],
        where: { ...done, engineerId: { not: null } },
        _count: { _all: true },
        _max: { completedAt: true },
      }),
      this.prisma.ticket.groupBy({
        by: ['engineerId'],
        where: { partnerId, engineerId: { not: null }, ratingStars: { not: null } },
        _avg: { ratingStars: true },
        _count: { ratingStars: true },
      }),
    ]);

    if (!partner) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }

    const byStatus = new Map(statusGroups.map((g) => [g.status, g._count._all]));
    const countOf = (statuses: readonly TicketStatus[]) =>
      statuses.reduce((sum, s) => sum + (byStatus.get(s) ?? 0), 0);

    const busy = new Map(busyByEngineer.map((g) => [g.engineerId, g._count._all]));
    const month = new Map(monthByEngineer.map((g) => [g.engineerId, g._count._all]));
    const total = new Map(totalByEngineer.map((g) => [g.engineerId, g]));
    const ratings = new Map(ratingByEngineer.map((g) => [g.engineerId, g]));

    const engineerRows: PartnerDashboardEngineerRow[] = engineers.map((e) => ({
      id: e.id,
      fullName: e.fullName,
      anexEngineerId: e.anexEngineerId,
      phone: e.phone,
      verificationStatus: e.verificationStatus,
      isActive: e.isActive && e.user.status === 'ACTIVE',
      skills: e.skills.map((s) => s.serviceCategoryCode as ProductLine),
      activeJobs: busy.get(e.id) ?? 0,
      completedThisMonth: month.get(e.id) ?? 0,
      completedTotal: total.get(e.id)?._count._all ?? 0,
      ratingAvg: round1(ratings.get(e.id)?._avg.ratingStars ?? null),
      ratingCount: ratings.get(e.id)?._count.ratingStars ?? 0,
      lastCompletedAt: total.get(e.id)?._max.completedAt?.toISOString() ?? null,
      profileComplete: Boolean(e.dateOfBirth && e.addressLine && e.emergencyContactPhone && e.aadhaarHash && e.bankAccountLast4),
      createdAt: e.createdAt.toISOString(),
      // Only whether a password exists is read, never the hash itself
      loginPending: e.user.mustChangePassword || !e.user.passwordHash,
      onboardingEmailSentAt: e.onboardingEmailSentAt?.toISOString() ?? null,
    }));
    const workforce = engineerRows.filter((e) => e.isActive && e.verificationStatus === 'VERIFIED');
    const busyCount = workforce.filter((e) => e.activeJobs > 0).length;

    const categories = productGroups.length
      ? await this.prisma.serviceCategory.findMany({
          where: { id: { in: productGroups.map((g) => g.serviceCategoryId) } },
          select: { id: true, code: true },
        })
      : [];
    const codeOf = new Map(categories.map((c) => [c.id, c.code as ProductLine]));
    const byProductMap = new Map<ProductLine, number>();
    for (const g of productGroups) {
      const code = codeOf.get(g.serviceCategoryId);
      if (code) byProductMap.set(code, (byProductMap.get(code) ?? 0) + g._count._all);
    }

    const completionMinutes = recentDone
      .filter((t) => t.allocatedAt && t.completedAt)
      .map((t) => (t.completedAt!.getTime() - t.allocatedAt!.getTime()) / 60_000);
    const onTime = recentDone.filter(
      (t) => !t.slaAssignBreachedAt && !t.slaReachBreachedAt && !t.slaCompleteBreachedAt,
    ).length;

    const received = new Map(receivedTrend.map((r) => [r.month, Number(r.n)]));
    const completed = new Map(completedTrend.map((r) => [r.month, Number(r.n)]));

    return {
      generatedAt: now.toISOString(),
      company: {
        legalName: partner.legalName,
        tradeName: partner.tradeName,
        tier: partner.tier,
        status: partner.status,
        documentsValid: partner.documentsValid,
        maxOpenTickets: partner.maxOpenTickets,
        openTicketCount: partner.openTicketCount,
        coveragePincodes,
      },
      engineers: {
        total: engineerRows.length,
        verified: workforce.length,
        pending: engineerRows.filter((e) => e.verificationStatus === 'PENDING').length,
        inactive: engineerRows.filter((e) => !e.isActive).length,
        busy: busyCount,
        free: workforce.length - busyCount,
      },
      tickets: {
        active: countOf(PARTNER_TICKET_FILTER_STATUSES.ACTIVE),
        awaitingEngineer: countOf(['ALLOCATED']),
        inField: countOf(IN_FIELD_STATUSES),
        onHold: countOf(['ON_HOLD']),
        pendingConfirmation: countOf(['PENDING_CONFIRMATION']),
        receivedThisMonth,
        completedThisMonth,
        completedTotal,
        cancelledTotal: countOf(['CANCELLED']),
        slaBreachedNow,
        slaMissedThisMonth,
        disputed,
      },
      quality: {
        ratingAvg: round1(rating._avg.ratingStars),
        ratingCount: rating._count.ratingStars,
        avgCompletionMinutes: completionMinutes.length
          ? Math.round(completionMinutes.reduce((a, b) => a + b, 0) / completionMinutes.length)
          : null,
        onTimeRate: recentDone.length ? round1((onTime / recentDone.length) * 100) : null,
      },
      byStatus: [...byStatus.entries()]
        .map(([status, count]) => ({ status, count }))
        .sort((a, b) => b.count - a.count),
      byProduct: [...byProductMap.entries()]
        .map(([productLine, count]) => ({ productLine, count }))
        .sort((a, b) => b.count - a.count),
      trend: istMonthKeys(now, TREND_MONTHS).map((m) => ({
        month: m,
        received: received.get(m) ?? 0,
        completed: completed.get(m) ?? 0,
      })),
      engineerRows: engineerRows.sort(
        (a, b) =>
          Number(b.isActive) - Number(a.isActive) ||
          b.activeJobs - a.activeJobs ||
          b.completedThisMonth - a.completedThisMonth ||
          a.fullName.localeCompare(b.fullName),
      ),
    };
  }
}
