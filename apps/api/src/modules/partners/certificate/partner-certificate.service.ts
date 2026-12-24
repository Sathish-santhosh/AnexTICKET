import { randomBytes } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { PartnerApprovalStatus, PartnerCertificate, PartnerStatus } from '@prisma/client';
import {
  isProductLine,
  PartnerCertificateDto,
  PartnerCertificateStatus,
  productLineLabel,
  PublicPartnerCertificateView,
} from '@anexticket/shared';
import { AppException } from '../../../common/exceptions/app-exception';
import { RequestMeta } from '../../../common/types/auth-principal';
import { newId } from '../../../common/utils/uuid';
import { loadEnv } from '../../../config/env.config';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { StorageService } from '../../storage/storage.service';
import { buildPartnerCertificatePdf } from './partner-certificate.pdf';
import { resolveSigningIdentity, sha256Hex, signPdf } from './pdf-signing';

const CERT_VALID_YEARS = 1;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface IssuedCertificate {
  certificate: PartnerCertificateDto;
  pdf: Buffer;
  fileName: string;
}

function randomCode(length: number): string {
  const bytes = randomBytes(length);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export function verifyUrlFor(token: string): string {
  return `${loadEnv().NEXT_PUBLIC_PORTAL_URL.replace(/\/+$/, '')}/verify/partner/${token}`;
}

export function certificateStatus(
  c: Pick<PartnerCertificate, 'validUntil' | 'supersededAt' | 'revokedAt'>,
  partner: { approvalStatus: PartnerApprovalStatus; status: PartnerStatus },
  now = new Date(),
): PartnerCertificateStatus {
  if (c.revokedAt) return 'REVOKED';
  if (c.supersededAt) return 'SUPERSEDED';
  if (partner.approvalStatus !== PartnerApprovalStatus.APPROVED || partner.status !== PartnerStatus.ACTIVE) return 'PARTNER_INACTIVE';
  if (c.validUntil.getTime() < now.getTime()) return 'EXPIRED';
  return 'VALID';
}

type CertWithPartner = PartnerCertificate & { partner: { approvalStatus: PartnerApprovalStatus; status: PartnerStatus } };

function toDto(c: CertWithPartner): PartnerCertificateDto {
  return {
    id: c.id,
    certificateNo: c.certificateNo,
    status: certificateStatus(c, c.partner),
    issuedAt: c.issuedAt.toISOString(),
    validUntil: c.validUntil.toISOString(),
    productLines: c.serviceCategories,
    tier: c.tier,
    signed: c.signed,
    signerName: c.signerName,
    sha256: c.sha256,
    sizeBytes: c.sizeBytes,
    verifyUrl: verifyUrlFor(c.verifyToken),
  };
}

const partnerStatusSelect = { partner: { select: { approvalStatus: true, status: true } } } as const;

/**
 * Issues, stores and verifies "Authorized Service Partner" certificates. A new certificate
 * replaces (supersedes) the partner's previous one; old rows and PDFs are kept for history.
 */
@Injectable()
export class PartnerCertificateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  async issue(partnerId: string, actorUserId: string | null, meta?: RequestMeta): Promise<IssuedCertificate> {
    const env = loadEnv();
    const partner = await this.prisma.partner.findUnique({
      where: { id: partnerId },
      select: {
        id: true,
        legalName: true,
        tradeName: true,
        gstin: true,
        city: true,
        state: true,
        tier: true,
        approvalStatus: true,
        status: true,
        serviceCategories: true,
        services: { where: { isActive: true }, select: { serviceCategoryCode: true } },
      },
    });
    if (!partner) throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    if (partner.approvalStatus !== PartnerApprovalStatus.APPROVED) {
      throw new AppException('PARTNER_NOT_APPROVED', 'A certificate is issued only to an approved partner.', HttpStatus.CONFLICT);
    }

    // Product lines from active services, else the registration list; retired lines never appear
    const fromServices = partner.services.map((s) => s.serviceCategoryCode).filter(isProductLine);
    const productLines = [...new Set(fromServices.length > 0 ? fromServices : partner.serviceCategories.filter(isProductLine))];

    const issuedAt = new Date();
    const validUntil = new Date(issuedAt);
    validUntil.setUTCFullYear(validUntil.getUTCFullYear() + CERT_VALID_YEARS);
    const year = issuedAt.getUTCFullYear();
    const certificateNo = `AXS-AP-${year}-${randomCode(8)}`;
    const verifyToken = randomBytes(24).toString('base64url');
    const verifyUrl = verifyUrlFor(verifyToken);

    const identity = resolveSigningIdentity(env);
    const unsignedOrPlaceholder = await buildPartnerCertificatePdf(
      {
        certificateNo,
        legalName: partner.legalName,
        tradeName: partner.tradeName,
        gstin: partner.gstin,
        city: partner.city,
        state: partner.state,
        productLines,
        tier: partner.tier,
        issuedAt,
        validUntil,
        verifyUrl,
        supportEmail: env.NEXT_PUBLIC_SUPPORT_EMAIL,
      },
      identity,
    );
    const pdf = identity ? await signPdf(unsignedOrPlaceholder, identity) : Buffer.from(unsignedOrPlaceholder);
    const sha256 = sha256Hex(pdf);
    const bucket = env.S3_BUCKET_PARTNER_DOCS;
    const s3Key = `partners/${partnerId}/certificates/${certificateNo}.pdf`;
    await this.storage.putObject({ bucket, s3Key, body: pdf, contentType: 'application/pdf' });

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.partnerCertificate.updateMany({
        where: { partnerId, supersededAt: null, revokedAt: null },
        data: { supersededAt: issuedAt },
      });
      return tx.partnerCertificate.create({
        data: {
          id: newId(),
          partnerId,
          certificateNo,
          verifyToken,
          legalName: partner.legalName,
          tradeName: partner.tradeName,
          gstin: partner.gstin,
          city: partner.city,
          state: partner.state,
          serviceCategories: productLines,
          tier: partner.tier,
          issuedAt,
          validUntil,
          bucket,
          s3Key,
          sha256,
          sizeBytes: pdf.length,
          signed: Boolean(identity),
          signerName: identity?.signerName ?? null,
          issuedByUserId: actorUserId,
        },
        include: partnerStatusSelect,
      });
    });

    await this.audit.record({
      actorUserId: actorUserId ?? undefined,
      action: 'PARTNER_CERTIFICATE_ISSUED',
      entity: 'partner',
      entityId: partnerId,
      after: {
        certificateNo,
        signed: Boolean(identity),
        selfSigned: identity?.selfSigned ?? false,
        validUntil: validUntil.toISOString(),
        sha256,
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
      requestId: meta?.requestId,
    });

    return { certificate: toDto(created), pdf, fileName: `AnexSECURE-Authorized-Partner-${certificateNo}.pdf` };
  }

  async listForPartner(partnerId: string): Promise<PartnerCertificateDto[]> {
    const rows = await this.prisma.partnerCertificate.findMany({
      where: { partnerId },
      orderBy: { issuedAt: 'desc' },
      include: partnerStatusSelect,
    });
    return rows.map(toDto);
  }

  async currentForPartner(partnerId: string): Promise<PartnerCertificateDto | null> {
    const row = await this.prisma.partnerCertificate.findFirst({
      where: { partnerId, supersededAt: null, revokedAt: null },
      orderBy: { issuedAt: 'desc' },
      include: partnerStatusSelect,
    });
    return row ? toDto(row) : null;
  }

  async downloadUrl(partnerId: string, certificateId: string): Promise<{ url: string; expiresInSeconds: number }> {
    const row = await this.prisma.partnerCertificate.findFirst({
      where: { id: certificateId, partnerId },
      select: { bucket: true, s3Key: true, certificateNo: true },
    });
    if (!row) throw new AppException('NOT_FOUND', 'Certificate not found', HttpStatus.NOT_FOUND);
    return this.storage.createPresignedDownloadUrl({
      bucket: row.bucket,
      s3Key: row.s3Key,
      downloadFileName: `AnexSECURE-Authorized-Partner-${row.certificateNo}.pdf`,
    });
  }

  /** Public lookup behind the QR code. Unknown tokens get the same 404 as malformed ones. */
  async verify(token: string): Promise<PublicPartnerCertificateView> {
    const row = /^[A-Za-z0-9_-]{16,64}$/.test(token)
      ? await this.prisma.partnerCertificate.findUnique({ where: { verifyToken: token }, include: partnerStatusSelect })
      : null;
    if (!row) throw new AppException('CERTIFICATE_NOT_FOUND', 'No certificate matches this link.', HttpStatus.NOT_FOUND);
    return {
      certificateNo: row.certificateNo,
      status: certificateStatus(row, row.partner),
      partnerName: row.legalName,
      tradeName: row.tradeName,
      city: row.city,
      state: row.state,
      gstin: row.gstin,
      productLines: row.serviceCategories.map((code) => ({ code, label: productLineLabel(code) })),
      tier: row.tier,
      issuedAt: row.issuedAt.toISOString(),
      validUntil: row.validUntil.toISOString(),
      signed: row.signed,
      signerName: row.signerName,
      sha256: row.sha256,
    };
  }
}

