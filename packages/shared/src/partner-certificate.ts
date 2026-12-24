/** Authorized Service Partner certificate (PDF issued when AnexSECURE approves a partner). */

export const PARTNER_CERTIFICATE_STATUSES = ['VALID', 'EXPIRED', 'SUPERSEDED', 'REVOKED', 'PARTNER_INACTIVE'] as const;
export type PartnerCertificateStatus = (typeof PARTNER_CERTIFICATE_STATUSES)[number];

export const PARTNER_CERTIFICATE_STATUS_LABELS: Record<PartnerCertificateStatus, string> = {
  VALID: 'Valid',
  EXPIRED: 'Expired',
  SUPERSEDED: 'Replaced by a newer certificate',
  REVOKED: 'Revoked',
  PARTNER_INACTIVE: 'Partner not active',
};

/** What the partner and AnexSECURE staff see. */
export interface PartnerCertificateDto {
  id: string;
  certificateNo: string;
  status: PartnerCertificateStatus;
  issuedAt: string;
  validUntil: string;
  productLines: string[];
  tier: string;
  /** True when the PDF carries a cryptographic (PAdES) signature. */
  signed: boolean;
  signerName: string | null;
  sha256: string;
  sizeBytes: number;
  verifyUrl: string;
}

/** Public verification page (anyone who scans the QR code). */
export interface PublicPartnerCertificateView {
  certificateNo: string;
  status: PartnerCertificateStatus;
  partnerName: string;
  tradeName: string | null;
  city: string | null;
  state: string | null;
  gstin: string | null;
  productLines: Array<{ code: string; label: string }>;
  tier: string;
  issuedAt: string;
  validUntil: string;
  signed: boolean;
  signerName: string | null;
  sha256: string;
}
