import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { computeAuditRowHash } from '../../common/crypto/crypto.util';
import {
  ActorGroup,
  AuditLogRow,
  AuditSummary,
  USER_GROUP_TO_TYPE,
  userGroupOf,
} from '@anexticket/shared';
import { PrismaService } from '../../prisma/prisma.service';

export interface RecordAuditInput {
  actorUserId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  reason?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

const GENESIS_PREV_HASH = '0'.repeat(64);

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Appends a tamper-evident hash-chained audit record.
   * Uses a PostgreSQL transaction-scoped advisory lock so concurrent writers
   * always produce a strictly linear SHA-256 hash chain.
   */
  async record(input: RecordAuditInput): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(782411001)`;
        const last = await tx.auditLog.findFirst({
          orderBy: { id: 'desc' },
          select: { rowHash: true },
        });
        const prevHash = last?.rowHash ?? GENESIS_PREV_HASH;
        const createdAt = new Date();
        const rowHash = computeAuditRowHash(prevHash, {
          actorUserId: input.actorUserId ?? null,
          action: input.action,
          entity: input.entity,
          entityId: input.entityId ?? null,
          reason: input.reason ?? null,
          createdAtIso: createdAt.toISOString(),
        });

        await tx.auditLog.create({
          data: {
            actorUserId: input.actorUserId ?? null,
            action: input.action,
            entity: input.entity,
            entityId: input.entityId ?? null,
            before: input.before ? (input.before as Prisma.InputJsonValue) : Prisma.JsonNull,
            after: input.after ? (input.after as Prisma.InputJsonValue) : Prisma.JsonNull,
            reason: input.reason ?? null,
            ipAddress: input.ipAddress ?? null,
            userAgent: input.userAgent?.slice(0, 512) ?? null,
            requestId: input.requestId ?? null,
            prevHash,
            rowHash,
            createdAt,
          },
        });
      });
    } catch (err) {
      this.logger.error(`Failed to write audit log for ${input.action}`, (err as Error).stack);
    }
  }

  async list(params: {
    page: number;
    limit: number;
    action?: string;
    entity?: string;
    q?: string;
    group?: ActorGroup;
    from?: Date;
    to?: Date;
  }): Promise<{ total: number; items: AuditLogRow[] }> {
    const and: Prisma.AuditLogWhereInput[] = [];
    if (params.action) and.push({ action: { contains: params.action, mode: 'insensitive' } });
    if (params.entity) and.push({ entity: params.entity });
    if (params.group === 'SYSTEM') and.push({ actorUserId: null });
    else if (params.group) and.push({ actor: { userType: USER_GROUP_TO_TYPE[params.group] } });
    if (params.from || params.to) {
      and.push({ createdAt: { ...(params.from ? { gte: params.from } : {}), ...(params.to ? { lte: params.to } : {}) } });
    }
    const q = params.q?.trim();
    if (q) {
      and.push({
        OR: [
          { action: { contains: q.replace(/\s+/g, '_'), mode: 'insensitive' } },
          { entity: { contains: q, mode: 'insensitive' } },
          { entityId: { contains: q, mode: 'insensitive' } },
          { ipAddress: { contains: q } },
          { reason: { contains: q, mode: 'insensitive' } },
          { actor: { fullName: { contains: q, mode: 'insensitive' } } },
          { actor: { email: { contains: q, mode: 'insensitive' } } },
          { actor: { phone: { contains: q } } },
        ],
      });
    }
    const where: Prisma.AuditLogWhereInput = and.length ? { AND: and } : {};

    const [total, items] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        include: {
          actor: { select: { id: true, fullName: true, email: true, phone: true, userType: true } },
        },
      }),
    ]);

    return {
      total,
      items: items.map((row) => {
        const group = row.actor ? userGroupOf(row.actor.userType) : 'SYSTEM';
        return {
          id: row.id.toString(),
          action: row.action,
          entity: row.entity,
          entityId: row.entityId,
          reason: row.reason,
          ipAddress: row.ipAddress,
          userAgent: row.userAgent,
          requestId: row.requestId,
          before: row.before,
          after: row.after,
          prevHash: row.prevHash,
          rowHash: row.rowHash,
          createdAt: row.createdAt.toISOString(),
          actor: row.actor ? { ...row.actor, group } : null,
          actorGroup: group,
        };
      }),
    };
  }

  /** Header numbers and filter options for the audit screen. */
  async summary(): Promise<AuditSummary> {
    const [counts, groups, entities, actions] = await Promise.all([
      this.prisma.$queryRaw<Array<{ total: number; d1: number; d7: number }>>`
        SELECT count(*)::int AS total,
               count(*) FILTER (WHERE created_at > now() - interval '1 day')::int AS d1,
               count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS d7
        FROM audit_logs`,
      this.prisma.$queryRaw<Array<{ user_type: string | null; c: number }>>`
        SELECT u.user_type::text AS user_type, count(*)::int AS c
        FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
        GROUP BY 1`,
      this.prisma.$queryRaw<Array<{ entity: string; c: number }>>`
        SELECT entity, count(*)::int AS c FROM audit_logs GROUP BY 1 ORDER BY 2 DESC`,
      this.prisma.$queryRaw<Array<{ action: string; c: number }>>`
        SELECT action, count(*)::int AS c FROM audit_logs GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
    ]);
    const byGroup: Record<ActorGroup, number> = { ADMIN: 0, PARTNER: 0, ENGINEER: 0, CUSTOMER: 0, SYSTEM: 0 };
    for (const g of groups) byGroup[userGroupOf(g.user_type)] += g.c;
    return {
      total: counts[0]?.total ?? 0,
      last24h: counts[0]?.d1 ?? 0,
      last7d: counts[0]?.d7 ?? 0,
      byGroup,
      entities: entities.map((e) => ({ entity: e.entity, count: e.c })),
      topActions: actions.map((a) => ({ action: a.action, count: a.c })),
    };
  }

  async verifyChainIntegrity(limit = 500): Promise<{ valid: boolean; checked: number; brokenAtId?: string }> {
    const rows = await this.prisma.auditLog.findMany({
      orderBy: { id: 'asc' },
      take: limit,
    });
    let expectedPrev = GENESIS_PREV_HASH;
    for (const row of rows) {
      if (row.prevHash !== expectedPrev) {
        return { valid: false, checked: rows.length, brokenAtId: row.id.toString() };
      }
      const recomputed = computeAuditRowHash(row.prevHash, {
        actorUserId: row.actorUserId,
        action: row.action,
        entity: row.entity,
        entityId: row.entityId,
        reason: row.reason,
        createdAtIso: row.createdAt.toISOString(),
      });
      if (recomputed !== row.rowHash) {
        return { valid: false, checked: rows.length, brokenAtId: row.id.toString() };
      }
      expectedPrev = row.rowHash;
    }
    return { valid: true, checked: rows.length };
  }
}
