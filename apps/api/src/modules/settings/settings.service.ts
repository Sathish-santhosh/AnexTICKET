import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppConfigData, LANGUAGES, PRODUCT_LINES } from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  getAppConfig(): AppConfigData {
    const env = loadEnv();
    return {
      appName: env.APP_NAME,
      brandOwner: 'AnexGATE',
      supportDeskName: 'AnexSECURE',
      tagline: 'Unified Support Platform for CCTV, Routers, Firewalls & OT Shield',
      apiVersion: 'v1',
      environment: env.NODE_ENV,
      productLines: PRODUCT_LINES,
      minAppVersion: {
        android: '1.0.0',
        ios: '1.0.0',
      },
      supportedLanguages: LANGUAGES,
      support: {
        phone: env.NEXT_PUBLIC_SUPPORT_PHONE,
        email: env.NEXT_PUBLIC_SUPPORT_EMAIL,
        hours: 'Mon–Sat, 8:00 AM – 8:00 PM IST',
        criticalCoverage: '24 × 7 On-Call',
      },
      features: {
        otpEnabled: true,
        adminMfaRequired: true,
        dataServiceConfigured: Boolean(env.DATA_SERVICE_URL),
      },
    };
  }

  async getMasterData() {
    const [categories, deviceTypes, brands, slaPolicies, dispatchPolicies, holidays, settings] =
      await Promise.all([
        this.prisma.serviceCategory.findMany({
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
          include: { issueTypes: { where: { isActive: true }, orderBy: { name: 'asc' } } },
        }),
        this.prisma.deviceType.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
        this.prisma.brand.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
        this.prisma.slaPolicy.findMany({ where: { isActive: true }, orderBy: { assignWithinMinutes: 'asc' } }),
        this.prisma.dispatchPolicy.findMany({ where: { isActive: true }, orderBy: { waveNo: 'asc' } }),
        this.prisma.holidayCalendar.findMany({ orderBy: { date: 'asc' } }),
        this.prisma.appSetting.findMany({ orderBy: { key: 'asc' } }),
      ]);

    return {
      categories,
      deviceTypes,
      brands,
      slaPolicies,
      dispatchPolicies,
      holidays: holidays.map((h) => ({ ...h, date: h.date.toISOString().slice(0, 10) })),
      settings,
    };
  }

  async getAdminSummary() {
    const [
      userCount,
      activePartners,
      categoryCount,
      issueCount,
      pincodeRows,
      auditCount,
      recentAudits,
    ] = await Promise.all([
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.partner.count({ where: { status: 'ACTIVE' } }),
      this.prisma.serviceCategory.count({ where: { isActive: true } }),
      this.prisma.issueType.count({ where: { isActive: true } }),
      this.prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM "geo"."pincodes"`,
      this.prisma.auditLog.count(),
      this.prisma.auditLog.findMany({
        orderBy: { id: 'desc' },
        take: 6,
        select: {
          id: true,
          action: true,
          entity: true,
          entityId: true,
          createdAt: true,
          actor: { select: { fullName: true, userType: true } },
        },
      }),
    ]);

    return {
      counts: {
        users: userCount,
        activePartners,
        serviceCategories: categoryCount,
        issueTypes: issueCount,
        pincodesLoaded: Number(pincodeRows[0]?.count ?? 0n),
        auditRecords: auditCount,
      },
      recentAudits: recentAudits.map((a) => ({ ...a, id: a.id.toString() })),
    };
  }

  async updateSetting(
    key: string,
    payload: { value: Record<string, unknown>; description?: string },
    actorUserId: string,
    meta: RequestMeta,
  ) {
    const existing = await this.prisma.appSetting.findUnique({ where: { key } });
    if (!existing) {
      throw new AppException('SETTING_NOT_FOUND', `Setting '${key}' does not exist`, HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.appSetting.update({
      where: { key },
      data: {
        value: payload.value as Prisma.InputJsonValue,
        description: payload.description ?? existing.description,
        version: { increment: 1 },
        updatedBy: actorUserId,
      },
    });

    await this.audit.record({
      actorUserId,
      action: 'SETTING_UPDATED',
      entity: 'app_setting',
      entityId: key,
      before: existing.value as Record<string, unknown>,
      after: payload.value,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return updated;
  }
}
