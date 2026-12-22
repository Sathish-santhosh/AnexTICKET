import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import crypto from 'crypto';
import { verify } from '@node-rs/argon2';
import {
  DocumentReviewStatus,
  DocumentScanStatus,
  KybCheckType,
  PartnerApprovalStatus,
  PartnerDocumentType,
  Prisma,
  UserStatus,
  UserType,
} from '@prisma/client';
import { z } from 'zod';
import {
  OnboardingSessionData,
  PartnerDossierData,
  PartnerFinancialMaskedView,
  partnerFinancialsSchema,
  partnerOnboardingProfileSchema,
  partnerServicesUpdateSchema,
  PresignedPostPayload,
  presignPartnerDocumentSchema,
} from '@anexticket/shared';
import { decryptSecret, encryptSecret } from '../../common/crypto/crypto.util';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { GeoService } from '../geo/geo.service';
import { KYB_PROVIDER, KybProvider } from '../kyb/kyb-provider.interface';
import { StorageService } from '../storage/storage.service';
import { OnboardingTokenService } from './onboarding-token.service';
import { isLocked, recordFailedPassword } from '../auth/password-lockout';

@Injectable()
export class PartnerOnboardingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly geo: GeoService,
    private readonly onboardingTokens: OnboardingTokenService,
    @Inject(KYB_PROVIDER) private readonly kybProvider: KybProvider,
  ) {}

  async createOnboardingSession(email: string, password: string): Promise<OnboardingSessionData> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { partnerLink: { include: { partner: true } } },
    });

    if (
      !user ||
      !user.passwordHash ||
      user.deletedAt ||
      user.status !== UserStatus.ACTIVE ||
      user.userType !== UserType.PARTNER_USER ||
      !user.partnerLink?.partner
    ) {
      throw new AppException(
        'INVALID_CREDENTIALS',
        'Invalid partner email or password',
        HttpStatus.UNAUTHORIZED,
      );
    }

    // Same lockout as the desk login: this endpoint must not be a lockout-free password oracle.
    // A locked account gets the generic error so the response does not reveal the lock.
    if (isLocked(user)) {
      throw new AppException(
        'INVALID_CREDENTIALS',
        'Invalid partner email or password',
        HttpStatus.UNAUTHORIZED,
      );
    }
    const ok = await verify(user.passwordHash, password);
    if (!ok) {
      await recordFailedPassword(this.prisma, user.id);
      throw new AppException(
        'INVALID_CREDENTIALS',
        'Invalid partner email or password',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const partner = user.partnerLink.partner;
    if (partner.approvalStatus === PartnerApprovalStatus.APPROVED) {
      throw new AppException(
        'ALREADY_APPROVED',
        'Your partner account is already approved. Please sign in normally on the Partner Desk tab.',
        HttpStatus.CONFLICT,
      );
    }

    const { token, expiresInSeconds } = this.onboardingTokens.signToken({
      sub: user.id,
      partnerId: partner.id,
    });

    return {
      onboardingToken: token,
      expiresInSeconds,
      partner: {
        id: partner.id,
        legalName: partner.legalName,
        tradeName: partner.tradeName,
        entityType: partner.entityType,
        gstin: partner.gstin,
        pan: partner.pan,
        contactEmail: partner.contactEmail,
        contactPhone: partner.contactPhone,
        addressLine: partner.addressLine,
        city: partner.city,
        state: partner.state,
        pincode: partner.pincode,
        serviceCategories: partner.serviceCategories,
        teamSize: partner.teamSize,
        approvalStatus: partner.approvalStatus,
        rejectionReason: partner.rejectionReason,
        status: partner.status,
        tier: partner.tier,
        maxOpenTickets: partner.maxOpenTickets,
        maxRadiusKm: partner.maxRadiusKm,
        openTicketCount: partner.openTicketCount,
        documentsValid: partner.documentsValid,
        approvedAt: partner.approvedAt?.toISOString() ?? null,
        createdAt: partner.createdAt.toISOString(),
        owner: {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          phone: user.phone,
          status: user.status,
        },
      },
    };
  }

  async getDossier(partnerId: string): Promise<PartnerDossierData> {
    const partner = await this.prisma.partner.findUnique({
      where: { id: partnerId },
      include: {
        partnerUsers: {
          orderBy: [{ isOwner: 'desc' }, { createdAt: 'asc' }],
          take: 1,
          include: {
            user: { select: { id: true, fullName: true, email: true, phone: true, status: true } },
          },
        },
        documents: { orderBy: { createdAt: 'desc' } },
        services: { orderBy: { serviceCategoryCode: 'asc' } },
        kybChecks: { orderBy: { createdAt: 'desc' } },
        statusHistory: { orderBy: { createdAt: 'desc' } },
        infoMessages: { orderBy: { createdAt: 'asc' } },
        financials: { select: { id: true } },
        engineers: {
          orderBy: { createdAt: 'desc' },
          include: {
            skills: true,
            _count: { select: { documents: true } },
          },
        },
      },
    });

    if (!partner) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }

    const coverages = await this.prisma.$queryRaw<
      Array<{
        id: string;
        pincode: string;
        label: string | null;
        radiusKm: number;
        latitude: number;
        longitude: number;
        isActive: boolean;
        areaSqKm: number | null;
      }>
    >`
      SELECT
        "id",
        "pincode",
        "label",
        "radius_km" AS "radiusKm",
        "latitude",
        "longitude",
        "is_active" AS "isActive",
        CASE WHEN "coverage_area" IS NOT NULL THEN ROUND((ST_Area("coverage_area") / 1000000.0)::numeric, 2)::float8 ELSE NULL END AS "areaSqKm"
      FROM "partner_coverage"
      WHERE "partner_id" = ${partnerId}::uuid
      ORDER BY "created_at" DESC
    `;

    const thirtyDaysOut = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const expiringDocsCount = partner.documents.filter(
      (d) => d.expiresAt && d.expiresAt.getTime() <= thirtyDaysOut.getTime(),
    ).length;

    return {
      partner: {
        id: partner.id,
        legalName: partner.legalName,
        tradeName: partner.tradeName,
        entityType: partner.entityType,
        gstin: partner.gstin,
        pan: partner.pan,
        contactEmail: partner.contactEmail,
        contactPhone: partner.contactPhone,
        addressLine: partner.addressLine,
        city: partner.city,
        state: partner.state,
        pincode: partner.pincode,
        serviceCategories: partner.serviceCategories,
        teamSize: partner.teamSize,
        approvalStatus: partner.approvalStatus,
        rejectionReason: partner.rejectionReason,
        status: partner.status,
        tier: partner.tier,
        maxOpenTickets: partner.maxOpenTickets,
        maxRadiusKm: partner.maxRadiusKm,
        openTicketCount: partner.openTicketCount,
        documentsValid: partner.documentsValid,
        approvedAt: partner.approvedAt?.toISOString() ?? null,
        createdAt: partner.createdAt.toISOString(),
        owner: partner.partnerUsers[0]?.user ?? null,
      },
      documents: partner.documents.map((d) => ({
        id: d.id,
        partnerId: d.partnerId,
        docType: d.docType,
        originalName: d.originalName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        docNumberMasked: d.docNumberMasked,
        scanStatus: d.scanStatus,
        reviewStatus: d.reviewStatus,
        rejectionReason: d.rejectionReason,
        expiresAt: d.expiresAt ? d.expiresAt.toISOString().slice(0, 10) : null,
        createdAt: d.createdAt.toISOString(),
      })),
      services: partner.services.map((s) => ({
        id: s.id,
        serviceCategoryCode: s.serviceCategoryCode,
        experienceYears: s.experienceYears,
        isActive: s.isActive,
        notes: s.notes,
      })),
      coverages,
      kybChecks: partner.kybChecks.map((c) => ({
        id: c.id,
        checkType: c.checkType,
        status: c.status,
        provider: c.provider,
        providerRef: c.providerRef,
        summary: (c.summary as Record<string, unknown> | null) ?? null,
        checkedAt: c.checkedAt?.toISOString() ?? null,
      })),
      statusHistory: partner.statusHistory.map((h) => ({
        id: h.id,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        actorUserId: h.actorUserId,
        note: h.note,
        createdAt: h.createdAt.toISOString(),
      })),
      infoMessages: partner.infoMessages.map((m) => ({
        id: m.id,
        senderSide: m.senderSide,
        message: m.message,
        createdAt: m.createdAt.toISOString(),
      })),
      engineers: partner.engineers.map((e) => ({
        id: e.id,
        partnerId: e.partnerId,
        userId: e.userId,
        anexEngineerId: e.anexEngineerId,
        employeeCode: e.employeeCode,
        fullName: e.fullName,
        phone: e.phone,
        email: e.email,
        aadhaarLast4: e.aadhaarLast4,
        verificationStatus: e.verificationStatus,
        rejectionReason: e.rejectionReason,
        isActive: e.isActive,
        skills: e.skills.map((sk) => sk.serviceCategoryCode),
        documentsCount: e._count.documents,
        createdAt: e.createdAt.toISOString(),
      })),
      hasFinancials: Boolean(partner.financials),
      expiringDocsCount,
    };
  }

  async updateProfile(
    partnerId: string,
    userId: string,
    input: z.infer<typeof partnerOnboardingProfileSchema>,
    meta: RequestMeta,
  ) {
    const updated = await this.prisma.partner.update({
      where: { id: partnerId },
      data: {
        ...(input.companyName ? { legalName: input.companyName.trim() } : {}),
        ...(input.tradeName !== undefined ? { tradeName: input.tradeName?.trim() || null } : {}),
        ...(input.entityType ? { entityType: input.entityType } : {}),
        ...(input.gstin !== undefined ? { gstin: input.gstin ?? null } : {}),
        ...(input.pan !== undefined ? { pan: input.pan ?? null } : {}),
        ...(input.addressLine ? { addressLine: input.addressLine.trim() } : {}),
        ...(input.city ? { city: input.city.trim() } : {}),
        ...(input.state ? { state: input.state.trim() } : {}),
        ...(input.pincode ? { pincode: input.pincode } : {}),
        ...(input.teamSize ? { teamSize: input.teamSize } : {}),
      },
      select: { id: true, legalName: true, gstin: true, pan: true, city: true, pincode: true },
    });

    await this.audit.record({
      actorUserId: userId,
      action: 'PARTNER_PROFILE_UPDATED',
      entity: 'partner',
      entityId: partnerId,
      after: updated,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return updated;
  }

  async presignDocument(
    partnerId: string,
    userId: string,
    input: z.infer<typeof presignPartnerDocumentSchema>,
  ): Promise<PresignedPostPayload> {
    const env = loadEnv();
    const documentId = newId();
    const bucket = env.S3_BUCKET_PARTNER_DOCS;
    const s3Key = this.storage.buildPartnerDocKey(partnerId, documentId, input.fileName);

    const presigned = await this.storage.createPresignedUploadPost({
      bucket,
      s3Key,
      mimeType: input.mimeType,
      maxBytes: Math.max(input.sizeBytes, 10 * 1024 * 1024),
    });

    await this.prisma.partnerDocument.create({
      data: {
        id: documentId,
        partnerId,
        docType: input.docType as PartnerDocumentType,
        bucket,
        s3Key,
        originalName: input.fileName.slice(0, 255),
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        docNumberMasked: input.docNumberMasked ?? null,
        scanStatus: DocumentScanStatus.PENDING,
        reviewStatus: DocumentReviewStatus.PENDING,
        expiresAt: input.expiresAt ? new Date(`${input.expiresAt}T00:00:00.000Z`) : null,
        uploadedById: userId,
      },
    });

    return {
      documentId,
      uploadUrl: presigned.uploadUrl,
      fields: presigned.fields,
      bucket,
      s3Key,
      expiresInSeconds: presigned.expiresInSeconds,
    };
  }

  async confirmDocument(partnerId: string, userId: string, documentId: string, meta: RequestMeta) {
    const doc = await this.prisma.partnerDocument.findFirst({
      where: { id: documentId, partnerId },
    });
    if (!doc) {
      throw new AppException('NOT_FOUND', 'Document upload record not found', HttpStatus.NOT_FOUND);
    }

    const result = await this.storage.verifyUploadedObject({
      bucket: doc.bucket,
      s3Key: doc.s3Key,
      declaredMime: doc.mimeType,
    });

    const updated = await this.prisma.partnerDocument.update({
      where: { id: doc.id },
      data: {
        scanStatus: result.scanStatus,
        sha256: result.sha256,
        sizeBytes: result.sizeBytes,
        ...(result.scanStatus === 'QUARANTINED'
          ? {
              reviewStatus: DocumentReviewStatus.REJECTED,
              rejectionReason: 'File quarantined by malware scanner',
            }
          : {}),
      },
      select: {
        id: true,
        docType: true,
        originalName: true,
        mimeType: true,
        sizeBytes: true,
        scanStatus: true,
        reviewStatus: true,
        expiresAt: true,
      },
    });

    await this.audit.record({
      actorUserId: userId,
      action: result.scanStatus === 'CLEAN' ? 'PARTNER_DOC_UPLOADED' : 'PARTNER_DOC_QUARANTINED',
      entity: 'partner_document',
      entityId: doc.id,
      after: { partnerId, docType: doc.docType, scanStatus: result.scanStatus },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return updated;
  }

  async upsertFinancials(
    partnerId: string,
    userId: string,
    input: z.infer<typeof partnerFinancialsSchema>,
    meta: RequestMeta,
  ): Promise<PartnerFinancialMaskedView> {
    const env = loadEnv();
    const now = new Date();
    const last4 = input.bankAccountNumber.slice(-4);
    const ifscPrefix = input.ifscCode.slice(0, 4);

    const record = await this.prisma.partnerFinancial.upsert({
      where: { partnerId },
      create: {
        id: newId(),
        partnerId,
        bankName: input.bankName.trim(),
        accountHolderName: input.accountHolderName.trim(),
        bankAccountEnc: encryptSecret(input.bankAccountNumber, env.DATA_ENCRYPTION_KEY),
        bankAccountLast4: last4,
        ifscEnc: encryptSecret(input.ifscCode, env.DATA_ENCRYPTION_KEY),
        ifscPrefix,
        annualTurnoverPaiseEnc: encryptSecret(
          String(input.annualTurnoverPaise),
          env.DATA_ENCRYPTION_KEY,
        ),
        netWorthPaiseEnc:
          input.netWorthPaise !== undefined
            ? encryptSecret(String(input.netWorthPaise), env.DATA_ENCRYPTION_KEY)
            : null,
        turnoverBand: input.turnoverBand,
        financialYear: input.financialYear,
        consentGivenAt: now,
        reviewStatus: DocumentReviewStatus.PENDING,
      },
      update: {
        bankName: input.bankName.trim(),
        accountHolderName: input.accountHolderName.trim(),
        bankAccountEnc: encryptSecret(input.bankAccountNumber, env.DATA_ENCRYPTION_KEY),
        bankAccountLast4: last4,
        ifscEnc: encryptSecret(input.ifscCode, env.DATA_ENCRYPTION_KEY),
        ifscPrefix,
        annualTurnoverPaiseEnc: encryptSecret(
          String(input.annualTurnoverPaise),
          env.DATA_ENCRYPTION_KEY,
        ),
        netWorthPaiseEnc:
          input.netWorthPaise !== undefined
            ? encryptSecret(String(input.netWorthPaise), env.DATA_ENCRYPTION_KEY)
            : null,
        turnoverBand: input.turnoverBand,
        financialYear: input.financialYear,
        consentGivenAt: now,
        reviewStatus: DocumentReviewStatus.PENDING,
      },
    });

    await this.audit.record({
      actorUserId: userId,
      action: 'PARTNER_FINANCIALS_SUBMITTED',
      entity: 'partner_financial',
      entityId: record.id,
      after: { partnerId, bankName: record.bankName, bankAccountLast4: last4, turnoverBand: record.turnoverBand },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return this.toFinancialMaskedView(record, true);
  }

  async getFinancialsMasked(
    partnerId: string,
    actorUserId: string,
    meta: RequestMeta,
    includeDecryptedAmounts = false,
  ): Promise<PartnerFinancialMaskedView | null> {
    const record = await this.prisma.partnerFinancial.findUnique({ where: { partnerId } });
    if (!record) return null;

    await this.audit.record({
      actorUserId,
      action: 'PARTNER_FINANCIALS_VIEWED',
      entity: 'partner_financial',
      entityId: record.id,
      after: { partnerId, decryptedAmounts: includeDecryptedAmounts },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return this.toFinancialMaskedView(record, includeDecryptedAmounts);
  }

  private toFinancialMaskedView(
    record: {
      bankName: string;
      accountHolderName: string;
      bankAccountLast4: string;
      ifscPrefix: string;
      turnoverBand: string;
      financialYear: string;
      annualTurnoverPaiseEnc: string;
      netWorthPaiseEnc: string | null;
      extractedFiguresJson: Prisma.JsonValue | null;
      consentGivenAt: Date;
      reviewStatus: DocumentReviewStatus;
      reviewNotes: string | null;
      reviewedAt: Date | null;
    },
    includeAmounts: boolean,
  ): PartnerFinancialMaskedView {
    const env = loadEnv();
    let annualTurnoverPaise: number | null = null;
    let netWorthPaise: number | null = null;
    if (includeAmounts) {
      try {
        annualTurnoverPaise = Number(
          decryptSecret(record.annualTurnoverPaiseEnc, env.DATA_ENCRYPTION_KEY),
        );
        netWorthPaise = record.netWorthPaiseEnc
          ? Number(decryptSecret(record.netWorthPaiseEnc, env.DATA_ENCRYPTION_KEY))
          : null;
      } catch {
        annualTurnoverPaise = null;
      }
    }
    return {
      bankName: record.bankName,
      accountHolderName: record.accountHolderName,
      bankAccountLast4: record.bankAccountLast4,
      ifscPrefix: record.ifscPrefix,
      turnoverBand: record.turnoverBand,
      financialYear: record.financialYear,
      annualTurnoverPaise,
      netWorthPaise,
      extractedFiguresJson: (record.extractedFiguresJson as Record<string, unknown> | null) ?? null,
      consentGivenAt: record.consentGivenAt.toISOString(),
      reviewStatus: record.reviewStatus,
      reviewNotes: record.reviewNotes,
      reviewedAt: record.reviewedAt?.toISOString() ?? null,
    };
  }

  async updateServices(
    partnerId: string,
    input: z.infer<typeof partnerServicesUpdateSchema>,
  ) {
    const codes = input.services.map((s) => s.serviceCategoryCode);
    await this.prisma.$transaction(async (tx) => {
      await tx.partnerService.deleteMany({
        where: { partnerId, serviceCategoryCode: { notIn: codes } },
      });
      for (const s of input.services) {
        await tx.partnerService.upsert({
          where: {
            partnerId_serviceCategoryCode: {
              partnerId,
              serviceCategoryCode: s.serviceCategoryCode,
            },
          },
          create: {
            id: newId(),
            partnerId,
            serviceCategoryCode: s.serviceCategoryCode,
            experienceYears: s.experienceYears,
            notes: s.notes ?? null,
            isActive: true,
          },
          update: {
            experienceYears: s.experienceYears,
            notes: s.notes ?? null,
            isActive: true,
          },
        });
      }
      await tx.partner.update({
        where: { id: partnerId },
        data: { serviceCategories: codes },
      });
    });

    return this.prisma.partnerService.findMany({
      where: { partnerId },
      orderBy: { serviceCategoryCode: 'asc' },
    });
  }

  async addCoverage(partnerId: string, input: { pincode: string; radiusKm: number; label?: string }) {
    const pin = await this.geo.ensureGeocoded(input.pincode);
    const existing = await this.prisma.partnerCoverage.findUnique({
      where: { partnerId_pincode: { partnerId, pincode: input.pincode } },
    });
    const covId = existing?.id ?? newId();
    await this.prisma.partnerCoverage.upsert({
      where: { partnerId_pincode: { partnerId, pincode: input.pincode } },
      create: {
        id: covId,
        partnerId,
        pincode: input.pincode,
        label: input.label?.trim() || `${pin.officeName}, ${pin.district}`,
        radiusKm: input.radiusKm,
        latitude: pin.latitude!,
        longitude: pin.longitude!,
        isActive: true,
      },
      update: {
        label: input.label?.trim() || `${pin.officeName}, ${pin.district}`,
        radiusKm: input.radiusKm,
        latitude: pin.latitude!,
        longitude: pin.longitude!,
        isActive: true,
      },
    });

    // Return row including PostGIS-computed ST_Area polygon metric
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        pincode: string;
        label: string | null;
        radiusKm: number;
        latitude: number;
        longitude: number;
        isActive: boolean;
        areaSqKm: number | null;
      }>
    >`
      SELECT
        "id", "pincode", "label",
        "radius_km" AS "radiusKm",
        "latitude", "longitude",
        "is_active" AS "isActive",
        ROUND((ST_Area("coverage_area") / 1000000.0)::numeric, 2)::float8 AS "areaSqKm"
      FROM "partner_coverage"
      WHERE "id" = ${covId}::uuid
    `;
    return rows[0];
  }

  async removeCoverage(partnerId: string, coverageId: string) {
    const cov = await this.prisma.partnerCoverage.findFirst({
      where: { id: coverageId, partnerId },
    });
    if (!cov) {
      throw new AppException('NOT_FOUND', 'Coverage area not found', HttpStatus.NOT_FOUND);
    }
    await this.prisma.partnerCoverage.delete({ where: { id: coverageId } });
    return { deleted: true, id: coverageId };
  }

  async runKybChecks(partnerId: string, checkTypes?: KybCheckType[]) {
    const env = loadEnv();
    const partner = await this.prisma.partner.findUnique({
      where: { id: partnerId },
      include: { financials: true },
    });
    if (!partner) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }

    const targets: KybCheckType[] =
      checkTypes && checkTypes.length > 0
        ? checkTypes
        : [
            KybCheckType.GST,
            KybCheckType.PAN,
            KybCheckType.MCA,
            KybCheckType.UDYAM,
            KybCheckType.BANK,
          ];

    const results = [];
    for (const checkType of targets) {
      let checkResult;
      try {
        checkResult = await this.kybProvider.runCheck({
          partnerId,
          checkType,
          legalName: partner.legalName,
          gstin: partner.gstin,
          pan: partner.pan,
          bankAccountLast4: partner.financials?.bankAccountLast4 ?? null,
          ifscPrefix: partner.financials?.ifscPrefix ?? null,
        });
      } catch (err) {
        // Hard safety rule: ANY provider failure routes to MANUAL_REVIEW, never auto-reject
        checkResult = {
          status: 'MANUAL_REVIEW' as const,
          provider: 'sandbox-kyb',
          providerRef: `err-${crypto.randomBytes(4).toString('hex')}`,
          summary: {
            reason: `KYB provider error: ${(err as Error).message.slice(0, 120)}`,
            autoRejected: false,
          },
          rawResponse: { error: true },
        };
      }

      const saved = await this.prisma.verificationCheck.create({
        data: {
          id: newId(),
          partnerId,
          checkType,
          status: checkResult.status,
          provider: checkResult.provider,
          providerRef: checkResult.providerRef,
          summary: checkResult.summary as Prisma.InputJsonValue,
          rawResponseEnc: encryptSecret(
            JSON.stringify(checkResult.rawResponse),
            env.DATA_ENCRYPTION_KEY,
          ),
          checkedAt: new Date(),
        },
        select: {
          id: true,
          checkType: true,
          status: true,
          provider: true,
          providerRef: true,
          summary: true,
          checkedAt: true,
        },
      });
      results.push(saved);
    }

    return results;
  }

  async submitForReview(partnerId: string, userId: string, meta: RequestMeta) {
    const partner = await this.prisma.partner.findUnique({ where: { id: partnerId } });
    if (!partner) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }

    const fromStatus = partner.approvalStatus;
    if (fromStatus === PartnerApprovalStatus.APPROVED) {
      throw new AppException('ALREADY_APPROVED', 'Partner is already approved', HttpStatus.CONFLICT);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.partner.update({
        where: { id: partnerId },
        data: { approvalStatus: PartnerApprovalStatus.PENDING_REVIEW },
      });
      await tx.partnerStatusHistory.create({
        data: {
          id: newId(),
          partnerId,
          fromStatus,
          toStatus: PartnerApprovalStatus.PENDING_REVIEW,
          actorUserId: userId,
          note:
            fromStatus === PartnerApprovalStatus.INFO_REQUESTED
              ? 'Applicant responded to Admin questions and resubmitted for verification.'
              : 'Onboarding dossier submitted for verification.',
        },
      });
    });

    const kybChecks = await this.runKybChecks(partnerId);
    await this.audit.record({
      actorUserId: userId,
      action: 'PARTNER_ONBOARDING_SUBMITTED',
      entity: 'partner',
      entityId: partnerId,
      before: { approvalStatus: fromStatus },
      after: { approvalStatus: PartnerApprovalStatus.PENDING_REVIEW },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { status: PartnerApprovalStatus.PENDING_REVIEW, kybChecks };
  }

  async postMessage(
    partnerId: string,
    userId: string,
    senderSide: 'ADMIN' | 'PARTNER',
    message: string,
  ) {
    return this.prisma.partnerInfoMessage.create({
      data: {
        id: newId(),
        partnerId,
        senderUserId: userId,
        senderSide,
        message: message.trim(),
      },
      select: { id: true, senderSide: true, message: true, createdAt: true },
    });
  }
}
