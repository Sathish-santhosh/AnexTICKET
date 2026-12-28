import { Global, HttpStatus, Injectable, Module } from '@nestjs/common';
import { Prisma, PriorityLevel } from '@prisma/client';
import {
  CreateIssueTypeInput,
  CreateProductLineInput,
  Priority,
  ProductLineAdminDto,
  ProductLineOption,
  ProductLineUsage,
  UpdateIssueTypeInput,
  UpdateProductLineInput,
  productLineShortLabel,
  productLineUsageTotal,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TiersService } from './tiers.service';

const CACHE_MS = 30_000;

const EMPTY_USAGE: ProductLineUsage = {
  partners: 0,
  engineers: 0,
  requests: 0,
  customerDevices: 0,
  deviceTypes: 0,
  rateCardItems: 0,
};

/** Plain-language list of what uses a line, e.g. "3 partners, 12 requests". */
function describeUsage(u: ProductLineUsage): string {
  const parts: string[] = [];
  const add = (n: number, one: string, many: string) => n > 0 && parts.push(`${n} ${n === 1 ? one : many}`);
  add(u.partners, 'partner', 'partners');
  add(u.engineers, 'engineer', 'engineers');
  add(u.requests, 'service request', 'service requests');
  add(u.customerDevices, 'customer device', 'customer devices');
  add(u.deviceTypes, 'device type', 'device types');
  add(u.rateCardItems, 'rate card item', 'rate card items');
  return parts.join(', ');
}

/** Upper-snake slug for issue codes: "Camera offline!" -> "CAMERA_OFFLINE". */
function slug(text: string): string {
  return text
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

/**
 * The live product-line catalogue (`service_categories`). Admins add, rename, deactivate
 * and delete lines; every other module asks this service which codes are active.
 * A line in use anywhere can only be deactivated, so history is never orphaned.
 */
@Injectable()
export class ProductLinesService {
  private cache: { at: number; lines: ProductLineOption[] } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private invalidate(): void {
    this.cache = null;
  }

  /** Active lines in display order (cached briefly; cleared on every admin change). */
  async active(): Promise<ProductLineOption[]> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.lines;
    const rows = await this.prisma.serviceCategory.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    });
    const lines = rows.map((r) => this.toOption(r));
    this.cache = { at: Date.now(), lines };
    return lines;
  }

  async activeCodes(): Promise<string[]> {
    return (await this.active()).map((l) => l.code);
  }

  /** Throws 422 when any code is not an active product line. Returns the codes de-duplicated. */
  async assertActive(codes: readonly string[], field = 'serviceCategories'): Promise<string[]> {
    const unique = [...new Set(codes.map((c) => c.trim().toUpperCase()))];
    const allowed = new Set(await this.activeCodes());
    const bad = unique.filter((c) => !allowed.has(c));
    if (bad.length > 0) {
      throw new AppException(
        'PRODUCT_LINE_NOT_AVAILABLE',
        `${bad.join(', ')} ${bad.length === 1 ? 'is' : 'are'} not an active product line. Pick from the current list.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ field, message: 'Pick an active product line' }],
      );
    }
    return unique;
  }

  private toOption(r: {
    code: string;
    name: string;
    shortName: string | null;
    description: string | null;
    sortOrder: number;
    isActive: boolean;
  }): ProductLineOption {
    return {
      code: r.code,
      name: r.name,
      shortName: r.shortName || productLineShortLabel(r.code) || r.name,
      description: r.description,
      sortOrder: r.sortOrder,
      isActive: r.isActive,
    };
  }

  /** Usage counts for every line, keyed by code. */
  private async usageByCode(): Promise<Map<string, ProductLineUsage>> {
    const [partners, engineers, requests, devices, deviceTypes, rateCards] = await Promise.all([
      // A partner "uses" a line when it is on the profile or in the services list
      this.prisma.$queryRaw<Array<{ code: string; n: number }>>`
        SELECT code, COUNT(DISTINCT partner_id)::int AS n FROM (
          SELECT unnest(service_categories) AS code, id AS partner_id FROM partners
          UNION
          SELECT service_category_code AS code, partner_id FROM partner_services
        ) x GROUP BY code`,
      this.prisma.$queryRaw<Array<{ code: string; n: number }>>`
        SELECT service_category_code AS code, COUNT(DISTINCT engineer_id)::int AS n
        FROM engineer_skills GROUP BY service_category_code`,
      this.prisma.$queryRaw<Array<{ code: string; n: number }>>`
        SELECT c.code, COUNT(t.id)::int AS n FROM tickets t
        JOIN service_categories c ON c.id = t.service_category_id GROUP BY c.code`,
      this.prisma.$queryRaw<Array<{ code: string; n: number }>>`
        SELECT dt.service_category_code AS code, COUNT(cd.id)::int AS n FROM customer_devices cd
        JOIN device_types dt ON dt.id = cd.device_type_id
        WHERE dt.service_category_code IS NOT NULL GROUP BY dt.service_category_code`,
      this.prisma.$queryRaw<Array<{ code: string; n: number }>>`
        SELECT service_category_code AS code, COUNT(*)::int AS n FROM device_types
        WHERE service_category_code IS NOT NULL GROUP BY service_category_code`,
      this.prisma.$queryRaw<Array<{ code: string; n: number }>>`
        SELECT c.code, COUNT(r.id)::int AS n FROM rate_card_items r
        JOIN service_categories c ON c.id = r.service_category_id GROUP BY c.code`,
    ]);
    const out = new Map<string, ProductLineUsage>();
    const put = (rows: Array<{ code: string; n: number }>, key: keyof ProductLineUsage) => {
      for (const r of rows) {
        const u = out.get(r.code) ?? { ...EMPTY_USAGE };
        u[key] = Number(r.n);
        out.set(r.code, u);
      }
    };
    put(partners, 'partners');
    put(engineers, 'engineers');
    put(requests, 'requests');
    put(devices, 'customerDevices');
    put(deviceTypes, 'deviceTypes');
    put(rateCards, 'rateCardItems');
    return out;
  }

  /** Every line (active and inactive) with usage and issue types, for Settings → Products. */
  async listForAdmin(): Promise<ProductLineAdminDto[]> {
    const [rows, usage, issueUse] = await Promise.all([
      this.prisma.serviceCategory.findMany({
        orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
        include: { issueTypes: { orderBy: [{ isActive: 'desc' }, { name: 'asc' }] } },
      }),
      this.usageByCode(),
      this.prisma.ticket.groupBy({ by: ['issueTypeId'], _count: { _all: true } }),
    ]);
    const issueCount = new Map(issueUse.map((g) => [g.issueTypeId, g._count._all]));
    return rows.map((r) => {
      const u = usage.get(r.code) ?? { ...EMPTY_USAGE };
      return {
        ...this.toOption(r),
        id: r.id,
        usage: u,
        deletable: productLineUsageTotal(u) === 0,
        issueTypes: r.issueTypes.map((i) => ({
          code: i.code,
          name: i.name,
          defaultPriority: i.defaultPriority as Priority,
          isActive: i.isActive,
          requests: issueCount.get(i.id) ?? 0,
        })),
      };
    });
  }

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

  private async findLine(code: string) {
    const line = await this.prisma.serviceCategory.findUnique({ where: { code } });
    if (!line) throw new AppException('PRODUCT_LINE_NOT_FOUND', `Product line ${code} not found`, HttpStatus.NOT_FOUND);
    return line;
  }

  /**
   * A new line starts with one "General service" issue so customers can raise
   * requests for it straight away; admins add more issues afterwards.
   */
  async create(input: CreateProductLineInput, userId: string, meta: RequestMeta): Promise<void> {
    const exists = await this.prisma.serviceCategory.findUnique({ where: { code: input.code } });
    if (exists) {
      throw new AppException(
        'PRODUCT_LINE_EXISTS',
        exists.isActive
          ? `A product line with code ${input.code} already exists`
          : `${input.code} already exists but is switched off. Switch it back on instead of adding it again.`,
        HttpStatus.CONFLICT,
      );
    }
    const max = await this.prisma.serviceCategory.aggregate({ _max: { sortOrder: true } });
    const id = newId();
    await this.prisma.$transaction([
      this.prisma.serviceCategory.create({
        data: {
          id,
          code: input.code,
          name: input.name,
          shortName: input.shortName || null,
          description: input.description || null,
          sortOrder: input.sortOrder ?? (max._max.sortOrder ?? 0) + 1,
        },
      }),
      this.prisma.issueType.create({
        data: {
          id: newId(),
          serviceCategoryId: id,
          code: `${input.code}_GENERAL`.slice(0, 80),
          name: 'General service / fault',
          defaultPriority: PriorityLevel.NORMAL,
        },
      }),
    ]);
    this.invalidate();
    await this.record(userId, meta, 'PRODUCT_LINE_ADDED', 'product_line', input.code, null, input);
  }

  /** Rename, reorder or switch a line on/off. Switching off keeps every existing record. */
  async update(code: string, input: UpdateProductLineInput, userId: string, meta: RequestMeta): Promise<void> {
    const before = await this.findLine(code);
    if (!input.isActive && before.isActive) {
      const remaining = await this.prisma.serviceCategory.count({ where: { isActive: true, NOT: { code } } });
      if (remaining === 0) {
        throw new AppException(
          'LAST_PRODUCT_LINE',
          'At least one product line must stay active, or nobody can raise a request.',
          HttpStatus.CONFLICT,
        );
      }
    }
    await this.prisma.serviceCategory.update({
      where: { code },
      data: {
        name: input.name,
        shortName: input.shortName ?? null,
        description: input.description ?? null,
        sortOrder: input.sortOrder,
        isActive: input.isActive,
      },
    });
    this.invalidate();
    const { id: _i, createdAt: _c, updatedAt: _u, ...old } = before;
    await this.record(userId, meta, input.isActive === before.isActive ? 'PRODUCT_LINE_UPDATED' : input.isActive ? 'PRODUCT_LINE_ENABLED' : 'PRODUCT_LINE_DISABLED', 'product_line', code, old, input);
  }

  /**
   * Delete only when nothing uses the line. Otherwise 409 with a plain message listing
   * what uses it, so the admin can switch it off instead.
   */
  async remove(code: string, userId: string, meta: RequestMeta): Promise<void> {
    const line = await this.findLine(code);
    const usage = (await this.usageByCode()).get(code) ?? { ...EMPTY_USAGE };
    if (productLineUsageTotal(usage) > 0) {
      throw new AppException(
        'PRODUCT_LINE_IN_USE',
        `${line.name} can't be deleted: it is used by ${describeUsage(usage)}. Update those records first, or switch the line off so nobody new can pick it.`,
        HttpStatus.CONFLICT,
        Object.entries(usage)
          .filter(([, n]) => n > 0)
          .map(([field, n]) => ({ field, message: String(n) })),
      );
    }
    const active = await this.prisma.serviceCategory.count({ where: { isActive: true, NOT: { code } } });
    if (line.isActive && active === 0) {
      throw new AppException('LAST_PRODUCT_LINE', 'At least one product line must stay active.', HttpStatus.CONFLICT);
    }
    try {
      await this.prisma.$transaction([
        // Issue types belong to the line; with no requests on the line none of them is referenced
        this.prisma.issueType.deleteMany({ where: { serviceCategoryId: line.id } }),
        this.prisma.serviceCategory.delete({ where: { id: line.id } }),
      ]);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2003' || err.code === 'P2014')) {
        throw new AppException('PRODUCT_LINE_IN_USE', `${line.name} is still linked to other records. Switch it off instead.`, HttpStatus.CONFLICT);
      }
      throw err;
    }
    this.invalidate();
    await this.record(userId, meta, 'PRODUCT_LINE_DELETED', 'product_line', code, { name: line.name, shortName: line.shortName, description: line.description }, null);
  }

  // ---------------------------------------------------------------------------
  // Issue types under a line (what customers pick when they raise a request)
  // ---------------------------------------------------------------------------

  async addIssueType(lineCode: string, input: CreateIssueTypeInput, userId: string, meta: RequestMeta): Promise<void> {
    const line = await this.findLine(lineCode);
    const base = `${line.code}_${slug(input.name) || 'ISSUE'}`.slice(0, 74);
    let code = base;
    for (let n = 2; await this.prisma.issueType.findUnique({ where: { code } }); n += 1) code = `${base}_${n}`;
    await this.prisma.issueType.create({
      data: {
        id: newId(),
        serviceCategoryId: line.id,
        code,
        name: input.name,
        defaultPriority: input.defaultPriority as PriorityLevel,
      },
    });
    await this.record(userId, meta, 'ISSUE_TYPE_ADDED', 'issue_type', code, null, { productLine: line.code, ...input });
  }

  async updateIssueType(code: string, input: UpdateIssueTypeInput, userId: string, meta: RequestMeta): Promise<void> {
    const before = await this.prisma.issueType.findUnique({ where: { code } });
    if (!before) throw new AppException('ISSUE_TYPE_NOT_FOUND', 'Issue type not found', HttpStatus.NOT_FOUND);
    await this.prisma.issueType.update({
      where: { code },
      data: { name: input.name, defaultPriority: input.defaultPriority as PriorityLevel, isActive: input.isActive },
    });
    await this.record(userId, meta, 'ISSUE_TYPE_UPDATED', 'issue_type', code, { name: before.name, defaultPriority: before.defaultPriority, isActive: before.isActive }, input);
  }

  async removeIssueType(code: string, userId: string, meta: RequestMeta): Promise<void> {
    const issue = await this.prisma.issueType.findUnique({ where: { code } });
    if (!issue) throw new AppException('ISSUE_TYPE_NOT_FOUND', 'Issue type not found', HttpStatus.NOT_FOUND);
    const used = await this.prisma.ticket.count({ where: { issueTypeId: issue.id } });
    if (used > 0) {
      throw new AppException(
        'ISSUE_TYPE_IN_USE',
        `"${issue.name}" can't be deleted: ${used} service request${used === 1 ? ' uses' : 's use'} it. Switch it off instead.`,
        HttpStatus.CONFLICT,
      );
    }
    await this.prisma.issueType.delete({ where: { id: issue.id } });
    await this.record(userId, meta, 'ISSUE_TYPE_DELETED', 'issue_type', code, { name: issue.name, defaultPriority: issue.defaultPriority }, null);
  }
}

/** Global so partner, engineer, customer, device and allocation modules can validate codes. */
@Global()
@Module({
  providers: [ProductLinesService, TiersService],
  exports: [ProductLinesService, TiersService],
})
export class CatalogModule {}
