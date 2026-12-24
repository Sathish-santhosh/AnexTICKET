import { createHash } from 'node:crypto';
import { INestApplication, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentReviewStatus, DocumentScanStatus, PartnerDocumentType } from '@prisma/client';
import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { hmacSha256Hex } from '../src/common/crypto/crypto.util';
import { generateTotpCode } from '../src/common/crypto/totp.util';
import { newId } from '../src/common/utils/uuid';
import { BrevoEmailService } from '../src/modules/notifications/brevo-email.service';

import { DocumentExpiryJob } from '../src/modules/partners/document-expiry.job';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';
import { engineerKyc } from './helpers/kyc';

type SendEmailInput = Parameters<BrevoEmailService['sendEmail']>[0];

const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'AnexTicket@2027!';
const SEED_TOTP_SECRET =
  process.env.SEED_ADMIN_TOTP_SECRET || 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

const VALID_PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'ascii');
const SPOOFED_HTML_PDF = Buffer.from('<html><body><script>alert(1)</script></body></html>', 'utf8');
const EICAR_PDF = Buffer.from(
  '%PDF-1.7\nX5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*\n%%EOF\n',
  'ascii',
);

const RLS_TABLES = [
  'partner_documents',
  'partner_services',
  'partner_status_history',
  'partner_financials',
  'verification_checks',
  'partner_coverage',
  'partner_info_messages',
  'engineers',
  'engineer_documents',
  'engineer_skills',
  'partner_certificates',
] as const;

async function uploadToLocalStack(
  uploadUrl: string,
  fields: Record<string, string>,
  fileBuffer: Buffer,
  fileName: string,
  mimeType: string,
): Promise<Response> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    form.append(k, v);
  }
  form.append('file', new Blob([new Uint8Array(fileBuffer)], { type: mimeType }), fileName);
  return fetch(uploadUrl, { method: 'POST', body: form });
}

async function loginAdminWithMfa(app: INestApplication, email: string): Promise<string> {
  const login = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ identifier: email, password: SEED_PASSWORD, portal: 'ADMIN' })
    .expect(200);

  if (login.body.data.accessToken) {
    return login.body.data.accessToken as string;
  }

  let totpSecret = SEED_TOTP_SECRET;
  if (login.body.data.mfaSetupRequired) {
    const setup = await request(app.getHttpServer())
      .post('/api/v1/auth/2fa/setup')
      .send({ challengeToken: login.body.data.challengeToken })
      .expect(200);
    totpSecret = setup.body.data.secret as string;
  }

  const verify = await request(app.getHttpServer())
    .post('/api/v1/auth/2fa/verify')
    .send({
      challengeToken: login.body.data.challengeToken,
      code: generateTotpCode(totpSecret),
    })
    .expect(200);

  return verify.body.data.accessToken as string;
}

describe('AnexTicket Phase 2 Partner Onboarding E2E (S3 + KYB + Financials + RLS + Engineers)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let expiryJob: DocumentExpiryJob;

  const suffix = Date.now().toString().slice(-7);
  const d4 = suffix.slice(-4);
  const partnerGstin = `29AAACA${d4}A1Z5`;
  const partnerPan = `AAACA${d4}A`;
  const partnerEmail = `p2.partner.${suffix}@example.com`;
  const partnerPhone = `+91982${suffix}`;
  const partnerCompany = `AnexPhase2 KYB_DOWN Pvt Ltd ${suffix}`;
  const partnerBEmail = `p2.other.${suffix}@example.com`;
  const partnerBPhone = `+91983${suffix}`;
  const partnerBCompany = `AnexPhase2 TenantB LLP ${suffix}`;
  const engPhone = `+91984${suffix}`;
  const engEmail = `p2.eng.${suffix}@example.com`;
  const engPassword = 'EngineerPass@2027!'; // chosen by the engineer after the temporary one
  const engKyc = engineerKyc(`${suffix}1`);

  let partnerId = '';
  let partnerBId = '';
  let onboardingToken = '';
  let cleanDocId = '';
  let engineerId = '';
  let verifyOfficerToken = '';
  let supportAgentToken = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ||
      'postgresql://anexticket_admin:CHANGE_ME_LOCAL_ONLY@localhost:5434/anexticket?schema=public';
    process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6380';
    process.env.S3_ENDPOINT = process.env.S3_ENDPOINT || 'http://localhost:4566';
    process.env.S3_PUBLIC_ENDPOINT = process.env.S3_PUBLIC_ENDPOINT || 'http://localhost:4566';
    process.env.S3_REGION = process.env.S3_REGION || 'ap-south-1';
    process.env.S3_ACCESS_KEY_ID = process.env.S3_ACCESS_KEY_ID || 'test';
    process.env.S3_SECRET_ACCESS_KEY = process.env.S3_SECRET_ACCESS_KEY || 'test';
    process.env.S3_FORCE_PATH_STYLE = 'true';
    process.env.S3_BUCKET_PARTNER_DOCS =
      process.env.S3_BUCKET_PARTNER_DOCS || 'anexticket-local-partner-docs';
    process.env.KYB_PROVIDER = 'sandbox';
    process.env.KYB_WEBHOOK_SECRET =
      process.env.KYB_WEBHOOK_SECRET || 'dev-only-kyb-webhook-secret-change-me-in-prod-01234567';
    process.env.OTP_HMAC_PEPPER =
      process.env.OTP_HMAC_PEPPER || 'dev-only-replace-with-64-hex-chars-otp-hmac-pepper-0123456789abcdef';
    process.env.CSRF_SECRET =
      process.env.CSRF_SECRET || 'dev-only-replace-with-64-hex-chars-csrf-secret-0123456789abcdef';
    process.env.INTERNAL_SERVICE_JWT_SECRET =
      process.env.INTERNAL_SERVICE_JWT_SECRET ||
      'dev-only-replace-with-64-hex-chars-service-secret-0123456789';
    process.env.DATA_ENCRYPTION_KEY =
      process.env.DATA_ENCRYPTION_KEY ||
      'dev-only-replace-with-64-hex-chars-data-enc-key-0123456789abcdef';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ bodyParser: false });
    app.use(
      express.json({
        limit: '1mb',
        verify: (req: express.Request & { rawBody?: Buffer }, _res, buf) => {
          if (buf?.length) req.rawBody = buf;
        },
      }),
    );
    app.use(cookieParser());
    app.setGlobalPrefix('api', { exclude: ['health/live', 'health/ready'] });
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.init();

    prisma = app.get(PrismaService);
    const redis = app.get(RedisService);
    await redis.ensureConnected();
    const throttleKeys = await redis.client.keys('throttle:*');
    if (throttleKeys.length > 0) await redis.client.del(...throttleKeys);
    expiryJob = app.get(DocumentExpiryJob);

    verifyOfficerToken = await loginAdminWithMfa(app, 'verify@anexticket.local');
    supportAgentToken = await loginAdminWithMfa(app, 'support@anexticket.local');
  });

  afterAll(async () => {
    // Soft-deactivate audited users/partners (immutable audit_logs trigger blocks hard delete)
    const emails = [partnerEmail, partnerBEmail, engEmail];
    await prisma.user.updateMany({
      where: { email: { in: emails } },
      data: { status: 'INACTIVE', deletedAt: new Date() },
    });
    const ids = [partnerId, partnerBId].filter(Boolean);
    if (ids.length > 0) {
      await prisma.partner.updateMany({
        where: { id: { in: ids } },
        data: { status: 'INACTIVE', gstin: null, pan: null },
      });
    }
    await app.close();
  });

  it('registers partner A & starts scoped onboarding session rejected on operational routes', async () => {
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register/partner')
      .send({
        companyName: partnerCompany,
        entityType: 'PVT_LTD',
        contactName: 'Kiran Rao',
        email: partnerEmail,
        phone: partnerPhone,
        password: 'PartnerPass@2027!',
        gstin: partnerGstin,
        pan: partnerPan,
        addressLine: '42 Indiranagar 100ft Rd',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560001',
        serviceCategories: ['CCTV', 'AFAS'],
        maxRadiusKm: 25,
        teamSize: 5,
        acceptTerms: true,
      })
      .expect(201);
    partnerId = reg.body.data.partnerId;

    // Register Tenant B for RLS verification later
    const regB = await request(app.getHttpServer())
      .post('/api/v1/auth/register/partner')
      .send({
        companyName: partnerBCompany,
        entityType: 'LLP',
        contactName: 'Other Owner',
        email: partnerBEmail,
        phone: partnerBPhone,
        password: 'PartnerPass@2027!',
        addressLine: '99 Whitefield Main Rd',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560001',
        serviceCategories: ['IAS'],
        maxRadiusKm: 10,
        teamSize: 2,
        acceptTerms: true,
      })
      .expect(201);
    partnerBId = regB.body.data.partnerId;

    // Operational login MUST still be blocked until approved
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: partnerEmail, password: 'PartnerPass@2027!', portal: 'PARTNER' })
      .expect(403);

    // Start scoped KYB onboarding session
    const sess = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/session')
      .send({ email: partnerEmail, password: 'PartnerPass@2027!' })
      .expect(200);
    onboardingToken = sess.body.data.onboardingToken;
    expect(onboardingToken).toBeTruthy();

    // Onboarding token MUST be rejected by operational guards (different audience)
    await request(app.getHttpServer())
      .get('/api/v1/partner/me/dossier')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/admin/partners')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .expect(401);
  });

  it('uploads real S3 docs via presigned POST, rejects spoofed magic bytes, quarantines EICAR', async () => {
    // 1. Valid PDF -> CLEAN
    const p1 = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/documents/presign')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .send({
        docType: 'GST_CERTIFICATE',
        fileName: 'gst-cert.pdf',
        mimeType: 'application/pdf',
        sizeBytes: VALID_PDF.length,
        expiresAt: '2028-06-30',
      })
      .expect(200);

    const s3Ok = await uploadToLocalStack(
      p1.body.data.uploadUrl,
      p1.body.data.fields,
      VALID_PDF,
      'gst-cert.pdf',
      'application/pdf',
    );
    expect(s3Ok.status).toBeLessThan(300);

    const c1 = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/documents/confirm')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .send({ documentId: p1.body.data.documentId })
      .expect(200);
    expect(c1.body.data.scanStatus).toBe(DocumentScanStatus.CLEAN);
    cleanDocId = c1.body.data.id;

    // 2. Spoofed HTML pretending to be PDF -> rejected (400) & deleted
    const p2 = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/documents/presign')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .send({
        docType: 'PAN_CARD',
        fileName: 'fake.pdf',
        mimeType: 'application/pdf',
        sizeBytes: SPOOFED_HTML_PDF.length,
      })
      .expect(200);
    await uploadToLocalStack(
      p2.body.data.uploadUrl,
      p2.body.data.fields,
      SPOOFED_HTML_PDF,
      'fake.pdf',
      'application/pdf',
    );
    const c2 = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/documents/confirm')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .send({ documentId: p2.body.data.documentId });
    expect(c2.status).toBe(400);

    // 3. EICAR PDF -> QUARANTINED (cannot download or approve)
    const p3 = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/documents/presign')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .send({
        docType: 'ADDRESS_PROOF',
        fileName: 'eicar.pdf',
        mimeType: 'application/pdf',
        sizeBytes: EICAR_PDF.length,
      })
      .expect(200);
    await uploadToLocalStack(
      p3.body.data.uploadUrl,
      p3.body.data.fields,
      EICAR_PDF,
      'eicar.pdf',
      'application/pdf',
    );
    const c3 = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/documents/confirm')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .send({ documentId: p3.body.data.documentId });
    expect([200, 400, 422]).toContain(c3.status);
    const quarantinedDoc = await prisma.partnerDocument.findUnique({
      where: { id: p3.body.data.documentId },
    });
    expect(quarantinedDoc?.scanStatus).toBe(DocumentScanStatus.QUARANTINED);

    // Admin cannot download or approve QUARANTINED doc
    await request(app.getHttpServer())
      .get(`/api/v1/admin/partners/${partnerId}/documents/${p3.body.data.documentId}/download`)
      .set('Authorization', `Bearer ${verifyOfficerToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/partners/${partnerId}/documents/${p3.body.data.documentId}/review`)
      .set('Authorization', `Bearer ${verifyOfficerToken}`)
      .send({ decision: 'APPROVED' })
      .expect(400);

    // Admin CAN get 5-min presigned download URL for CLEAN doc
    const dl = await request(app.getHttpServer())
      .get(`/api/v1/admin/partners/${partnerId}/documents/${cleanDocId}/download`)
      .set('Authorization', `Bearer ${verifyOfficerToken}`)
      .expect(200);
    expect(dl.body.data.expiresInSeconds).toBe(300);
    expect(dl.body.data.url).toContain('anexticket-local-partner-docs');
  });

  it('saves encrypted financials, enforces strict RBAC & audit logs every view, sets PostGIS coverage & routes KYB_DOWN to MANUAL_REVIEW', async () => {
    await request(app.getHttpServer())
      .put('/api/v1/partner-onboarding/financials')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .send({
        bankName: 'HDFC Bank',
        accountHolderName: 'AnexPhase2 Pvt Ltd',
        bankAccountNumber: '123456789012',
        ifscCode: 'HDFC0001234',
        annualTurnoverPaise: 75_00_000_00,
        netWorthPaise: 25_00_000_00,
        turnoverBand: '50L_TO_2CR',
        financialYear: '2025-26',
        consentGiven: true,
      })
      .expect(200);

    // SUPPORT_AGENT MUST be denied (403) on financial endpoint
    await request(app.getHttpServer())
      .get(`/api/v1/admin/partners/${partnerId}/financials`)
      .set('Authorization', `Bearer ${supportAgentToken}`)
      .expect(403);

    // VERIFICATION_OFFICER allowed (200) and masked + audited
    const finRow = await prisma.partnerFinancial.findUnique({ where: { partnerId } });
    expect(finRow).toBeTruthy();
    const beforeAuditCount = await prisma.auditLog.count({
      where: { action: 'PARTNER_FINANCIALS_VIEWED', entity: 'partner_financial', entityId: finRow!.id },
    });
    const finRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/partners/${partnerId}/financials`)
      .set('Authorization', `Bearer ${verifyOfficerToken}`)
      .expect(200);
    expect(finRes.body.data.bankAccountLast4).toBe('9012');
    expect(finRes.body.data.ifscPrefix).toBe('HDFC');
    const afterAuditCount = await prisma.auditLog.count({
      where: { action: 'PARTNER_FINANCIALS_VIEWED', entity: 'partner_financial', entityId: finRow!.id },
    });
    expect(afterAuditCount).toBe(beforeAuditCount + 1);

    // Services & PostGIS coverage (ST_Buffer precompute trigger)
    await request(app.getHttpServer())
      .put('/api/v1/partner-onboarding/services')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .send({
        services: [
          { serviceCategoryCode: 'CCTV', experienceYears: 4 },
          { serviceCategoryCode: 'AFAS', experienceYears: 2 },
        ],
      })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/coverage')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .send({ pincode: '560001', radiusKm: 25, label: 'Bengaluru Central' })
      .expect(201);

    const submitRes = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/submit')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .expect(200);
    expect(submitRes.body.data.status).toBe('PENDING_REVIEW');

    // KYB_DOWN MUST route to MANUAL_REVIEW, NEVER auto-reject
    const dossier = await request(app.getHttpServer())
      .get(`/api/v1/admin/partners/${partnerId}`)
      .set('Authorization', `Bearer ${verifyOfficerToken}`)
      .expect(200);
    expect(dossier.body.data.partner.approvalStatus).toBe('PENDING_REVIEW');
    expect(dossier.body.data.kybChecks.length).toBeGreaterThan(0);
    expect(
      dossier.body.data.kybChecks.every((c: { status: string }) => c.status === 'MANUAL_REVIEW'),
    ).toBe(true);
    expect(dossier.body.data.coverages[0].areaSqKm).toBeGreaterThan(1500);
  });

  it('verifies raw-body HMAC-SHA256 KYB webhook, dedupes replays, and downgrades FAILED -> MANUAL_REVIEW', async () => {
    const payload = JSON.stringify({
      provider: 'sandbox-kyb',
      eventId: `evt-${suffix}`,
      eventType: 'gst.check.completed',
      partnerId,
      checkType: 'GST',
      status: 'FAILED',
      summary: { note: 'mismatch test' },
    });

    // Invalid signature -> 401
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/kyb')
      .set('Content-Type', 'application/json')
      .set('x-kyb-signature', 'deadbeef'.repeat(8))
      .send(payload)
      .expect(401);

    const sig = hmacSha256Hex(payload, process.env.KYB_WEBHOOK_SECRET!);
    const first = await request(app.getHttpServer())
      .post('/api/v1/webhooks/kyb')
      .set('Content-Type', 'application/json')
      .set('x-kyb-signature', sig)
      .send(payload)
      .expect(200);
    expect(first.body.data.deduplicated).toBe(false);

    // Replay same eventId -> deduplicated: true
    const second = await request(app.getHttpServer())
      .post('/api/v1/webhooks/kyb')
      .set('Content-Type', 'application/json')
      .set('x-kyb-signature', sig)
      .send(payload)
      .expect(200);
    expect(second.body.data.deduplicated).toBe(true);

    // Stored verification check MUST be MANUAL_REVIEW (never FAILED auto-reject)
    const chk = await prisma.verificationCheck.findFirst({
      where: { partnerId, providerRef: `evt-${suffix}` },
    });
    expect(chk?.status).toBe('MANUAL_REVIEW');
  });

  it('supports INFO_REQUESTED Q&A, approval, engineer onboarding & portal login, and expiry cron', async () => {
    // Admin requests info -> status INFO_REQUESTED
    await request(app.getHttpServer())
      .post(`/api/v1/admin/partners/${partnerId}/request-info`)
      .set('Authorization', `Bearer ${verifyOfficerToken}`)
      .send({ message: 'Please upload clear GST annexure page 2.' })
      .expect(200);

    // Applicant replies via scoped onboarding token
    await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/messages')
      .set('Authorization', `Bearer ${onboardingToken}`)
      .send({ message: 'Uploaded page 2 and confirmed address.' })
      .expect(201);

    // Approve clean doc & approve partner
    await request(app.getHttpServer())
      .post(`/api/v1/admin/partners/${partnerId}/documents/${cleanDocId}/review`)
      .set('Authorization', `Bearer ${verifyOfficerToken}`)
      .send({ decision: 'APPROVED' })
      .expect(200);

    // Capture outgoing mail (NODE_ENV=test would otherwise skip sending)
    const sentMail: SendEmailInput[] = [];
    const sendSpy = jest.spyOn(app.get(BrevoEmailService), 'sendEmail').mockImplementation(async (input) => {
      sentMail.push(input);
      return { sent: true, provider: 'smtp' };
    });

    const approveRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/partners/${partnerId}/approve`)
      .set('Authorization', `Bearer ${verifyOfficerToken}`)
      .send({ tier: 'B', maxOpenTickets: 15, maxRadiusKm: 25 })
      .expect(200);

    // Approval issues a signed Authorized Partner certificate and attaches it to the email
    const cert = approveRes.body.data.certificate;
    expect(cert).toMatchObject({ status: 'VALID', signed: true, tier: 'B' });
    expect(cert.certificateNo).toMatch(/^AXS-AP-\d{4}-[A-Z2-9]{8}$/);
    expect(cert.sha256).toMatch(/^[0-9a-f]{64}$/);
    const approvalMail = sentMail.find((m) => m.subject.includes('Approved'));
    expect(approvalMail?.attachments?.[0]?.name).toBe(`AnexSECURE-Authorized-Partner-${cert.certificateNo}.pdf`);
    const attached = approvalMail!.attachments![0].content;
    expect(attached.subarray(0, 5).toString()).toBe('%PDF-');
    expect(createHash('sha256').update(attached).digest('hex')).toBe(cert.sha256);
    expect(approvalMail?.textContent).toContain(cert.certificateNo);

    // Stored: admin list + presigned download that serves the same bytes
    const adminCerts = await request(app.getHttpServer())
      .get(`/api/v1/admin/partners/${partnerId}/certificates`)
      .set('Authorization', `Bearer ${verifyOfficerToken}`)
      .expect(200);
    expect(adminCerts.body.data).toHaveLength(1);
    const dl = await request(app.getHttpServer())
      .get(`/api/v1/admin/partners/${partnerId}/certificates/${cert.id}/download`)
      .set('Authorization', `Bearer ${verifyOfficerToken}`)
      .expect(200);
    const stored = Buffer.from(await (await fetch(dl.body.data.url)).arrayBuffer());
    expect(createHash('sha256').update(stored).digest('hex')).toBe(cert.sha256);

    // Public verify page data (no auth); unknown token is a 404
    const verifyToken = String(cert.verifyUrl).split('/').pop();
    const pub = await request(app.getHttpServer()).get(`/api/v1/verify/partner-certificates/${verifyToken}`).expect(200);
    expect(pub.body.data).toMatchObject({ certificateNo: cert.certificateNo, status: 'VALID', signed: true });
    expect(pub.body.data.productLines.map((l: { code: string }) => l.code)).toEqual(expect.arrayContaining(['CCTV']));
    await request(app.getHttpServer()).get('/api/v1/verify/partner-certificates/does-not-exist-000000').expect(404);

    // Re-issue replaces the old certificate; the old QR now reports SUPERSEDED
    const reissued = await request(app.getHttpServer())
      .post(`/api/v1/admin/partners/${partnerId}/certificates`)
      .set('Authorization', `Bearer ${verifyOfficerToken}`)
      .send({})
      .expect(201);
    expect(reissued.body.data.certificateNo).not.toBe(cert.certificateNo);
    const oldPub = await request(app.getHttpServer()).get(`/api/v1/verify/partner-certificates/${verifyToken}`).expect(200);
    expect(oldPub.body.data.status).toBe('SUPERSEDED');

    // Now Partner logs in normally to operational desk
    const pLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: partnerEmail, password: 'PartnerPass@2027!', portal: 'PARTNER' })
      .expect(200);
    const partnerAccessToken = pLogin.body.data.accessToken as string;

    // Partner sees its own certificates (newest first) and can download them
    const ownCerts = await request(app.getHttpServer())
      .get('/api/v1/partner/me/certificates')
      .set('Authorization', `Bearer ${partnerAccessToken}`)
      .expect(200);
    expect(ownCerts.body.data.map((c: { status: string }) => c.status)).toEqual(['VALID', 'SUPERSEDED']);
    await request(app.getHttpServer())
      .get(`/api/v1/partner/me/certificates/${ownCerts.body.data[0].id}/download`)
      .set('Authorization', `Bearer ${partnerAccessToken}`)
      .expect(200);
    // ...but not another partner's certificate download through the admin route
    await request(app.getHttpServer())
      .get(`/api/v1/admin/partners/${partnerId}/certificates`)
      .set('Authorization', `Bearer ${partnerAccessToken}`)
      .expect(403);

    // Add field engineer (masked Aadhaar last 4 only, generates AXE- ID)
    const engRes = await request(app.getHttpServer())
      .post('/api/v1/partner/me/engineers')
      .set('Authorization', `Bearer ${partnerAccessToken}`)
      .send({
        fullName: 'Rohan Kulkarni',
        phone: engPhone,
        email: engEmail,
        employeeCode: `E-${suffix}`,
        skills: ['CCTV'],
        ...engKyc,
      })
      .expect(201);
    engineerId = engRes.body.data.id;
    expect(engRes.body.data.anexEngineerId).toMatch(/^AXE-/);
    expect(engRes.body.data.aadhaarLast4).toBe(String(engKyc.aadhaarNumber).slice(-4));
    expect(engRes.body.data.onboardingEmail).toMatchObject({ sent: true, email: engEmail });
    expect(engRes.body.data).not.toHaveProperty('passwordHash');
    const onboardingMail = sentMail.find((m) => m.to.includes(engEmail));
    expect(onboardingMail?.htmlContent).toContain('/engineer/welcome?login=');
    const tempPassword = /Temporary password: (\S+)/.exec(onboardingMail?.textContent ?? '')?.[1] ?? '';
    expect(tempPassword).toHaveLength(12);
    sendSpy.mockRestore();

    // Admin verifies engineer
    await request(app.getHttpServer())
      .post(`/api/v1/admin/engineers/${engineerId}/verify`)
      .set('Authorization', `Bearer ${verifyOfficerToken}`)
      .send({ decision: 'VERIFIED' })
      .expect(200);

    // First sign-in with the emailed temporary password: only /auth/me and password change are allowed
    const tempLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: engEmail, password: tempPassword, portal: 'PORTAL' })
      .expect(200);
    expect(tempLogin.body.data.user.mustChangePassword).toBe(true);
    const tempToken = tempLogin.body.data.accessToken as string;
    const blocked = await request(app.getHttpServer())
      .get('/api/v1/engineer/me/profile')
      .set('Authorization', `Bearer ${tempToken}`)
      .expect(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    await request(app.getHttpServer()).get('/api/v1/auth/me').set('Authorization', `Bearer ${tempToken}`).expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/account/password')
      .set('Authorization', `Bearer ${tempToken}`)
      .send({ currentPassword: tempPassword, newPassword: engPassword })
      .expect(200);

    // Temporary password no longer works; the engineer's own one does, with full access
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: engEmail, password: tempPassword, portal: 'PORTAL' })
      .expect(401);
    const engLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: engEmail, password: engPassword, portal: 'PORTAL' })
      .expect(200);
    expect(engLogin.body.data.user.userType).toBe('ENGINEER');
    expect(engLogin.body.data.user.mustChangePassword).toBe(false);
    await request(app.getHttpServer())
      .get('/api/v1/engineer/me/profile')
      .set('Authorization', `Bearer ${engLogin.body.data.accessToken}`)
      .expect(200);

    // Invite cannot be re-sent once the engineer has set a password
    const resend = await request(app.getHttpServer())
      .post(`/api/v1/partner/me/engineers/${engineerId}/onboarding-email`)
      .set('Authorization', `Bearer ${partnerAccessToken}`)
      .send({})
      .expect(409);
    expect(resend.body.error.code).toBe('ENGINEER_ALREADY_ONBOARDED');

    // Add one approved doc expiring in 10 days + one expired mandatory doc, then run expiry job
    const refDate = new Date();
    const soonDate = new Date(refDate.getTime() + 10 * 24 * 60 * 60 * 1000);
    const expiredDate = new Date(refDate.getTime() - 2 * 24 * 60 * 60 * 1000);
    const expDocId = newId();
    const soonDocId = newId();
    const engDocId = newId();

    await prisma.partnerDocument.createMany({
      data: [
        {
          id: soonDocId,
          partnerId,
          docType: PartnerDocumentType.INSURANCE_POLICY,
          bucket: 'anexticket-local-partner-docs',
          s3Key: `test/${soonDocId}.pdf`,
          originalName: 'insurance-soon.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 120,
          scanStatus: DocumentScanStatus.CLEAN,
          reviewStatus: DocumentReviewStatus.APPROVED,
          expiresAt: soonDate,
        },
        {
          id: expDocId,
          partnerId,
          docType: PartnerDocumentType.PAN_CARD,
          bucket: 'anexticket-local-partner-docs',
          s3Key: `test/${expDocId}.pdf`,
          originalName: 'pan-expired.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 120,
          scanStatus: DocumentScanStatus.CLEAN,
          reviewStatus: DocumentReviewStatus.APPROVED,
          expiresAt: expiredDate,
        },
      ],
    });
    await prisma.engineerDocument.create({
      data: {
        id: engDocId,
        partnerId,
        engineerId,
        docType: 'ID_CARD',
        bucket: 'anexticket-local-partner-docs',
        s3Key: `test/${engDocId}.pdf`,
        originalName: 'id.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 120,
        scanStatus: DocumentScanStatus.CLEAN,
      },
    });

    const summary = await expiryJob.runExpiryCheck(refDate);
    expect(summary.remindedCount).toBeGreaterThanOrEqual(1);
    expect(summary.invalidatedPartners).toContain(partnerId);

    const updatedPartner = await prisma.partner.findUnique({ where: { id: partnerId } });
    expect(updatedPartner?.documentsValid).toBe(false);
  });

  it('enforces PostgreSQL RLS (app.partner_id) under app_rw across ALL partner-scoped tables', async () => {
    for (const table of RLS_TABLES) {
      const counts = await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE app_rw');

        // Own tenant context -> sees >= 1 row
        await tx.$executeRawUnsafe(`SET LOCAL app.partner_id = '${partnerId}'`);
        const own = await tx.$queryRawUnsafe<Array<{ cnt: bigint }>>(
          `SELECT COUNT(*)::bigint AS cnt FROM "${table}"`,
        );

        // Other tenant context -> sees 0 rows from partner A
        await tx.$executeRawUnsafe(`SET LOCAL app.partner_id = '${partnerBId}'`);
        const other = await tx.$queryRawUnsafe<Array<{ cnt: bigint }>>(
          `SELECT COUNT(*)::bigint AS cnt FROM "${table}" WHERE partner_id = '${partnerId}'::uuid`,
        );

        // Missing tenant context -> sees 0 rows (fail closed)
        await tx.$executeRawUnsafe(`RESET app.partner_id`);
        const none = await tx.$queryRawUnsafe<Array<{ cnt: bigint }>>(
          `SELECT COUNT(*)::bigint AS cnt FROM "${table}"`,
        );

        return {
          own: Number(own[0]?.cnt ?? 0),
          other: Number(other[0]?.cnt ?? 0),
          none: Number(none[0]?.cnt ?? 0),
        };
      });

      expect({ table, ownPositive: counts.own > 0, other: counts.other, none: counts.none }).toEqual({
        table,
        ownPositive: true,
        other: 0,
        none: 0,
      });
    }
  });
});
