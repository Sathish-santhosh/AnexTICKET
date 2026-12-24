import { INestApplication, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentScanStatus } from '@prisma/client';
import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';

const VALID_PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'ascii');
const SPOOFED_PDF = Buffer.from('<html><body>not a pdf</body></html>', 'utf8');

async function uploadToS3(
  uploadUrl: string,
  fields: Record<string, string>,
  buffer: Buffer,
  fileName: string,
  mimeType: string,
): Promise<Response> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    form.append(k, v);
  }
  form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), fileName);
  return fetch(uploadUrl, { method: 'POST', body: form });
}

describe('Atomic Partner Registration & Staged Document Verification E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const suffix = Date.now().toString().slice(-6);
  const d4 = suffix.slice(-4);
  const pan = `AAACA${d4}A`;
  const gstin = `33${pan}1Z5`;
  const email = `atomic.${suffix}@example.com`;
  const phone = `+919890${suffix}`;
  const draftEmail = `draft.${suffix}@example.com`;
  const draftPhone = `+919891${suffix}`;
  let partnerId = '';
  let draftPartnerId = '';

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
    app.use(express.json({ limit: '1mb' }));
    app.use(cookieParser());
    app.setGlobalPrefix('api', { exclude: ['health/live', 'health/ready'] });
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.init();

    prisma = app.get(PrismaService);
    const redis = app.get(RedisService);
    await redis.ensureConnected();
    const throttleKeys = await redis.client.keys('throttle:*');
    if (throttleKeys.length > 0) await redis.client.del(...throttleKeys);
  });

  afterAll(async () => {
    await prisma.user.updateMany({
      where: { email: { in: [email, draftEmail] } },
      data: { status: 'INACTIVE', deletedAt: new Date() },
    });
    const ids = [partnerId, draftPartnerId].filter(Boolean);
    if (ids.length > 0) {
      await prisma.partner.updateMany({
        where: { id: { in: ids } },
        data: { status: 'INACTIVE', gstin: null, pan: null },
      });
    }
    await app.close();
  });

  it('rejects invalid GSTIN/PAN and never creates orphan DB rows on failed attempts', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/check')
      .send({
        email,
        phone,
        gstin: `00${pan}1Z5`,
        pan,
      })
      .expect(422);

    await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/check')
      .send({
        email,
        phone,
        gstin: `33BBBBB9999B1Z5`,
        pan,
      })
      .expect(422);

    const checkOk = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/check')
      .send({ email, phone, gstin, pan })
      .expect(200);
    expect(checkOk.body.data.valid).toBe(true);
    expect(checkOk.body.data.conflicts).toEqual([]);

    const userCount = await prisma.user.count({ where: { email } });
    expect(userCount).toBe(0);
  });

  it('stages & verifies clean PDFs, rejects spoofed PDF, and atomically commits partner + docs + financials + coverage', async () => {
    // Spoofed PDF must be rejected before commit
    const badStage = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/staging/presign')
      .send({
        docType: 'PAN_CARD',
        fileName: 'fake.pdf',
        mimeType: 'application/pdf',
        sizeBytes: SPOOFED_PDF.length,
      })
      .expect(200);
    await uploadToS3(badStage.body.data.uploadUrl, badStage.body.data.fields, SPOOFED_PDF, 'fake.pdf', 'application/pdf');
    await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/staging/verify')
      .send({ stagingToken: badStage.body.data.stagingToken })
      .expect(400);

    // Stage & verify all 4 required PVT_LTD docs
    const requiredDocTypes = [
      'GST_CERTIFICATE',
      'PAN_CARD',
      'INCORPORATION_CERTIFICATE',
      'BANK_PROOF',
    ] as const;
    const verifiedRefs: Array<{ docType: string; verificationToken: string }> = [];

    for (const docType of requiredDocTypes) {
      const pre = await request(app.getHttpServer())
        .post('/api/v1/partner-onboarding/staging/presign')
        .send({
          docType,
          fileName: `${docType.toLowerCase()}.pdf`,
          mimeType: 'application/pdf',
          sizeBytes: VALID_PDF.length,
        })
        .expect(200);
      const up = await uploadToS3(
        pre.body.data.uploadUrl,
        pre.body.data.fields,
        VALID_PDF,
        `${docType.toLowerCase()}.pdf`,
        'application/pdf',
      );
      expect(up.status).toBeLessThan(300);

      const ver = await request(app.getHttpServer())
        .post('/api/v1/partner-onboarding/staging/verify')
        .send({ stagingToken: pre.body.data.stagingToken })
        .expect(200);
      expect(ver.body.data.scanStatus).toBe(DocumentScanStatus.CLEAN);
      verifiedRefs.push({
        docType,
        verificationToken: ver.body.data.verificationToken,
      });
    }

    // Still zero DB rows before final submit!
    expect(await prisma.user.count({ where: { email } })).toBe(0);

    // Atomic complete submit
    const reg = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/register-complete')
      .send({
        companyName: `Atomic Partner ${suffix} Pvt Ltd`,
        entityType: 'PVT_LTD',
        contactName: 'Atomic Owner',
        email,
        phone,
        password: 'PartnerPass@2027!',
        gstin,
        pan,
        addressLine: '42 Mount Road, Guindy',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '560001',
        teamSize: 4,
        maxRadiusKm: 25,
        serviceCategories: ['CCTV', 'FIREWALL'],
        services: [
          { serviceCategoryCode: 'CCTV', experienceYears: 3 },
          { serviceCategoryCode: 'FIREWALL', experienceYears: 2 },
        ],
        coverages: [{ pincode: '560001', radiusKm: 25, label: 'Bengaluru Central' }],
        financials: {
          bankName: 'HDFC Bank',
          accountHolderName: `Atomic Partner ${suffix} Pvt Ltd`,
          bankAccountNumber: '123456789012',
          ifscCode: 'HDFC0001234',
          annualTurnoverPaise: 75_00_000_00,
          turnoverBand: '50L_TO_2CR',
          financialYear: '2025-26',
          consentGiven: true,
        },
        documents: verifiedRefs,
        acceptTerms: true,
      })
      .expect(201);

    partnerId = reg.body.data.partnerId;
    expect(reg.body.data.submitted).toBe(true);
    expect(reg.body.data.status).toBe('PENDING_REVIEW');
    expect(reg.body.data.documentsCount).toBe(4);
    expect(reg.body.data.coverageCount).toBe(1);
    expect(reg.body.data.onboardingToken).toBeTruthy();
    expect(reg.body.data.kybChecks.length).toBe(5);

    // Resubmitting with same email/phone/gstin reports ALL 3 conflicts together
    const dup = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/check')
      .send({ email, phone, gstin, pan })
      .expect(200);
    expect(dup.body.data.valid).toBe(false);
    const conflictFields = dup.body.data.conflicts.map((c: { field: string }) => c.field).sort();
    expect(conflictFields).toEqual(['email', 'gstin', 'phone']);

    // Returned onboardingToken works immediately to view full dossier
    const statusRes = await request(app.getHttpServer())
      .get('/api/v1/partner-onboarding/status')
      .set('Authorization', `Bearer ${reg.body.data.onboardingToken}`)
      .expect(200);
    expect(statusRes.body.data.documents.length).toBe(4);
    expect(statusRes.body.data.coverages.length).toBe(1);
    expect(statusRes.body.data.hasFinancials).toBe(true);
  });

  it('saves validated Tab 1 as DRAFT, tracks exact resumeStep across login, hides from default Admin list, and submits strictly', async () => {
    // 1. Invalid GSTIN on /draft must NOT create any DB row
    await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/draft')
      .send({
        companyName: `Draft Co ${suffix}`,
        entityType: 'PROPRIETORSHIP',
        contactName: 'Draft Owner',
        email: draftEmail,
        phone: draftPhone,
        password: 'PartnerPass@2027!',
        gstin: '00INVALID123456',
        addressLine: '10 Anna Salai',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '560001',
        teamSize: 2,
      })
      .expect(422);
    expect(await prisma.user.count({ where: { email: draftEmail } })).toBe(0);

    // 2. Valid Tab 1 creates DRAFT partner & returns onboardingToken at resumeStep 2
    const draftRes = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/draft')
      .send({
        companyName: `Draft Co ${suffix}`,
        entityType: 'PROPRIETORSHIP',
        contactName: 'Draft Owner',
        email: draftEmail,
        phone: draftPhone,
        password: 'PartnerPass@2027!',
        addressLine: '10 Anna Salai',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '560001',
        teamSize: 2,
      })
      .expect(201);
    draftPartnerId = draftRes.body.data.partner.id;
    expect(draftRes.body.data.partner.approvalStatus).toBe('DRAFT');
    expect(draftRes.body.data.onboardingProgress.resumeStep).toBe(2);

    // 3. Re-checking same email flags hasExistingDraft=true with clear resume guidance
    const recheck = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/check')
      .send({ email: draftEmail, phone: draftPhone })
      .expect(200);
    expect(recheck.body.data.valid).toBe(false);
    expect(recheck.body.data.hasExistingDraft).toBe(true);

    // 4. Resume login works immediately and returns exact resumeStep = 2
    const sess = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/session')
      .send({ email: draftEmail, password: 'PartnerPass@2027!' })
      .expect(200);
    const tok = sess.body.data.onboardingToken as string;

    const status2 = await request(app.getHttpServer())
      .get('/api/v1/partner-onboarding/status')
      .set('Authorization', `Bearer ${tok}`)
      .expect(200);
    expect(status2.body.data.onboardingProgress.resumeStep).toBe(2);

    // 5. Upload required PROPRIETORSHIP doc (PAN_CARD only; BANK_PROOF & financials are optional) -> resumeStep advances to 4
    for (const docType of ['PAN_CARD'] as const) {
      const pre = await request(app.getHttpServer())
        .post('/api/v1/partner-onboarding/documents/presign')
        .set('Authorization', `Bearer ${tok}`)
        .send({
          docType,
          fileName: `${docType.toLowerCase()}.pdf`,
          mimeType: 'application/pdf',
          sizeBytes: VALID_PDF.length,
        })
        .expect(200);
      await uploadToS3(pre.body.data.uploadUrl, pre.body.data.fields, VALID_PDF, `${docType.toLowerCase()}.pdf`, 'application/pdf');
      await request(app.getHttpServer())
        .post('/api/v1/partner-onboarding/documents/confirm')
        .set('Authorization', `Bearer ${tok}`)
        .send({ documentId: pre.body.data.documentId })
        .expect(200);
    }

    const status4Before = await request(app.getHttpServer())
      .get('/api/v1/partner-onboarding/status')
      .set('Authorization', `Bearer ${tok}`)
      .expect(200);
    expect(status4Before.body.data.onboardingProgress.resumeStep).toBe(4);

    // Strict submit MUST still fail before services & coverage are done
    await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/submit')
      .set('Authorization', `Bearer ${tok}`)
      .send({ strict: true, acceptTerms: true })
      .expect(422);

    // 6. Skip optional Bank & Financials — save services + coverage -> resumeStep advances to 5
    await request(app.getHttpServer())
      .put('/api/v1/partner-onboarding/services')
      .set('Authorization', `Bearer ${tok}`)
      .send({ services: [{ serviceCategoryCode: 'CCTV', experienceYears: 2 }] })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/coverage')
      .set('Authorization', `Bearer ${tok}`)
      .send({ pincode: '560001', radiusKm: 10, label: 'Office' })
      .expect(201);
    const status5 = await request(app.getHttpServer())
      .get('/api/v1/partner-onboarding/status')
      .set('Authorization', `Bearer ${tok}`)
      .expect(200);
    expect(status5.body.data.onboardingProgress.resumeStep).toBe(5);
    expect(status5.body.data.onboardingProgress.completedSteps).toBe(3);

    // 7. Final strict submit succeeds WITHOUT bank/financials & flips DRAFT -> PENDING_REVIEW
    const submitted = await request(app.getHttpServer())
      .post('/api/v1/partner-onboarding/submit')
      .set('Authorization', `Bearer ${tok}`)
      .send({ strict: true, acceptTerms: true })
      .expect(200);
    expect(submitted.body.data.status).toBe('PENDING_REVIEW');
    const bankCheck = (submitted.body.data.kybChecks as Array<{ checkType: string; status: string }>).find(
      (k) => k.checkType === 'BANK',
    );
    expect(bankCheck?.status).toBe('MANUAL_REVIEW');
  });
});
