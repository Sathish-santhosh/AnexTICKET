import { resetEnvCacheForTests } from '../../config/env.config';
import { BrevoEmailService } from './brevo-email.service';

describe('BrevoEmailService', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    resetEnvCacheForTests();
    process.env = {
      ...originalEnv,
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://user:pass@localhost:5434/test',
      OTP_HMAC_PEPPER: 'a'.repeat(32),
      CSRF_SECRET: 'b'.repeat(32),
      INTERNAL_SERVICE_JWT_SECRET: 'c'.repeat(32),
      DATA_ENCRYPTION_KEY: 'd'.repeat(32),
      BREVO_API_KEY: 'xkeysib-test-key',
      EMAIL_SENDER_NAME: 'AnexSecure Support',
      EMAIL_SENDER_EMAIL: 'sender@brevosend.example',
      ADMIN_NOTIFY_EMAIL: 'admin@anexgate.com',
      NEXT_PUBLIC_ADMIN_URL: 'https://admin.anexticket.example',
    };
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = originalEnv;
    resetEnvCacheForTests();
  });

  it('sends escaped HTML partner signup notification to Brevo REST API', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 201, text: async () => '{}' });
    global.fetch = fetchMock as unknown as typeof fetch;

    const svc = new BrevoEmailService();
    const res = await svc.sendPartnerSignupAdminNotification({
      partnerId: '11111111-2222-3333-4444-555555555555',
      companyName: 'Apex <Script> Pvt Ltd',
      entityType: 'PVT_LTD',
      contactName: 'Rohan & Team',
      contactEmail: 'rohan@apex.in',
      contactPhone: '+919876543210',
      gstin: '33AAACA1234A1Z5',
      pan: 'AAACA1234A',
      addressLine: '42 Mount Road',
      city: 'Chennai',
      state: 'Tamil Nadu',
      pincode: '600032',
      teamSize: 4,
      serviceCategories: ['CCTV'],
      documents: [{ docType: 'PAN_CARD', originalName: 'pan.pdf', scanStatus: 'CLEAN' }],
    });

    expect(res).toEqual({ sent: true, provider: 'brevo' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((init.headers as Record<string, string>)['api-key']).toBe('xkeysib-test-key');
    const body = JSON.parse(String(init.body)) as {
      sender: { name: string; email: string };
      to: Array<{ email: string }>;
      replyTo: { email: string; name: string };
      htmlContent: string;
      subject: string;
    };
    expect(body.sender).toEqual({ name: 'AnexSecure Support', email: 'sender@brevosend.example' });
    expect(body.to).toEqual([{ email: 'admin@anexgate.com' }]);
    expect(body.replyTo).toEqual({ email: 'rohan@apex.in', name: 'Rohan & Team' });
    expect(body.htmlContent).not.toContain('<Script>');
    expect(body.htmlContent).toContain('Apex &lt;Script&gt; Pvt Ltd');
    expect(body.htmlContent).toContain('https://admin.anexticket.example/partners/11111111-2222-3333-4444-555555555555');
  });

  it('skips sending emails in test environment', async () => {
    process.env.NODE_ENV = 'test';
    resetEnvCacheForTests();
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    const svc = new BrevoEmailService();
    const res = await svc.sendPartnerSignupAdminNotification({
      partnerId: '11111111-2222-3333-4444-555555555555',
      companyName: 'Test Co',
      entityType: 'PVT_LTD',
      contactName: 'Tester',
      contactEmail: 't@example.com',
      contactPhone: '+919876543210',
      addressLine: '1 Road',
      city: 'Chennai',
      state: 'Tamil Nadu',
      pincode: '600001',
      teamSize: 1,
      serviceCategories: ['CCTV'],
    });

    expect(res.sent).toBe(false);
    expect(res.provider).toBe('skipped');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends partner approved email with Partner Desk onboarding login button', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 201, text: async () => '{}' });
    global.fetch = fetchMock as unknown as typeof fetch;

    const svc = new BrevoEmailService();
    const res = await svc.sendPartnerApprovedEmail({
      partnerId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      companyName: 'Apex & Co',
      contactName: 'Sathish <Owner>',
      contactEmail: 'owner@apex.in',
      tier: 'B',
      maxOpenTickets: 15,
      maxRadiusKm: 25,
    });

    expect(res).toEqual({ sent: true, provider: 'brevo' });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as {
      to: Array<{ email: string }>;
      subject: string;
      htmlContent: string;
      textContent: string;
    };
    expect(body.to).toEqual([{ email: 'owner@apex.in' }]);
    expect(body.subject).toContain('Partner Account Approved: Apex & Co');
    expect(body.htmlContent).toContain('Sathish &lt;Owner&gt;');
    expect(body.htmlContent).toContain('https://admin.anexticket.example/?tab=PARTNER&amp;next=%2Fpartner');
    expect(body.htmlContent).toContain('Complete Onboarding &amp; Sign In');
  });

  it('sends 6-digit password reset OTP email via Brevo', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 201, text: async () => '{}' });
    global.fetch = fetchMock as unknown as typeof fetch;

    const svc = new BrevoEmailService();
    const res = await svc.sendPasswordResetOtpEmail({
      toEmail: 'partner@apex.in',
      recipientName: 'Sathish',
      code: '482910',
      expiresMinutes: 10,
      portalLabel: 'AnexTicket Partner Desk',
    });

    expect(res).toEqual({ sent: true, provider: 'brevo' });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as { to: Array<{ email: string }>; subject: string; htmlContent: string };
    expect(body.to).toEqual([{ email: 'partner@apex.in' }]);
    expect(body.subject).toContain('482910');
    expect(body.htmlContent).toContain('482910');
    expect(body.htmlContent).toContain('10 minutes');
  });
});
