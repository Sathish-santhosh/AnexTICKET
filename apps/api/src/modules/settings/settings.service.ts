import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  MANAGED_SETTING_KEYS,
  AdminGeoOverviewData,
  AdminMapCustomerCluster,
  AdminMapPartnerPin,
  AppConfigData,
  LANGUAGES,
  PRODUCT_LINES,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ProductLinesService } from '../catalog/product-lines.service';
import { GeoService } from '../geo/geo.service';
import { RulesService } from '../rules/rules.service';
import { SETTING_VALUE_SCHEMAS } from '@anexticket/shared';

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly geo: GeoService,
    private readonly rules: RulesService,
    private readonly productLines: ProductLinesService,
  ) {}

  getAppConfig(): AppConfigData {
    const env = loadEnv();
    return {
      appName: env.APP_NAME,
      brandOwner: 'AnexGATE',
      supportDeskName: 'AnexSECURE',
      tagline: 'Unified Support Platform for CCTV, Intrusion Alarm, Access Control & Fire Alarm Systems',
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

  async getAdminGeoOverview(): Promise<AdminGeoOverviewData> {
    const [partners, coverages, customers] = await Promise.all([
      this.prisma.partner.findMany({
        select: {
          id: true,
          legalName: true,
          city: true,
          state: true,
          pincode: true,
          tier: true,
          approvalStatus: true,
          status: true,
          serviceCategories: true,
          teamSize: true,
          maxRadiusKm: true,
        },
      }),
      this.prisma.partnerCoverage.findMany({
        where: { isActive: true },
        select: {
          partnerId: true,
          pincode: true,
          label: true,
          radiusKm: true,
          latitude: true,
          longitude: true,
        },
      }),
      this.prisma.customerProfile.findMany({
        where: { user: { deletedAt: null } },
        select: {
          accountType: true,
          city: true,
          state: true,
          pincode: true,
        },
      }),
    ]);

    // Batch-resolve all valid 6-digit pincodes from PostGIS cache
    const allPincodes = new Set<string>();
    for (const p of partners) {
      if (p.pincode && /^\d{6}$/.test(p.pincode.trim())) allPincodes.add(p.pincode.trim());
    }
    for (const c of customers) {
      if (c.pincode && /^\d{6}$/.test(c.pincode.trim())) allPincodes.add(c.pincode.trim());
    }

    const coordMap = new Map<string, { lat: number; lng: number; district: string; state: string }>();
    const pinList = Array.from(allPincodes);
    if (pinList.length > 0) {
      const dbCoords = await this.prisma.$queryRaw<
        Array<{ pincode: string; lat: number; lng: number; district: string; state: string }>
      >`
        SELECT DISTINCT ON ("pincode")
          "pincode",
          ST_Y("location"::geometry) AS "lat",
          ST_X("location"::geometry) AS "lng",
          "district",
          "state"
        FROM "geo"."pincodes"
        WHERE "pincode" = ANY(${pinList}::char(6)[])
        ORDER BY "pincode", "office_name" ASC
      `;
      for (const row of dbCoords) {
        coordMap.set(row.pincode.trim(), {
          lat: Number(row.lat),
          lng: Number(row.lng),
          district: row.district,
          state: row.state,
        });
      }
    }

    // Lazily resolve up to 5 missing pincodes via live India Post + Nominatim (auto-cached in PostGIS)
    const missingPins = pinList.filter((pin) => !coordMap.has(pin)).slice(0, 5);
    for (const pin of missingPins) {
      try {
        const records = await this.geo.findByPincode(pin);
        const match = records.find((r) => r.latitude != null && r.longitude != null);
        if (match && match.latitude != null && match.longitude != null) {
          coordMap.set(pin, {
            lat: match.latitude,
            lng: match.longitude,
            district: match.district,
            state: match.state,
          });
        }
      } catch {
        // Non-fatal: map degrades cleanly if external geocoder is unreachable
      }
    }

    const partnerById = new Map(partners.map((p) => [p.id, p]));
    const partnerPins: AdminMapPartnerPin[] = [];
    const seenPartnerKeys = new Set<string>();
    const mappedPartnerIds = new Set<string>();

    // Prefer active PostGIS coverage zones first
    for (const cov of coverages) {
      const p = partnerById.get(cov.partnerId);
      if (!p) continue;
      const key = `${cov.partnerId}::${cov.pincode}`;
      if (seenPartnerKeys.has(key)) continue;
      seenPartnerKeys.add(key);
      mappedPartnerIds.add(p.id);
      partnerPins.push({
        partnerId: p.id,
        legalName: p.legalName,
        city: p.city ?? cov.label ?? null,
        state: p.state,
        pincode: cov.pincode,
        tier: p.tier,
        approvalStatus: p.approvalStatus,
        status: p.status,
        radiusKm: cov.radiusKm,
        serviceCategories: p.serviceCategories,
        teamSize: p.teamSize,
        latitude: cov.latitude,
        longitude: cov.longitude,
        source: 'COVERAGE_ZONE',
      });
    }

    // Add partner HQ markers from pincode cache when not already represented
    for (const p of partners) {
      const pin = p.pincode?.trim() ?? '';
      if (!pin || !/^\d{6}$/.test(pin)) continue;
      const key = `${p.id}::${pin}`;
      if (seenPartnerKeys.has(key)) continue;
      const coords = coordMap.get(pin);
      if (!coords) continue;
      seenPartnerKeys.add(key);
      mappedPartnerIds.add(p.id);
      partnerPins.push({
        partnerId: p.id,
        legalName: p.legalName,
        city: p.city ?? coords.district,
        state: p.state ?? coords.state,
        pincode: pin,
        tier: p.tier,
        approvalStatus: p.approvalStatus,
        status: p.status,
        radiusKm: p.maxRadiusKm,
        serviceCategories: p.serviceCategories,
        teamSize: p.teamSize,
        latitude: coords.lat,
        longitude: coords.lng,
        source: 'HEAD_OFFICE',
      });
    }

    // Aggregate customers by pincode (privacy-safe: NO phone/email/street PII exposed on map!)
    const clusterMap = new Map<string, AdminMapCustomerCluster>();
    let individual = 0;
    let business = 0;
    let mappedCustomerCount = 0;

    for (const c of customers) {
      if (c.accountType === 'BUSINESS') business += 1;
      else individual += 1;

      const pin = c.pincode.trim();
      const coords = coordMap.get(pin);
      if (!coords) continue;
      mappedCustomerCount += 1;

      const existing = clusterMap.get(pin);
      if (existing) {
        existing.count += 1;
        if (c.accountType === 'BUSINESS') existing.businessCount += 1;
        else existing.individualCount += 1;
      } else {
        clusterMap.set(pin, {
          pincode: pin,
          city: c.city || coords.district,
          state: c.state || coords.state,
          latitude: coords.lat,
          longitude: coords.lng,
          count: 1,
          individualCount: c.accountType === 'BUSINESS' ? 0 : 1,
          businessCount: c.accountType === 'BUSINESS' ? 1 : 0,
        });
      }
    }

    // Tier & Category real DB analytics
    const tierCounts = new Map<string, number>();
    const categoryCounts = new Map<string, number>();
    for (const line of await this.productLines.activeCodes()) {
      categoryCounts.set(line, 0);
    }

    for (const p of partners) {
      tierCounts.set(p.tier, (tierCounts.get(p.tier) ?? 0) + 1);
      for (const cat of p.serviceCategories) {
        // Retired product lines (ROUTER, FIREWALL, OT_SHIELD) on old partner records are not counted
        if (categoryCounts.has(cat)) categoryCounts.set(cat, (categoryCounts.get(cat) ?? 0) + 1);
      }
    }

    return {
      partners: partnerPins,
      customers: Array.from(clusterMap.values()),
      stats: {
        totalPartners: partners.length,
        mappedPartners: mappedPartnerIds.size,
        unmappedPartners: Math.max(0, partners.length - mappedPartnerIds.size),
        totalCustomers: customers.length,
        mappedCustomerCount,
        customerPincodes: clusterMap.size,
        tierBreakdown: Array.from(tierCounts.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([tier, count]) => ({ tier, count })),
        categoryBreakdown: Array.from(categoryCounts.entries()).map(([category, count]) => ({
          category,
          count,
        })),
        customerTypeBreakdown: { individual, business },
      },
    };
  }

  async updateSetting(
    key: string,
    payload: { value: Record<string, unknown>; description?: string },
    actorUserId: string,
    meta: RequestMeta,
  ) {
    if (MANAGED_SETTING_KEYS[key]) {
      throw new AppException('SETTING_MANAGED_ELSEWHERE', `Change '${key}' in ${MANAGED_SETTING_KEYS[key]}, where its safety checks run.`, HttpStatus.CONFLICT);
    }
    const existing = await this.prisma.appSetting.findUnique({ where: { key } });
    if (!existing) {
      throw new AppException('SETTING_NOT_FOUND', `Setting '${key}' does not exist`, HttpStatus.NOT_FOUND);
    }
    // Phase 5: rule objects the platform reads are validated before they are saved
    const schema = SETTING_VALUE_SCHEMAS[key];
    const check = schema?.safeParse(payload.value);
    if (check && !check.success) {
      throw new AppException(
        'VALIDATION_ERROR',
        check.error.issues[0]?.message ?? 'Invalid values',
        HttpStatus.UNPROCESSABLE_ENTITY,
        check.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      );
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
    this.rules.invalidate(key);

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
