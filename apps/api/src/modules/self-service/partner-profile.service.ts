import { HttpStatus, Injectable } from '@nestjs/common';
import {
  PARTNER_CHANGE_FIELD_LABELS,
  type PartnerChangeRequestInput,
  type PartnerContactUpdateInput,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const CONTACT_SELECT = {
  contactEmail: true,
  contactPhone: true,
  addressLine: true,
  city: true,
  state: true,
  pincode: true,
} as const;

/**
 * Company profile for an approved partner: contact details change directly;
 * legal identity (name, GSTIN, PAN, entity type) goes to AnexSECURE as a
 * change request on the partner's message thread, because KYB verified it.
 */
@Injectable()
export class PartnerProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async updateContact(partnerId: string, userId: string, input: PartnerContactUpdateInput, meta: RequestMeta) {
    const before = await this.prisma.partner.findUnique({ where: { id: partnerId }, select: CONTACT_SELECT });
    if (!before) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }
    const data = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) as PartnerContactUpdateInput;
    const after = await this.prisma.partner.update({ where: { id: partnerId }, data, select: CONTACT_SELECT });
    await this.audit.record({
      actorUserId: userId,
      action: 'PARTNER_CONTACT_UPDATED',
      entity: 'partner',
      entityId: partnerId,
      before,
      after,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return after;
  }

  async requestChange(partnerId: string, userId: string, input: PartnerChangeRequestInput, meta: RequestMeta) {
    const message = `[Change request] ${PARTNER_CHANGE_FIELD_LABELS[input.field]} → "${input.newValue}". Reason: ${input.reason}`;
    const row = await this.prisma.partnerInfoMessage.create({
      data: { id: newId(), partnerId, senderUserId: userId, senderSide: 'PARTNER', message: message.slice(0, 1000) },
      select: { id: true, senderSide: true, message: true, createdAt: true },
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'PARTNER_CHANGE_REQUESTED',
      entity: 'partner',
      entityId: partnerId,
      after: { field: input.field, newValue: input.newValue },
      reason: input.reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { id: row.id, senderSide: row.senderSide, message: row.message, createdAt: row.createdAt.toISOString() };
  }
}
