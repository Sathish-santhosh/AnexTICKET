import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { EngineerProfile, EngineerStats, ProductLine } from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { PrismaService } from '../../prisma/prisma.service';
import { istDayStart, istMonthKeys, istMonthStart, istToday, round1 } from './ist-time';
import { DONE_STATUSES, ENGINEER_BUSY_STATUSES } from './partner-insights.service';

const TREND_MONTHS = 6;
const QUALITY_WINDOW_MS = 90 * 24 * 60 * 60_000;
const QUALITY_SAMPLE_LIMIT = 1000;
const RECENT_RATINGS = 5;

type MonthRow = { month: string; n: number };

/**
 * The engineer's own numbers and profile. Unlike the job actions, these stay
 * readable while the engineer is pending, suspended or inactive, so the
 * engineer can see why.
 */
@Injectable()
export class EngineerInsightsService {
  constructor(private readonly prisma: PrismaService) {}

  private async engineerIdFor(userId: string): Promise<string> {
    const engineer = await this.prisma.engineer.findUnique({ where: { userId }, select: { id: true } });
    if (!engineer) {
      throw new AppException('FORBIDDEN', 'Engineer account context required', HttpStatus.FORBIDDEN);
    }
    return engineer.id;
  }

  async stats(userId: string, now = new Date()): Promise<EngineerStats> {
    const engineerId = await this.engineerIdFor(userId);
    const done = { engineerId, status: { in: DONE_STATUSES }, completedAt: { not: null } } satisfies Prisma.TicketWhereInput;
    const qualitySince = new Date(now.getTime() - QUALITY_WINDOW_MS);
    const trendStart = istMonthStart(now, TREND_MONTHS - 1);

    const [
      activeJobs,
      todayJobs,
      onHold,
      completedToday,
      completedThisMonth,
      completedTotal,
      rating,
      reachedRecent,
      workedRecent,
      trendRows,
      recentRatings,
    ] = await Promise.all([
      this.prisma.ticket.count({ where: { engineerId, status: { in: ENGINEER_BUSY_STATUSES } } }),
      this.prisma.ticket.count({
        where: { engineerId, status: { in: ENGINEER_BUSY_STATUSES }, preferredDate: istToday(now) },
      }),
      this.prisma.ticket.count({ where: { engineerId, status: 'ON_HOLD' } }),
      this.prisma.ticket.count({ where: { ...done, completedAt: { gte: istDayStart(now) } } }),
      this.prisma.ticket.count({ where: { ...done, completedAt: { gte: istMonthStart(now) } } }),
      this.prisma.ticket.count({ where: done }),
      this.prisma.ticket.aggregate({
        where: { engineerId, ratingStars: { not: null } },
        _avg: { ratingStars: true },
        _count: { ratingStars: true },
      }),
      this.prisma.ticket.findMany({
        where: { engineerId, reachedAt: { gte: qualitySince }, slaReachDueAt: { not: null } },
        select: { reachedAt: true, slaReachDueAt: true },
        orderBy: { reachedAt: 'desc' },
        take: QUALITY_SAMPLE_LIMIT,
      }),
      this.prisma.ticket.findMany({
        where: { ...done, completedAt: { gte: qualitySince }, workStartedAt: { not: null } },
        select: { workStartedAt: true, completedAt: true },
        orderBy: { completedAt: 'desc' },
        take: QUALITY_SAMPLE_LIMIT,
      }),
      this.prisma.$queryRaw<MonthRow[]>`
        SELECT to_char(completed_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month, count(*)::int AS n
        FROM tickets
        WHERE engineer_id = ${engineerId}::uuid AND completed_at >= ${trendStart}
          AND status IN ('COMPLETED', 'CLOSED')
        GROUP BY 1`,
      this.prisma.ticket.findMany({
        where: { engineerId, ratingStars: { not: null }, ratedAt: { not: null } },
        select: { ticketNo: true, ratingStars: true, ratingComment: true, ratedAt: true },
        orderBy: { ratedAt: 'desc' },
        take: RECENT_RATINGS,
      }),
    ]);

    const onTime = reachedRecent.filter((t) => t.reachedAt! <= t.slaReachDueAt!).length;
    const workMinutes = workedRecent.map(
      (t) => (t.completedAt!.getTime() - t.workStartedAt!.getTime()) / 60_000,
    );
    const trend = new Map(trendRows.map((r) => [r.month, Number(r.n)]));

    return {
      generatedAt: now.toISOString(),
      activeJobs,
      todayJobs,
      onHold,
      completedToday,
      completedThisMonth,
      completedTotal,
      ratingAvg: round1(rating._avg.ratingStars),
      ratingCount: rating._count.ratingStars,
      onTimeRate: reachedRecent.length ? round1((onTime / reachedRecent.length) * 100) : null,
      avgWorkMinutes: workMinutes.length
        ? Math.round(workMinutes.reduce((a, b) => a + b, 0) / workMinutes.length)
        : null,
      trend: istMonthKeys(now, TREND_MONTHS).map((month) => ({ month, completed: trend.get(month) ?? 0 })),
      recentRatings: recentRatings.map((r) => ({
        ticketNo: r.ticketNo,
        stars: r.ratingStars!,
        comment: r.ratingComment,
        ratedAt: r.ratedAt!.toISOString(),
      })),
    };
  }

  async profile(userId: string): Promise<EngineerProfile> {
    const e = await this.prisma.engineer.findUnique({
      where: { userId },
      include: {
        skills: { select: { serviceCategoryCode: true, level: true }, orderBy: { serviceCategoryCode: 'asc' } },
        documents: {
          select: { id: true, docType: true, reviewStatus: true, expiresAt: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        },
        partner: {
          select: { legalName: true, tradeName: true, contactPhone: true, contactEmail: true, city: true },
        },
      },
    });
    if (!e) {
      throw new AppException('FORBIDDEN', 'Engineer account context required', HttpStatus.FORBIDDEN);
    }
    return {
      id: e.id,
      anexEngineerId: e.anexEngineerId,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      phone: e.phone,
      email: e.email,
      verificationStatus: e.verificationStatus,
      isActive: e.isActive,
      joinedAt: e.createdAt.toISOString(),
      verifiedAt: e.verifiedAt?.toISOString() ?? null,
      skills: e.skills.map((s) => ({ productLine: s.serviceCategoryCode as ProductLine, level: s.level })),
      partner: {
        name: e.partner.tradeName || e.partner.legalName,
        contactPhone: e.partner.contactPhone,
        contactEmail: e.partner.contactEmail,
        city: e.partner.city,
      },
      documents: e.documents.map((d) => ({
        id: d.id,
        docType: d.docType,
        reviewStatus: d.reviewStatus,
        expiresAt: d.expiresAt ? d.expiresAt.toISOString().slice(0, 10) : null,
        uploadedAt: d.createdAt.toISOString(),
      })),
    };
  }
}
