import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { computeAuditRowHash } from '../../common/crypto/crypto.util';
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
  }) {
    const where: Prisma.AuditLogWhereInput = {};
    if (params.action) where.action = { contains: params.action, mode: 'insensitive' };
    if (params.entity) where.entity = params.entity;

    const [total, items] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        include: {
          actor: { select: { id: true, fullName: true, email: true, userType: true } },
        },
      }),
    ]);

    return {
      total,
      items: items.map((row) => ({
        ...row,
        id: row.id.toString(),
      })),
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
