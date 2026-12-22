import { HttpStatus, Injectable } from '@nestjs/common';
import { RateCardItemDto, RateCardUpdateInput, rateCardUpdateSchema } from '@anexticket/shared';
import { z } from 'zod';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { toRateCardDto } from '../customers/customers.service';

type ParsedRateCard = z.output<typeof rateCardUpdateSchema>;

@Injectable()
export class RateCardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<RateCardItemDto[]> {
    const rows = await this.prisma.rateCardItem.findMany({
      include: { serviceCategory: { select: { code: true, sortOrder: true } } },
      orderBy: [{ serviceCategory: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map(toRateCardDto);
  }

  /**
   * Replaces the whole rate card. Lines left out are deactivated (never deleted:
   * every request keeps its own snapshot of the prices the customer accepted).
   */
  async replace(input: RateCardUpdateInput | ParsedRateCard, actorUserId: string, meta: RequestMeta) {
    const items = (input as ParsedRateCard).items;
    const codes = items.map((i) => i.code);
    const dup = codes.find((c, i) => codes.indexOf(c) !== i);
    if (dup) {
      throw new AppException('DUPLICATE_CODE', `Code ${dup} is used twice`, HttpStatus.UNPROCESSABLE_ENTITY, [
        { field: 'items', message: `Duplicate code ${dup}` },
      ]);
    }
    const categories = await this.prisma.serviceCategory.findMany({ select: { id: true, code: true } });
    const categoryId = new Map(categories.map((c) => [c.code, c.id]));
    const before = await this.list();
    const beforeById = new Map(before.map((b) => [b.id, b]));
    for (const item of items) {
      if (item.id && !beforeById.has(item.id)) {
        throw new AppException('RATE_CARD_ITEM_NOT_FOUND', 'Unknown rate card line', HttpStatus.NOT_FOUND);
      }
      if (!categoryId.has(item.productLine)) {
        throw new AppException('UNKNOWN_PRODUCT_LINE', `Unknown product line ${item.productLine}`, HttpStatus.BAD_REQUEST);
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const keepIds = items.filter((i) => i.id).map((i) => i.id as string);
      await tx.rateCardItem.updateMany({
        where: { id: { notIn: keepIds } },
        data: { isActive: false },
      });
      // Free codes first so renames between lines cannot collide on the unique index
      for (const item of items.filter((i) => i.id)) {
        await tx.rateCardItem.update({ where: { id: item.id }, data: { code: `__tmp_${item.id}` } });
      }
      for (const item of items) {
        const data = {
          serviceCategoryId: categoryId.get(item.productLine) as string,
          code: item.code,
          name: item.name,
          description: item.description ?? null,
          unit: item.unit,
          pricePaise: item.pricePaise,
          sortOrder: item.sortOrder,
          isActive: item.isActive,
        };
        if (item.id) {
          await tx.rateCardItem.update({ where: { id: item.id }, data });
        } else {
          const clash = await tx.rateCardItem.findUnique({ where: { code: item.code } });
          if (clash) {
            throw new AppException('DUPLICATE_CODE', `Code ${item.code} already exists`, HttpStatus.CONFLICT);
          }
          await tx.rateCardItem.create({ data: { id: newId(), ...data } });
        }
      }
    });

    const after = await this.list();
    await this.audit.record({
      actorUserId,
      action: 'RATE_CARD_UPDATED',
      entity: 'rate_card',
      entityId: 'rate_card',
      before: { items: before.map(({ code, pricePaise, isActive }) => ({ code, pricePaise, isActive })) },
      after: { items: after.map(({ code, pricePaise, isActive }) => ({ code, pricePaise, isActive })) },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return after;
  }
}
