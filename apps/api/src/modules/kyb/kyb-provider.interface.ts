import { Injectable, Logger } from '@nestjs/common';
import crypto from 'crypto';
import { KybCheckStatus, KybCheckType } from '@prisma/client';

export const KYB_PROVIDER = Symbol('KYB_PROVIDER');

export interface KybCheckInput {
  partnerId: string;
  checkType: KybCheckType;
  legalName: string;
  gstin?: string | null;
  pan?: string | null;
  bankAccountLast4?: string | null;
  ifscPrefix?: string | null;
}

export interface KybCheckResult {
  status: KybCheckStatus;
  provider: string;
  providerRef: string;
  summary: Record<string, unknown>;
  rawResponse: Record<string, unknown>;
}

/**
 * Dependency Inversion seam for external KYB verification providers.
 * CRITICAL RULE: If an external provider fails, times out, or returns an ambiguous result,
 * always return MANUAL_REVIEW — NEVER auto-reject a partner.
 */
export interface KybProvider {
  runCheck(input: KybCheckInput): Promise<KybCheckResult>;
}

@Injectable()
export class SandboxKybProvider implements KybProvider {
  private readonly logger = new Logger(SandboxKybProvider.name);

  async runCheck(input: KybCheckInput): Promise<KybCheckResult> {
    const providerRef = `kyb-sbx-${crypto.randomBytes(6).toString('hex')}`;
    const upperName = input.legalName.toUpperCase();

    // Deterministic test hook simulating provider outage -> always MANUAL_REVIEW, never REJECT
    if (upperName.includes('KYB_DOWN') || upperName.includes('PROVIDER_OUTAGE')) {
      this.logger.warn(`[KYB SANDBOX] Simulated outage for ${input.checkType} on ${input.partnerId}`);
      return {
        status: KybCheckStatus.MANUAL_REVIEW,
        provider: 'sandbox-kyb',
        providerRef,
        summary: {
          reason: 'Verification provider temporarily unavailable; routed to manual review.',
          autoRejected: false,
        },
        rawResponse: { simulatedOutage: true, checkType: input.checkType },
      };
    }

    if (input.checkType === KybCheckType.GST) {
      if (!input.gstin) {
        return {
          status: KybCheckStatus.MANUAL_REVIEW,
          provider: 'sandbox-kyb',
          providerRef,
          summary: { reason: 'GSTIN not provided; manual verification required.', autoRejected: false },
          rawResponse: { checkType: 'GST', present: false },
        };
      }
      const validFormat = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(input.gstin);
      return {
        status: validFormat ? KybCheckStatus.PASSED : KybCheckStatus.MANUAL_REVIEW,
        provider: 'sandbox-kyb',
        providerRef,
        summary: {
          gstin: input.gstin,
          taxpayerStatus: validFormat ? 'ACTIVE' : 'UNVERIFIED',
          legalNameMatch: validFormat ? 0.96 : 0,
        },
        rawResponse: { gstin: input.gstin, status: validFormat ? 'ACTIVE' : 'MANUAL_CHECK' },
      };
    }

    if (input.checkType === KybCheckType.PAN) {
      if (!input.pan) {
        return {
          status: KybCheckStatus.MANUAL_REVIEW,
          provider: 'sandbox-kyb',
          providerRef,
          summary: { reason: 'PAN not provided; manual verification required.', autoRejected: false },
          rawResponse: { checkType: 'PAN', present: false },
        };
      }
      const validFormat = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(input.pan);
      return {
        status: validFormat ? KybCheckStatus.PASSED : KybCheckStatus.MANUAL_REVIEW,
        provider: 'sandbox-kyb',
        providerRef,
        summary: { pan: input.pan, valid: validFormat, category: 'COMPANY' },
        rawResponse: { pan: input.pan, valid: validFormat },
      };
    }

    if (input.checkType === KybCheckType.BANK) {
      if (!input.bankAccountLast4 || !input.ifscPrefix) {
        return {
          status: KybCheckStatus.MANUAL_REVIEW,
          provider: 'sandbox-kyb',
          providerRef,
          summary: { reason: 'Bank details not submitted yet; manual penny-drop pending.', autoRejected: false },
          rawResponse: { checkType: 'BANK', present: false },
        };
      }
      return {
        status: KybCheckStatus.PASSED,
        provider: 'sandbox-kyb',
        providerRef,
        summary: { accountLast4: input.bankAccountLast4, ifscPrefix: input.ifscPrefix, pennyDrop: 'VERIFIED' },
        rawResponse: { accountLast4: input.bankAccountLast4, pennyDrop: 'OK' },
      };
    }

    // MCA / UDYAM sandbox verification
    return {
      status: KybCheckStatus.PASSED,
      provider: 'sandbox-kyb',
      providerRef,
      summary: { checkType: input.checkType, entityName: input.legalName, status: 'VERIFIED_SANDBOX' },
      rawResponse: { checkType: input.checkType, verified: true },
    };
  }
}
