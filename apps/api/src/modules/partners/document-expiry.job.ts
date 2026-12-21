import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DocumentReviewStatus, PartnerDocumentType } from '@prisma/client';
import { newId } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const MANDATORY_DOC_TYPES = new Set<PartnerDocumentType>([
  PartnerDocumentType.GST_CERTIFICATE,
  PartnerDocumentType.PAN_CARD,
  PartnerDocumentType.INCORPORATION_CERTIFICATE,
  PartnerDocumentType.INSURANCE_POLICY,
]);

export interface ExpiryJobSummary {
  remindedCount: number;
  invalidatedPartners: string[];
}

@Injectable()
export class DocumentExpiryJob {
  private readonly logger = new Logger(DocumentExpiryJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async handleScheduledCheck(): Promise<void> {
    const summary = await this.runExpiryCheck();
    this.logger.log(
      `Document expiry sweep finished: reminders=${summary.remindedCount}, invalidatedPartners=${summary.invalidatedPartners.length}`,
    );
  }

  /**
   * Checks documents expiring within 30 days (emits outbox reminders) and
   * marks partners.documentsValid=false when any mandatory approved doc is expired.
   */
  async runExpiryCheck(referenceDate = new Date()): Promise<ExpiryJobSummary> {
    const today = new Date(
      Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), referenceDate.getUTCDate()),
    );
    const thirtyDaysLater = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);

    const docs = await this.prisma.partnerDocument.findMany({
      where: {
        expiresAt: { not: null, lte: thirtyDaysLater },
        reviewStatus: DocumentReviewStatus.APPROVED,
      },
      include: { partner: { select: { id: true, legalName: true, documentsValid: true } } },
    });

    let remindedCount = 0;
    const invalidatedSet = new Set<string>();

    for (const doc of docs) {
      if (!doc.expiresAt) continue;
      const isExpired = doc.expiresAt.getTime() < today.getTime();
      const daysRemaining = Math.ceil((doc.expiresAt.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));

      if (
        isExpired &&
        MANDATORY_DOC_TYPES.has(doc.docType) &&
        doc.partner.documentsValid &&
        !invalidatedSet.has(doc.partnerId)
      ) {
        await this.prisma.$transaction(async (tx) => {
          await tx.partner.update({
            where: { id: doc.partnerId },
            data: { documentsValid: false },
          });
          await tx.outboxEvent.create({
            data: {
              id: newId(),
              aggregate: 'partner_document',
              aggregateId: doc.id,
              type: 'PARTNER_DOCUMENT_EXPIRED',
              payload: {
                partnerId: doc.partnerId,
                documentId: doc.id,
                docType: doc.docType,
                expiresAt: doc.expiresAt!.toISOString().slice(0, 10),
              },
            },
          });
        });

        await this.audit.record({
          actorUserId: null,
          action: 'PARTNER_DOCUMENTS_EXPIRED',
          entity: 'partner',
          entityId: doc.partnerId,
          before: { documentsValid: true },
          after: { documentsValid: false, expiredDocId: doc.id, docType: doc.docType },
          reason: `Mandatory document ${doc.docType} expired on ${doc.expiresAt.toISOString().slice(0, 10)}`,
        });
        invalidatedSet.add(doc.partnerId);
      } else if (!isExpired && daysRemaining <= 30) {
        await this.prisma.outboxEvent.create({
          data: {
            id: newId(),
            aggregate: 'partner_document',
            aggregateId: doc.id,
            type: 'DOCUMENT_EXPIRY_REMINDER',
            payload: {
              partnerId: doc.partnerId,
              documentId: doc.id,
              docType: doc.docType,
              daysRemaining,
              expiresAt: doc.expiresAt.toISOString().slice(0, 10),
            },
          },
        });
        remindedCount += 1;
      }
    }

    return {
      remindedCount,
      invalidatedPartners: Array.from(invalidatedSet),
    };
  }
}
