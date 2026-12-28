import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import crypto from 'crypto';
import { hash, verify } from '@node-rs/argon2';
import {
  DocumentReviewStatus,
  DocumentScanStatus,
  KybCheckType,
  PartnerApprovalStatus,
  PartnerDocumentType,
  PartnerStatus,
  Prisma,
  UserStatus,
  UserType,
} from '@prisma/client';
import { z } from 'zod';
import {
  CompletePartnerRegistrationResponseData,
  completePartnerRegistrationSchema,
  getRequiredPartnerDocTypes,
  hasValidGstinChecksum,
  OnboardingSessionData,
  PartnerDossierData,
  PartnerFinancialMaskedView,
  partnerFinancialsSchema,
  PartnerOnboardingProgress,
  partnerOnboardingProfileSchema,
  PartnerRegistrationCheckResult,
  partnerRegistrationCheckSchema,
  partnerServicesUpdateSchema,
  PresignedPostPayload,
  presignPartnerDocumentSchema,
  SavePartnerDraftResponseData,
  savePartnerDraftSchema,
  StagingPresignedPostPayload,
  VerifiedStagedDocument,
} from '@anexticket/shared';
import { decryptSecret, encryptSecret, hmacSha256Hex, timingSafeEqualHex } from '../../common/crypto/crypto.util';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ProductLinesService } from '../catalog/product-lines.service';
import { DEFAULT_PARTNER_TIER, TiersService } from '../catalog/tiers.service';
import { GeoService } from '../geo/geo.service';
import { KYB_PROVIDER, KybProvider } from '../kyb/kyb-provider.interface';
import { BrevoEmailService } from '../notifications/brevo-email.service';
import { StorageService } from '../storage/storage.service';
import { OnboardingTokenService } from './onboarding-token.service';
import { isLocked, recordFailedPassword } from '../auth/password-lockout';

interface StagingDocClaims {
  purpose: 'doc_stage';
  stagingId: string;
  docId: string;
  docType: PartnerDocumentType;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  bucket: string;
  s3Key: string;
  docNumberMasked: string | null;
  expiresAt: string | null;
  exp: number;
}

interface VerifiedDocClaims {
  purpose: 'doc_verified';
  docType: PartnerDocumentType;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  bucket: string;
  s3Key: string;
  docNumberMasked: string | null;
  expiresAt: string | null;
  scanStatus: 'CLEAN';
  exp: number;
}

function isPastDateString(dateStr: string | null | undefined): boolean {
  if (!dateStr) return false;
  const parsed = Date.parse(`${dateStr}T23:59:59.999Z`);
  return Number.isFinite(parsed) && parsed < Date.now();
}

@Injectable()
export class PartnerOnboardingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly geo: GeoService,
    private readonly onboardingTokens: OnboardingTokenService,
    private readonly brevoEmail: BrevoEmailService,
    @Inject(KYB_PROVIDER) private readonly kybProvider: KybProvider,
    private readonly productLines: ProductLinesService,
    private readonly tiers: TiersService,
  ) {}

  private signDocToken<T extends { exp: number }>(claims: T): string {
    const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const sig = hmacSha256Hex(payload, loadEnv().INTERNAL_SERVICE_JWT_SECRET);
    return `${payload}.${sig}`;
  }

  private verifyDocToken<T extends { purpose: string; exp: number }>(
    token: string,
    expectedPurpose: T['purpose'],
  ): T {
    const parts = token.split('.');
    if (parts.length !== 2) {
      throw new AppException('INVALID_DOCUMENT_TOKEN', 'Document verification token is invalid.', HttpStatus.BAD_REQUEST);
    }
    const [payload, sig] = parts;
    const expectedSig = hmacSha256Hex(payload, loadEnv().INTERNAL_SERVICE_JWT_SECRET);
    if (!timingSafeEqualHex(sig, expectedSig)) {
      throw new AppException('INVALID_DOCUMENT_TOKEN', 'Document verification signature failed.', HttpStatus.BAD_REQUEST);
    }
    let decoded: T;
    try {
      decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as T;
    } catch {
      throw new AppException('INVALID_DOCUMENT_TOKEN', 'Document verification token is corrupted.', HttpStatus.BAD_REQUEST);
    }
    if (decoded.purpose !== expectedPurpose) {
      throw new AppException('INVALID_DOCUMENT_TOKEN', 'Document token purpose mismatch.', HttpStatus.BAD_REQUEST);
    }
    if (typeof decoded.exp !== 'number' || decoded.exp < Math.floor(Date.now() / 1000)) {
      throw new AppException('DOCUMENT_TOKEN_EXPIRED', 'Uploaded document verification expired. Please re-upload the file.', HttpStatus.BAD_REQUEST);
    }
    return decoded;
  }

  private computeOnboardingProgress(params: {
    legalName: string | null;
    entityType: string;
    gstin: string | null;
    addressLine: string | null;
    city: string | null;
    state: string | null;
    pincode: string | null;
    serviceCategories: string[];
    documents: Array<{ docType: PartnerDocumentType; scanStatus: DocumentScanStatus; reviewStatus: DocumentReviewStatus }>;
    hasFinancials: boolean;
    servicesCount: number;
    coveragesCount: number;
  }): PartnerOnboardingProgress {
    const companyComplete = Boolean(
      params.legalName?.trim() &&
        params.entityType?.trim() &&
        params.addressLine?.trim() &&
        params.city?.trim() &&
        params.state?.trim() &&
        params.pincode &&
        /^\d{6}$/.test(params.pincode),
    );
    const requiredDocs = getRequiredPartnerDocTypes(params.entityType, Boolean(params.gstin));
    const cleanTypes = new Set(
      params.documents
        .filter((d) => d.scanStatus === DocumentScanStatus.CLEAN && d.reviewStatus !== DocumentReviewStatus.REJECTED)
        .map((d) => d.docType),
    );
    const missingDocTypes = requiredDocs.filter((rt) => !cleanTypes.has(rt));
    const documentsComplete = missingDocTypes.length === 0;
    const financialsComplete = params.hasFinancials;
    const coverageComplete =
      (params.servicesCount > 0 || params.serviceCategories.length > 0) &&
      params.coveragesCount > 0;

    // Bank & Financials (Tab 3) is optional, so resumeStep tracks the next required incomplete tab.
    let resumeStep: 1 | 2 | 3 | 4 | 5 = 5;
    if (!companyComplete) resumeStep = 1;
    else if (!documentsComplete) resumeStep = 2;
    else if (!coverageComplete) resumeStep = 4;

    const completedSteps = [
      companyComplete,
      documentsComplete,
      coverageComplete,
    ].filter(Boolean).length;

    return {
      companyComplete,
      documentsComplete,
      financialsComplete,
      coverageComplete,
      missingDocTypes,
      resumeStep,
      completedSteps,
    };
  }

  /**
   * Read-only pre-flight check for Partner Registration Tab 1.
   * Performs ZERO database writes so users can fix GSTIN / email / phone safely without phantom duplicates.
   */
  async checkRegistrationAvailability(
    input: z.infer<typeof partnerRegistrationCheckSchema>,
  ): Promise<PartnerRegistrationCheckResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const [existingEmail, existingPhone, existingGstin] = await Promise.all([
      this.prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: {
          id: true,
          partnerLink: { select: { partner: { select: { approvalStatus: true } } } },
        },
      }),
      this.prisma.user.findUnique({
        where: { phone: input.phone },
        select: {
          id: true,
          partnerLink: { select: { partner: { select: { approvalStatus: true } } } },
        },
      }),
      input.gstin
        ? this.prisma.partner.findUnique({
            where: { gstin: input.gstin },
            select: { id: true, approvalStatus: true },
          })
        : null,
    ]);

    const emailIsDraft = existingEmail?.partnerLink?.partner?.approvalStatus === PartnerApprovalStatus.DRAFT;
    const phoneIsDraft = existingPhone?.partnerLink?.partner?.approvalStatus === PartnerApprovalStatus.DRAFT;
    const gstinIsDraft = existingGstin?.approvalStatus === PartnerApprovalStatus.DRAFT;
    const hasExistingDraft = Boolean(emailIsDraft || phoneIsDraft || gstinIsDraft);

    const conflicts: Array<{ field: string; message: string }> = [];
    if (existingEmail) {
      conflicts.push({
        field: 'email',
        message: emailIsDraft
          ? 'You already have a saved DRAFT application with this email. Sign in on Resume to continue where you left off.'
          : 'An account with this business email already exists. Please sign in or resume your application.',
      });
    }
    if (existingPhone) {
      conflicts.push({
        field: 'phone',
        message: phoneIsDraft
          ? 'A saved DRAFT application already uses this mobile number. Sign in on Resume to continue where you left off.'
          : 'An account with this mobile number already exists. Please use a different number or sign in.',
      });
    }
    if (existingGstin) {
      conflicts.push({
        field: 'gstin',
        message: gstinIsDraft
          ? 'A saved DRAFT application already uses this GSTIN. Sign in on Resume to continue where you left off.'
          : 'A partner organization with this GSTIN is already registered.',
      });
    }

    const warnings: Array<{ field: string; message: string }> = [];
    if (input.gstin && !hasValidGstinChecksum(input.gstin)) {
      warnings.push({
        field: 'gstin',
        message: 'GSTIN checksum digit does not match standard GST formula. Please double-check your GST certificate before submitting.',
      });
    }

    return {
      valid: conflicts.length === 0,
      hasExistingDraft,
      conflicts,
      warnings,
    };
  }

  /**
   * Step 1 save: creates a real server-side DRAFT partner ONLY after all Tab 1 fields
   * and uniqueness checks pass. Hidden from Admin review queue and sends NO Brevo email
   * until Tab 5 strictly validates and submits DRAFT -> PENDING_REVIEW.
   */
  async createDraft(
    input: z.infer<typeof savePartnerDraftSchema>,
    meta: RequestMeta,
  ): Promise<SavePartnerDraftResponseData> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const check = await this.checkRegistrationAvailability({
      email: normalizedEmail,
      phone: input.phone,
      gstin: input.gstin,
      pan: input.pan,
      companyName: input.companyName,
    });
    if (!check.valid) {
      throw new AppException(
        check.hasExistingDraft ? 'DRAFT_ALREADY_EXISTS' : 'REGISTRATION_CONFLICT',
        check.conflicts.map((c) => c.message).join(' '),
        HttpStatus.CONFLICT,
        check.conflicts,
      );
    }

    const ownerRole = await this.prisma.role.findUnique({ where: { code: 'PARTNER_OWNER' } });
    if (!ownerRole) {
      throw new AppException('ROLE_NOT_FOUND', 'Partner owner role is not seeded', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    const passwordHash = await hash(input.password);
    const partnerId = newId();
    const userId = newId();

    const partner = await this.prisma.$transaction(async (tx) => {
      const created = await tx.partner.create({
        data: {
          id: partnerId,
          legalName: input.companyName.trim(),
          tradeName: input.tradeName?.trim() || input.companyName.trim(),
          entityType: input.entityType,
          gstin: input.gstin ?? null,
          pan: input.pan ?? null,
          contactEmail: normalizedEmail,
          contactPhone: input.phone,
          addressLine: input.addressLine.trim(),
          city: input.city.trim(),
          state: input.state.trim(),
          pincode: input.pincode,
          serviceCategories: [],
          teamSize: input.teamSize,
          approvalStatus: PartnerApprovalStatus.DRAFT,
          status: PartnerStatus.ACTIVE,
          tier: DEFAULT_PARTNER_TIER,
          maxOpenTickets: 0,
          maxRadiusKm: input.maxRadiusKm,
          documentsValid: false,
        },
      });
      await tx.user.create({
        data: {
          id: userId,
          userType: UserType.PARTNER_USER,
          fullName: input.contactName.trim(),
          email: normalizedEmail,
          phone: input.phone,
          passwordHash,
          status: UserStatus.ACTIVE,
          userRoles: { create: { roleId: ownerRole.id } },
          partnerLink: {
            create: {
              id: newId(),
              partnerId,
              title: 'Primary Owner',
              isOwner: true,
            },
          },
        },
      });
      await tx.partnerStatusHistory.create({
        data: {
          id: newId(),
          partnerId,
          fromStatus: null,
          toStatus: PartnerApprovalStatus.DRAFT,
          actorUserId: userId,
          note: 'Application draft saved after Tab 1 (Company & Account) validation.',
        },
      });
      return created;
    });

    await this.audit.record({
      actorUserId: userId,
      action: 'PARTNER_DRAFT_CREATED',
      entity: 'partner',
      entityId: partnerId,
      after: { legalName: partner.legalName, city: partner.city, pincode: partner.pincode, approvalStatus: 'DRAFT' },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    const { token, expiresInSeconds } = this.onboardingTokens.signToken({
      sub: userId,
      partnerId,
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
        approvedAt: null,
        createdAt: partner.createdAt.toISOString(),
        owner: {
          id: userId,
          fullName: input.contactName.trim(),
          email: normalizedEmail,
          phone: input.phone,
          status: UserStatus.ACTIVE,
        },
      },
      onboardingProgress: this.computeOnboardingProgress({
        legalName: partner.legalName,
        entityType: partner.entityType,
        gstin: partner.gstin,
        addressLine: partner.addressLine,
        city: partner.city,
        state: partner.state,
        pincode: partner.pincode,
        serviceCategories: [],
        documents: [],
        hasFinancials: false,
        servicesCount: 0,
        coveragesCount: 0,
      }),
    };
  }

  /**
   * Stages a partner KYB document in S3 BEFORE any Partner/User row exists in PostgreSQL.
   */
  async presignStagingDocument(
    input: z.infer<typeof presignPartnerDocumentSchema>,
  ): Promise<StagingPresignedPostPayload> {
    if (isPastDateString(input.expiresAt)) {
      throw new AppException(
        'DOCUMENT_EXPIRED',
        'Document expiry date cannot be in the past.',
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ field: 'expiresAt', message: 'Document expiry date must be today or a future date.' }],
      );
    }

    const env = loadEnv();
    const stagingId = newId();
    const docId = newId();
    const bucket = env.S3_BUCKET_PARTNER_DOCS;
    const s3Key = this.storage.buildStagingDocKey(stagingId, docId, input.fileName);

    const presigned = await this.storage.createPresignedUploadPost({
      bucket,
      s3Key,
      mimeType: input.mimeType,
      maxBytes: Math.max(input.sizeBytes, 10 * 1024 * 1024),
    });

    const claims: StagingDocClaims = {
      purpose: 'doc_stage',
      stagingId,
      docId,
      docType: input.docType as PartnerDocumentType,
      originalName: input.fileName.slice(0, 255),
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      bucket,
      s3Key,
      docNumberMasked: input.docNumberMasked?.trim() || null,
      expiresAt: input.expiresAt || null,
      exp: Math.floor(Date.now() / 1000) + 1800, // 30 minutes to complete upload + submit
    };

    return {
      stagingToken: this.signDocToken(claims),
      uploadUrl: presigned.uploadUrl,
      fields: presigned.fields,
      bucket,
      s3Key,
      expiresInSeconds: presigned.expiresInSeconds,
    };
  }

  /**
   * Verifies a staged S3 document (magic bytes + SHA-256 + malware scan) and returns
   * an HMAC-signed verification token used on final atomic submit.
   */
  async verifyStagingDocument(stagingToken: string): Promise<VerifiedStagedDocument> {
    const staged = this.verifyDocToken<StagingDocClaims>(stagingToken, 'doc_stage');
    if (!staged.s3Key.startsWith('staging/')) {
      throw new AppException('INVALID_DOCUMENT_TOKEN', 'Invalid staging object key.', HttpStatus.BAD_REQUEST);
    }

    const result = await this.storage.verifyUploadedObject({
      bucket: staged.bucket,
      s3Key: staged.s3Key,
      declaredMime: staged.mimeType,
    });

    if (result.scanStatus !== 'CLEAN') {
      throw new AppException(
        'FILE_QUARANTINED',
        'Document failed security/malware screening and was rejected. Please upload a clean file.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const verifiedClaims: VerifiedDocClaims = {
      purpose: 'doc_verified',
      docType: staged.docType,
      originalName: staged.originalName,
      mimeType: staged.mimeType,
      sizeBytes: result.sizeBytes,
      sha256: result.sha256,
      bucket: staged.bucket,
      s3Key: staged.s3Key,
      docNumberMasked: staged.docNumberMasked,
      expiresAt: staged.expiresAt,
      scanStatus: 'CLEAN',
      exp: Math.floor(Date.now() / 1000) + 3600, // 1 hour to finish multi-tab form & submit
    };

    return {
      verificationToken: this.signDocToken(verifiedClaims),
      docType: staged.docType,
      originalName: staged.originalName,
      mimeType: staged.mimeType,
      sizeBytes: result.sizeBytes,
      sha256: result.sha256,
      scanStatus: 'CLEAN',
      docNumberMasked: staged.docNumberMasked,
      expiresAt: staged.expiresAt,
    };
  }

  /**
   * Atomic full partner onboarding submission:
   * validates ALL tabs, uniqueness, verified clean documents, financials & geocoded coverage
   * BEFORE writing a single database row. Commits everything inside one transaction,
   * rolls back copied S3 files on error, runs KYB checks, and notifies Admin via Brevo.
   */
  async registerComplete(
    input: z.infer<typeof completePartnerRegistrationSchema>,
    meta: RequestMeta,
  ): Promise<CompletePartnerRegistrationResponseData> {
    await this.productLines.assertActive(input.services.map((s) => s.serviceCategoryCode), 'services');
    await this.tiers.assertRange(input.maxRadiusKm);
    const normalizedEmail = input.email.trim().toLowerCase();

    // 1. Validate uniqueness of email, phone, and GSTIN together + role lookup
    const [existingEmail, existingPhone, existingGstin, ownerRole] = await Promise.all([
      this.prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } }),
      this.prisma.user.findUnique({ where: { phone: input.phone }, select: { id: true } }),
      input.gstin
        ? this.prisma.partner.findUnique({ where: { gstin: input.gstin }, select: { id: true } })
        : null,
      this.prisma.role.findUnique({ where: { code: 'PARTNER_OWNER' } }),
    ]);

    const conflicts: Array<{ field: string; message: string }> = [];
    if (existingEmail) {
      conflicts.push({
        field: 'email',
        message: 'An account with this business email already exists. Please sign in instead.',
      });
    }
    if (existingPhone) {
      conflicts.push({
        field: 'phone',
        message: 'An account with this mobile number already exists.',
      });
    }
    if (existingGstin) {
      conflicts.push({
        field: 'gstin',
        message: 'A partner organization with this GSTIN is already registered.',
      });
    }
    if (conflicts.length > 0) {
      throw new AppException(
        'REGISTRATION_CONFLICT',
        conflicts.map((c) => c.message).join(' '),
        HttpStatus.CONFLICT,
        conflicts,
      );
    }
    if (!ownerRole) {
      throw new AppException(
        'ROLE_NOT_FOUND',
        'Partner owner role is not seeded',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    // 2. Verify EVERY document verification token (tamper-proof & mandatory set)
    const verifiedDocs: VerifiedDocClaims[] = [];
    const seenStagingKeys = new Set<string>();
    for (const ref of input.documents) {
      const claims = this.verifyDocToken<VerifiedDocClaims>(ref.verificationToken, 'doc_verified');
      if (claims.docType !== ref.docType || claims.scanStatus !== 'CLEAN') {
        throw new AppException(
          'INVALID_DOCUMENT_TOKEN',
          `Document verification mismatch for ${ref.docType.replace(/_/g, ' ')}.`,
          HttpStatus.UNPROCESSABLE_ENTITY,
          [{ field: 'documents', message: `Please re-upload and verify ${ref.docType.replace(/_/g, ' ')}.` }],
        );
      }
      if (!claims.s3Key.startsWith('staging/') || seenStagingKeys.has(claims.s3Key)) {
        throw new AppException(
          'INVALID_DOCUMENT_TOKEN',
          'Duplicate or invalid staged document reference.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      if (isPastDateString(claims.expiresAt)) {
        throw new AppException(
          'DOCUMENT_EXPIRED',
          `Document ${claims.docType.replace(/_/g, ' ')} is expired. Please upload a valid unexpired copy.`,
          HttpStatus.UNPROCESSABLE_ENTITY,
          [{ field: 'documents', message: `${claims.docType.replace(/_/g, ' ')} has expired.` }],
        );
      }
      seenStagingKeys.add(claims.s3Key);
      verifiedDocs.push(claims);
    }

    const requiredDocs = getRequiredPartnerDocTypes(input.entityType, Boolean(input.gstin));
    const verifiedTypes = new Set(verifiedDocs.map((d) => d.docType));
    const missingDocs = requiredDocs.filter((rt) => !verifiedTypes.has(rt));
    if (missingDocs.length > 0) {
      throw new AppException(
        'MISSING_REQUIRED_DOCUMENTS',
        `Upload and verify all required documents: ${missingDocs.map((d) => d.replace(/_/g, ' ')).join(', ')}`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        missingDocs.map((d) => ({
          field: 'documents',
          message: `Missing required document: ${d.replace(/_/g, ' ')}`,
        })),
      );
    }

    // 3. Deduplicate & geocode coverage pincodes BEFORE any DB write
    const uniqueCoverages = new Map<string, { pincode: string; radiusKm: number; label?: string }>();
    for (const c of input.coverages) {
      uniqueCoverages.set(c.pincode, c);
    }
    const geocodedCoverages: Array<{
      pincode: string;
      radiusKm: number;
      label: string;
      latitude: number;
      longitude: number;
    }> = [];
    for (const cov of uniqueCoverages.values()) {
      const pin = await this.geo.ensureGeocoded(cov.pincode);
      if (pin.latitude == null || pin.longitude == null) {
        throw new AppException(
          'INVALID_PINCODE',
          `Could not verify coordinates for coverage pincode ${cov.pincode}.`,
          HttpStatus.UNPROCESSABLE_ENTITY,
          [{ field: 'coverages', message: `Pincode ${cov.pincode} could not be geocoded.` }],
        );
      }
      geocodedCoverages.push({
        pincode: cov.pincode,
        radiusKm: cov.radiusKm,
        label: cov.label?.trim() || `${pin.officeName}, ${pin.district}`,
        latitude: pin.latitude,
        longitude: pin.longitude,
      });
    }

    // 4. Promote verified staged S3 objects to permanent partner paths (with rollback list)
    const env = loadEnv();
    const partnerId = newId();
    const userId = newId();
    const now = new Date();
    const promotedDocs: Array<{ id: string; destKey: string; claims: VerifiedDocClaims }> = [];

    try {
      for (const claims of verifiedDocs) {
        const docId = newId();
        const destKey = this.storage.buildPartnerDocKey(partnerId, docId, claims.originalName);
        await this.storage.copyObject({
          bucket: claims.bucket,
          sourceKey: claims.s3Key,
          destinationKey: destKey,
        });
        promotedDocs.push({ id: docId, destKey, claims });
      }
    } catch (err) {
      await Promise.all(
        promotedDocs.map((p) => this.storage.deleteObjectQuietly(p.claims.bucket, p.destKey)),
      );
      throw new AppException(
        'STORAGE_COMMIT_FAILED',
        `Failed to finalize uploaded documents: ${(err as Error).message.slice(0, 120)}`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    // 5. Single atomic database transaction (all-or-nothing!)
    const passwordHash = await hash(input.password);
    const serviceCodes = [...new Set(input.services.map((s) => s.serviceCategoryCode))];
    const fin = input.financials;
    const last4 = fin ? fin.bankAccountNumber.slice(-4) : null;
    const ifscPrefix = fin ? fin.ifscCode.slice(0, 4) : null;

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.partner.create({
          data: {
            id: partnerId,
            legalName: input.companyName.trim(),
            tradeName: input.tradeName?.trim() || input.companyName.trim(),
            entityType: input.entityType,
            gstin: input.gstin ?? null,
            pan: input.pan ?? null,
            contactEmail: normalizedEmail,
            contactPhone: input.phone,
            addressLine: input.addressLine.trim(),
            city: input.city.trim(),
            state: input.state.trim(),
            pincode: input.pincode,
            serviceCategories: serviceCodes,
            teamSize: input.teamSize,
            approvalStatus: PartnerApprovalStatus.PENDING_REVIEW,
            status: PartnerStatus.ACTIVE,
            tier: DEFAULT_PARTNER_TIER,
            maxOpenTickets: 0,
            maxRadiusKm: input.maxRadiusKm,
            documentsValid: false,
            acceptedTermsAt: now,
          },
        });

        await tx.user.create({
          data: {
            id: userId,
            userType: UserType.PARTNER_USER,
            fullName: input.contactName.trim(),
            email: normalizedEmail,
            phone: input.phone,
            passwordHash,
            status: UserStatus.ACTIVE,
            userRoles: { create: { roleId: ownerRole.id } },
            partnerLink: {
              create: {
                id: newId(),
                partnerId,
                title: 'Primary Owner',
                isOwner: true,
              },
            },
          },
        });

        await tx.partnerService.createMany({
          data: input.services.map((s) => ({
            id: newId(),
            partnerId,
            serviceCategoryCode: s.serviceCategoryCode,
            experienceYears: s.experienceYears,
            notes: s.notes?.trim() || null,
            isActive: true,
          })),
        });

        await tx.partnerDocument.createMany({
          data: promotedDocs.map((p) => ({
            id: p.id,
            partnerId,
            docType: p.claims.docType,
            bucket: p.claims.bucket,
            s3Key: p.destKey,
            originalName: p.claims.originalName,
            mimeType: p.claims.mimeType,
            sizeBytes: p.claims.sizeBytes,
            sha256: p.claims.sha256,
            docNumberMasked: p.claims.docNumberMasked,
            scanStatus: DocumentScanStatus.CLEAN,
            reviewStatus: DocumentReviewStatus.PENDING,
            expiresAt: p.claims.expiresAt ? new Date(`${p.claims.expiresAt}T00:00:00.000Z`) : null,
            uploadedById: userId,
          })),
        });

        if (fin && last4 && ifscPrefix) {
          await tx.partnerFinancial.create({
            data: {
              id: newId(),
              partnerId,
              bankName: fin.bankName.trim(),
              accountHolderName: fin.accountHolderName.trim(),
              bankAccountEnc: encryptSecret(fin.bankAccountNumber, env.DATA_ENCRYPTION_KEY),
              bankAccountLast4: last4,
              ifscEnc: encryptSecret(fin.ifscCode, env.DATA_ENCRYPTION_KEY),
              ifscPrefix,
              annualTurnoverPaiseEnc: encryptSecret(
                String(fin.annualTurnoverPaise),
                env.DATA_ENCRYPTION_KEY,
              ),
              netWorthPaiseEnc:
                fin.netWorthPaise !== undefined
                  ? encryptSecret(String(fin.netWorthPaise), env.DATA_ENCRYPTION_KEY)
                  : null,
              turnoverBand: fin.turnoverBand,
              financialYear: fin.financialYear,
              consentGivenAt: now,
              reviewStatus: DocumentReviewStatus.PENDING,
            },
          });
        }

        await tx.partnerCoverage.createMany({
          data: geocodedCoverages.map((cov) => ({
            id: newId(),
            partnerId,
            pincode: cov.pincode,
            label: cov.label,
            radiusKm: cov.radiusKm,
            latitude: cov.latitude,
            longitude: cov.longitude,
            isActive: true,
          })),
        });

        await tx.partnerStatusHistory.create({
          data: {
            id: newId(),
            partnerId,
            fromStatus: null,
            toStatus: PartnerApprovalStatus.PENDING_REVIEW,
            actorUserId: userId,
            note: `Complete onboarding application submitted (${promotedDocs.length} verified documents, ${geocodedCoverages.length} coverage zone(s)).`,
          },
        });
      });
    } catch (err) {
      await Promise.all(
        promotedDocs.map((p) => this.storage.deleteObjectQuietly(p.claims.bucket, p.destKey)),
      );
      throw err;
    }

    // Best-effort cleanup of staging copies after DB commit
    await Promise.all(
      verifiedDocs.map((d) => this.storage.deleteObjectQuietly(d.bucket, d.s3Key)),
    );

    // 6. Run automated KYB checks (failures route safely to MANUAL_REVIEW)
    const kybChecks = await this.runKybChecks(partnerId);

    // 7. Immutable audit log
    await this.audit.record({
      actorUserId: userId,
      action: 'PARTNER_COMPLETE_APPLICATION_SUBMITTED',
      entity: 'partner',
      entityId: partnerId,
      after: {
        companyName: input.companyName.trim(),
        city: input.city.trim(),
        pincode: input.pincode,
        serviceCategories: serviceCodes,
        documentsCount: promotedDocs.length,
        coverageCount: geocodedCoverages.length,
        approvalStatus: PartnerApprovalStatus.PENDING_REVIEW,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    // 8. Notify Admin via Brevo (never rolls back a valid committed submission)
    const emailResult = await this.brevoEmail.sendPartnerSignupAdminNotification({
      partnerId,
      companyName: input.companyName.trim(),
      tradeName: input.tradeName?.trim() || null,
      entityType: input.entityType,
      contactName: input.contactName.trim(),
      contactEmail: normalizedEmail,
      contactPhone: input.phone,
      gstin: input.gstin ?? null,
      pan: input.pan ?? null,
      addressLine: input.addressLine.trim(),
      city: input.city.trim(),
      state: input.state.trim(),
      pincode: input.pincode,
      teamSize: input.teamSize,
      serviceCategories: serviceCodes,
      coverages: geocodedCoverages.map((c) => ({
        pincode: c.pincode,
        radiusKm: c.radiusKm,
        label: c.label,
      })),
      documents: promotedDocs.map((p) => ({
        docType: p.claims.docType,
        originalName: p.claims.originalName,
        scanStatus: 'CLEAN',
      })),
      financialSummary:
        fin && last4 && ifscPrefix
          ? {
              bankName: fin.bankName.trim(),
              accountLast4: last4,
              ifscPrefix,
              turnoverBand: fin.turnoverBand,
              financialYear: fin.financialYear,
            }
          : null,
      kybChecks: kybChecks.map((k) => ({ checkType: k.checkType, status: k.status })),
    });

    const { token: onboardingToken, expiresInSeconds } = this.onboardingTokens.signToken({
      sub: userId,
      partnerId,
    });

    return {
      submitted: true,
      status: 'PENDING_REVIEW',
      partnerId,
      onboardingToken,
      expiresInSeconds,
      documentsCount: promotedDocs.length,
      coverageCount: geocodedCoverages.length,
      adminNotified: emailResult.sent,
      kybChecks: kybChecks.map((k) => ({
        id: k.id,
        checkType: k.checkType,
        status: k.status,
        provider: k.provider,
        providerRef: k.providerRef,
        summary: (k.summary as Record<string, unknown> | null) ?? null,
        checkedAt: k.checkedAt?.toISOString() ?? null,
      })),
      message:
        'Application verified and submitted! AnexSECURE Operations has been notified and your KYB checks are complete.',
    };
  }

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
      onboardingProgress: this.computeOnboardingProgress({
        legalName: partner.legalName,
        entityType: partner.entityType,
        gstin: partner.gstin,
        addressLine: partner.addressLine,
        city: partner.city,
        state: partner.state,
        pincode: partner.pincode,
        serviceCategories: partner.serviceCategories,
        documents: partner.documents,
        hasFinancials: Boolean(partner.financials),
        servicesCount: partner.services.length,
        coveragesCount: coverages.length,
      }),
    };
  }

  async updateProfile(
    partnerId: string,
    userId: string,
    input: z.infer<typeof partnerOnboardingProfileSchema>,
    meta: RequestMeta,
  ) {
    await this.tiers.assertRange(input.maxRadiusKm);
    if (input.gstin) {
      const existingGstin = await this.prisma.partner.findFirst({
        where: { gstin: input.gstin, id: { not: partnerId } },
        select: { id: true },
      });
      if (existingGstin) {
        throw new AppException(
          'GSTIN_ALREADY_REGISTERED',
          'A partner organization with this GSTIN is already registered.',
          HttpStatus.CONFLICT,
          [{ field: 'gstin', message: 'A partner organization with this GSTIN is already registered.' }],
        );
      }
    }

    const current = await this.prisma.partner.findUnique({
      where: { id: partnerId },
      select: { gstin: true, pan: true },
    });
    const nextGstin = input.gstin !== undefined ? (input.gstin ?? null) : current?.gstin ?? null;
    const nextPan = input.pan !== undefined ? (input.pan ?? null) : current?.pan ?? null;
    if (nextGstin && nextPan && nextGstin.slice(2, 12) !== nextPan) {
      throw new AppException(
        'VALIDATION_ERROR',
        `GSTIN characters 3–12 (${nextGstin.slice(2, 12)}) must match PAN (${nextPan}).`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ field: 'gstin', message: `GSTIN characters 3–12 (${nextGstin.slice(2, 12)}) must match PAN (${nextPan}).` }],
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const partner = await tx.partner.update({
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
          ...(input.maxRadiusKm ? { maxRadiusKm: input.maxRadiusKm } : {}),
        },
        select: { id: true, legalName: true, gstin: true, pan: true, city: true, pincode: true },
      });
      if (input.contactName) {
        await tx.user.update({
          where: { id: userId },
          data: { fullName: input.contactName.trim() },
        });
      }
      return partner;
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
    await this.productLines.assertActive(codes, 'services');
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
    await this.tiers.assertRange(input.radiusKm, 'radiusKm');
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

  async submitForReview(
    partnerId: string,
    userId: string,
    meta: RequestMeta,
    options: { strict?: boolean; acceptTerms?: boolean } = {},
  ) {
    const partner = await this.prisma.partner.findUnique({
      where: { id: partnerId },
      include: {
        documents: true,
        financials: true,
        services: true,
        coverages: true,
        partnerUsers: {
          orderBy: [{ isOwner: 'desc' }, { createdAt: 'asc' }],
          take: 1,
          include: { user: { select: { fullName: true, email: true, phone: true } } },
        },
      },
    });
    if (!partner) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }

    const fromStatus = partner.approvalStatus;
    if (fromStatus === PartnerApprovalStatus.APPROVED) {
      throw new AppException('ALREADY_APPROVED', 'Partner is already approved', HttpStatus.CONFLICT);
    }

    if (options.strict) {
      const missing: Array<{ field: string; message: string }> = [];
      const requiredDocs = getRequiredPartnerDocTypes(partner.entityType, Boolean(partner.gstin));
      const cleanTypes = new Set(
        partner.documents
          .filter((d) => d.scanStatus === DocumentScanStatus.CLEAN && d.reviewStatus !== DocumentReviewStatus.REJECTED)
          .map((d) => d.docType),
      );
      for (const rt of requiredDocs) {
        if (!cleanTypes.has(rt)) {
          missing.push({
            field: 'documents',
            message: `Upload a valid ${rt.replace(/_/g, ' ')} before submitting.`,
          });
        }
      }
      if (partner.services.length === 0 && partner.serviceCategories.length === 0) {
        missing.push({ field: 'services', message: 'Select at least one supported product line.' });
      }
      if (partner.coverages.length === 0) {
        missing.push({ field: 'coverages', message: 'Add at least one PostGIS service coverage zone.' });
      }
      if (missing.length > 0) {
        throw new AppException(
          'INCOMPLETE_DOSSIER',
          'Please complete all required sections and documents before submitting.',
          HttpStatus.UNPROCESSABLE_ENTITY,
          missing,
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.partner.update({
        where: { id: partnerId },
        data: {
          approvalStatus: PartnerApprovalStatus.PENDING_REVIEW,
          ...(options.acceptTerms ? { acceptedTermsAt: new Date() } : {}),
        },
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
              : 'Onboarding application submitted for verification.',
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

    const owner = partner.partnerUsers[0]?.user;
    const emailResult = await this.brevoEmail.sendPartnerSignupAdminNotification({
      partnerId,
      companyName: partner.legalName,
      tradeName: partner.tradeName,
      entityType: partner.entityType,
      contactName: owner?.fullName || partner.legalName,
      contactEmail: partner.contactEmail || owner?.email || '',
      contactPhone: partner.contactPhone || owner?.phone || '',
      gstin: partner.gstin,
      pan: partner.pan,
      addressLine: partner.addressLine || '',
      city: partner.city || '',
      state: partner.state || '',
      pincode: partner.pincode || '',
      teamSize: partner.teamSize,
      serviceCategories:
        partner.services.length > 0
          ? partner.services.map((s) => s.serviceCategoryCode)
          : partner.serviceCategories,
      coverages: partner.coverages.map((c) => ({
        pincode: c.pincode,
        radiusKm: c.radiusKm,
        label: c.label,
      })),
      documents: partner.documents.map((d) => ({
        docType: d.docType,
        originalName: d.originalName,
        scanStatus: d.scanStatus,
      })),
      financialSummary: partner.financials
        ? {
            bankName: partner.financials.bankName,
            accountLast4: partner.financials.bankAccountLast4,
            ifscPrefix: partner.financials.ifscPrefix,
            turnoverBand: partner.financials.turnoverBand,
            financialYear: partner.financials.financialYear,
          }
        : null,
      kybChecks: kybChecks.map((k) => ({ checkType: k.checkType, status: k.status })),
      isResubmission: fromStatus === PartnerApprovalStatus.INFO_REQUESTED,
    });

    return {
      status: PartnerApprovalStatus.PENDING_REVIEW,
      kybChecks,
      adminNotified: emailResult.sent,
    };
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
