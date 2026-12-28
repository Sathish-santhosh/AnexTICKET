import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ALLOCATION_RINGS_KM,
  CreateTierInput,
  ServiceRangeDto,
  TierDto,
  UpdateTierInput,
} from '@anexticket/shared';
import { z } from 'zod';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const CACHE_MS = 30_000;
export const SERVICE_RANGES_KEY = 'service_ranges';
/** New partners start on this tier, so it can't be switched off or deleted. */
export const DEFAULT_PARTNER_TIER = 'C';
const rangesValueSchema = z.object({ optionsKm: z.array(z.number().int().min(1).max(500)).min(1) });

/**
 * Admin-managed partner tiers and service range options (km).
 * A tier or range that any partner uses can be switched off or kept, never deleted,
 * so partner records always point at something that exists.
 */
@Injectable()
export class TiersService {
  private tierCache: { at: number; codes: string[] } | null = null;
  private rangeCache: { at: number; km: number[] } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private record(userId: string, meta: RequestMeta, action: string, entity: string, entityId: string, before: unknown, after: unknown) {
    return this.audit.record({
      actorUserId: userId,
      action,
      entity,
      entityId,
      before: before as Record<string, unknown>,
      after: after as Record<string, unknown>,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  // ---------------------------------------------------------------------------
  // Tiers
  // ---------------------------------------------------------------------------

  async activeTierCodes(): Promise<string[]> {
    if (this.tierCache && Date.now() - this.tierCache.at < CACHE_MS) return this.tierCache.codes;
    const rows = await this.prisma.partnerTier.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      select: { code: true },
    });
    const codes = rows.map((r) => r.code);
    this.tierCache = { at: Date.now(), codes };
    return codes;
  }

  /** Throws 422 unless the tier exists and is switched on. */
  async assertActiveTier(code: string, field = 'tier'): Promise<string> {
    const c = code.trim().toUpperCase();
    if (!(await this.activeTierCodes()).includes(c)) {
      throw new AppException('TIER_NOT_AVAILABLE', `Tier ${c} is not available. Pick an active tier.`, HttpStatus.UNPROCESSABLE_ENTITY, [
        { field, message: 'Pick an active tier' },
      ]);
    }
    return c;
  }

  async listTiers(): Promise<TierDto[]> {
    const [tiers, partners, certs] = await Promise.all([
      this.prisma.partnerTier.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
      this.prisma.partner.groupBy({ by: ['tier'], _count: { _all: true } }),
      this.prisma.partnerCertificate.groupBy({ by: ['tier'], _count: { _all: true } }),
    ]);
    const p = new Map(partners.map((g) => [g.tier, g._count._all]));
    const c = new Map(certs.map((g) => [g.tier, g._count._all]));
    return tiers.map((t) => {
      const usage = { partners: p.get(t.code) ?? 0, certificates: c.get(t.code) ?? 0 };
      return {
        code: t.code,
        name: t.name,
        defaultMaxOpenTickets: t.defaultMaxOpenTickets,
        defaultMaxRadiusKm: t.defaultMaxRadiusKm,
        priorityWeight: t.priorityWeight,
        minVerifiedEngineers: t.minVerifiedEngineers,
        description: t.description,
        sortOrder: t.sortOrder,
        isActive: t.isActive,
        usage,
        deletable: t.code !== DEFAULT_PARTNER_TIER && usage.partners === 0 && usage.certificates === 0,
      };
    });
  }

  async createTier(input: CreateTierInput, userId: string, meta: RequestMeta): Promise<void> {
    const exists = await this.prisma.partnerTier.findUnique({ where: { code: input.code } });
    if (exists) throw new AppException('TIER_EXISTS', `Tier ${input.code} already exists`, HttpStatus.CONFLICT);
    const max = await this.prisma.partnerTier.aggregate({ _max: { sortOrder: true } });
    await this.prisma.partnerTier.create({
      data: {
        code: input.code,
        name: input.name,
        defaultMaxOpenTickets: input.defaultMaxOpenTickets,
        defaultMaxRadiusKm: input.defaultMaxRadiusKm,
        priorityWeight: input.priorityWeight,
        minVerifiedEngineers: input.minVerifiedEngineers,
        description: input.description ?? null,
        sortOrder: input.sortOrder ?? (max._max.sortOrder ?? 0) + 1,
        isActive: input.isActive ?? true,
      },
    });
    this.tierCache = null;
    await this.record(userId, meta, 'TIER_ADDED', 'partner_tier', input.code, null, input);
  }

  /** Tier defaults apply to partners approved or re-tiered after the change. */
  async updateTier(code: string, input: UpdateTierInput, userId: string, meta: RequestMeta): Promise<void> {
    const before = await this.prisma.partnerTier.findUnique({ where: { code } });
    if (!before) throw new AppException('TIER_NOT_FOUND', 'Tier not found', HttpStatus.NOT_FOUND);
    if (input.isActive === false && code === DEFAULT_PARTNER_TIER) {
      throw new AppException('DEFAULT_TIER', `Tier ${code} is where new partners start, so it must stay on.`, HttpStatus.CONFLICT);
    }
    if (input.isActive === false && before.isActive) {
      const others = await this.prisma.partnerTier.count({ where: { isActive: true, NOT: { code } } });
      if (others === 0) throw new AppException('LAST_TIER', 'At least one tier must stay active.', HttpStatus.CONFLICT);
    }
    await this.prisma.partnerTier.update({ where: { code }, data: input });
    this.tierCache = null;
    const { updatedAt: _u, ...old } = before;
    await this.record(userId, meta, 'TIER_UPDATED', 'partner_tier', code, old, input);
  }

  async deleteTier(code: string, userId: string, meta: RequestMeta): Promise<void> {
    const tier = await this.prisma.partnerTier.findUnique({ where: { code } });
    if (!tier) throw new AppException('TIER_NOT_FOUND', 'Tier not found', HttpStatus.NOT_FOUND);
    if (code === DEFAULT_PARTNER_TIER) {
      throw new AppException('DEFAULT_TIER', `Tier ${code} is where new partners start, so it can't be deleted.`, HttpStatus.CONFLICT);
    }
    const [partners, certificates, others] = await Promise.all([
      this.prisma.partner.count({ where: { tier: code } }),
      this.prisma.partnerCertificate.count({ where: { tier: code } }),
      this.prisma.partnerTier.count({ where: { isActive: true, NOT: { code } } }),
    ]);
    if (partners > 0 || certificates > 0) {
      const parts = [
        partners > 0 ? `${partners} partner${partners === 1 ? '' : 's'}` : null,
        certificates > 0 ? `${certificates} issued certificate${certificates === 1 ? '' : 's'}` : null,
      ].filter(Boolean);
      throw new AppException(
        'TIER_IN_USE',
        `${tier.name} can't be deleted: it is used by ${parts.join(' and ')}. Move those partners to another tier first, or switch this tier off.`,
        HttpStatus.CONFLICT,
      );
    }
    if (tier.isActive && others === 0) throw new AppException('LAST_TIER', 'At least one tier must stay active.', HttpStatus.CONFLICT);
    await this.prisma.partnerTier.delete({ where: { code } });
    this.tierCache = null;
    const { updatedAt: _u, ...old } = tier;
    await this.record(userId, meta, 'TIER_DELETED', 'partner_tier', code, old, null);
  }

  // ---------------------------------------------------------------------------
  // Service range options (km)
  // ---------------------------------------------------------------------------

  /** Range options in km, ascending. Falls back to 10 / 25 / 50 if the setting is missing. */
  async rangeOptions(): Promise<number[]> {
    if (this.rangeCache && Date.now() - this.rangeCache.at < CACHE_MS) return this.rangeCache.km;
    const row = await this.prisma.appSetting.findUnique({ where: { key: SERVICE_RANGES_KEY } });
    const parsed = rangesValueSchema.safeParse(row?.value);
    const km = [...new Set(parsed.success ? parsed.data.optionsKm : [...ALLOCATION_RINGS_KM])].sort((a, b) => a - b);
    this.rangeCache = { at: Date.now(), km };
    return km;
  }

  /** Throws 422 unless km is one of the offered options. */
  async assertRange(km: number | undefined | null, field = 'maxRadiusKm'): Promise<void> {
    if (km === undefined || km === null) return;
    const options = await this.rangeOptions();
    if (!options.includes(km)) {
      throw new AppException('RANGE_NOT_AVAILABLE', `Service range must be one of ${options.join(', ')} km`, HttpStatus.UNPROCESSABLE_ENTITY, [
        { field, message: `Pick ${options.join(' / ')} km` },
      ]);
    }
  }

  async listRanges(): Promise<ServiceRangeDto[]> {
    const [km, used] = await Promise.all([
      this.rangeOptions(),
      this.prisma.partner.groupBy({ by: ['maxRadiusKm'], _count: { _all: true } }),
    ]);
    const counts = new Map(used.map((g) => [g.maxRadiusKm, g._count._all]));
    return km.map((k) => ({ km: k, partners: counts.get(k) ?? 0 }));
  }

  private async saveRanges(next: number[], userId: string, meta: RequestMeta, action: string, before: number[]) {
    const value = { optionsKm: [...new Set(next)].sort((a, b) => a - b) };
    await this.prisma.appSetting.upsert({
      where: { key: SERVICE_RANGES_KEY },
      create: {
        key: SERVICE_RANGES_KEY,
        value: value as Prisma.InputJsonValue,
        description: 'Service range options (km) partners can pick; also the allocation distance rings',
        updatedBy: userId,
      },
      update: { value: value as Prisma.InputJsonValue, version: { increment: 1 }, updatedBy: userId },
    });
    this.rangeCache = null;
    await this.record(userId, meta, action, 'app_setting', SERVICE_RANGES_KEY, { optionsKm: before }, value);
  }

  async addRange(km: number, userId: string, meta: RequestMeta): Promise<void> {
    const current = await this.rangeOptions();
    if (current.includes(km)) throw new AppException('RANGE_EXISTS', `${km} km is already an option`, HttpStatus.CONFLICT);
    if (current.length >= 12) throw new AppException('TOO_MANY_RANGES', 'Keep at most 12 range options', HttpStatus.UNPROCESSABLE_ENTITY);
    await this.saveRanges([...current, km], userId, meta, 'SERVICE_RANGE_ADDED', current);
  }

  async removeRange(km: number, userId: string, meta: RequestMeta): Promise<void> {
    const current = await this.rangeOptions();
    if (!current.includes(km)) throw new AppException('RANGE_NOT_FOUND', `${km} km is not an option`, HttpStatus.NOT_FOUND);
    if (current.length === 1) throw new AppException('LAST_RANGE', 'Keep at least one range option.', HttpStatus.CONFLICT);
    const used = await this.prisma.partner.count({ where: { maxRadiusKm: km } });
    if (used > 0) {
      throw new AppException(
        'RANGE_IN_USE',
        `${km} km can't be removed: ${used} partner${used === 1 ? ' covers' : 's cover'} that range. Change their range first.`,
        HttpStatus.CONFLICT,
      );
    }
    await this.saveRanges(current.filter((k) => k !== km), userId, meta, 'SERVICE_RANGE_REMOVED', current);
  }
}
