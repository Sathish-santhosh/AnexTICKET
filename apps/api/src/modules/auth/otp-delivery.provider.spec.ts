import { resetEnvCacheForTests } from '../../config/env.config';
import { AppException } from '../../common/exceptions/app-exception';
import { Msg91OtpProvider } from './otp-delivery.provider';

describe('Msg91OtpProvider', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    resetEnvCacheForTests();
    process.env = {
      ...originalEnv,
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://user:pass@localhost:5434/test',
      OTP_HMAC_PEPPER: 'a'.repeat(32),
      CSRF_SECRET: 'b'.repeat(32),
      INTERNAL_SERVICE_JWT_SECRET: 'c'.repeat(32),
      DATA_ENCRYPTION_KEY: 'd'.repeat(32),
      OTP_PROVIDER: 'msg91',
      MSG91_BASE_URL: 'https://control.msg91.com/api/v5',
      MSG91_AUTH_KEY: 'test-msg91-authkey',
      MSG91_TEMPLATE_ID_OTP: 'tmpl_otp_123',
      MSG91_OTP_EXPIRY_MINUTES: '5',
    };
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = originalEnv;
    resetEnvCacheForTests();
  });

  it('sends login OTP to MSG91 v5 endpoint with authkey header and query params', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ type: 'success', request_id: 'req-42' }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const provider = new Msg91OtpProvider();
    await provider.deliverLoginOtp('+919876543210', '654321');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [urlStr, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const url = new URL(urlStr);
    expect(url.origin + url.pathname).toBe('https://control.msg91.com/api/v5/otp');
    expect(url.searchParams.get('template_id')).toBe('tmpl_otp_123');
    expect(url.searchParams.get('mobile')).toBe('919876543210');
    expect(url.searchParams.get('otp')).toBe('654321');
    expect(url.searchParams.get('otp_length')).toBe('6');
    expect(url.searchParams.get('otp_expiry')).toBe('5');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authkey).toBe('test-msg91-authkey');
  });

  it('throws SMS_PROVIDER_NOT_CONFIGURED when MSG91 credentials are missing', async () => {
    process.env.MSG91_AUTH_KEY = '';
    resetEnvCacheForTests();

    const provider = new Msg91OtpProvider();
    await expect(provider.deliverLoginOtp('+919876543210', '123456')).rejects.toThrow(AppException);
  });

  it('throws SMS_DELIVERY_FAILED when MSG91 returns error payload', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ type: 'error', message: 'Invalid template id' }),
    }) as unknown as typeof fetch;

    const provider = new Msg91OtpProvider();
    await expect(provider.deliverLoginOtp('+919876543210', '123456')).rejects.toMatchObject({
      code: 'SMS_DELIVERY_FAILED',
    });
  });

  it('uses MSG91_TEMPLATE_ID_RESET fallback for phone password reset OTP', async () => {
    process.env.MSG91_TEMPLATE_ID_RESET = 'tmpl_reset_999';
    resetEnvCacheForTests();

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ type: 'success', request_id: 'req-reset-1' }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const provider = new Msg91OtpProvider();
    await provider.deliverPasswordResetCode('+14155550199', '998877', 'phone');

    const [urlStr] = fetchMock.mock.calls[0] as [string];
    const url = new URL(urlStr);
    expect(url.searchParams.get('template_id')).toBe('tmpl_reset_999');
    expect(url.searchParams.get('mobile')).toBe('14155550199');
    expect(url.searchParams.get('otp_expiry')).toBe('10');
  });
});
