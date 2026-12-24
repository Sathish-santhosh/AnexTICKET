import { strongPasswordSchema } from '@anexticket/shared';
import { generateTempPassword, TEMP_PASSWORD_TTL_DAYS, tempPasswordExpiry } from '../../common/crypto/temp-password';
import { buildEngineerOnboardingEmail, engineerOnboardingUrl } from './engineer-onboarding-email';

describe('temporary password', () => {
  it('always meets the strong-password rules and avoids look-alike characters', () => {
    for (let i = 0; i < 300; i += 1) {
      const pw = generateTempPassword();
      expect(pw).toHaveLength(12);
      expect(strongPasswordSchema.safeParse(pw).success).toBe(true);
      expect(pw).not.toMatch(/[0O1lI]/);
    }
  });

  it('is unique across calls', () => {
    const set = new Set(Array.from({ length: 200 }, () => generateTempPassword()));
    expect(set.size).toBe(200);
  });

  it('expires after the configured number of days', () => {
    const from = new Date('2026-12-24T00:00:00Z');
    expect(tempPasswordExpiry(from).getTime() - from.getTime()).toBe(TEMP_PASSWORD_TTL_DAYS * 24 * 60 * 60 * 1000);
  });
});

describe('engineer onboarding email', () => {
  const input = {
    engineerName: 'Rohan <K>',
    partnerName: 'Murugan & Sons',
    anexEngineerId: 'AXE-12345',
    email: 'rohan.k+field@example.com',
    phone: '+919812345678',
    tempPassword: 'Ab3$xyZ9qwPk',
    expiresAt: new Date('2026-12-31T10:00:00Z'),
    portalBaseUrl: 'https://portal.example.com/',
    supportEmail: 'support@example.com',
    supportPhone: '+91 80 4000 0000',
  };

  it('builds the onboarding link with the login prefilled and encoded', () => {
    expect(engineerOnboardingUrl('https://portal.example.com/', 'a+b@example.com')).toBe(
      'https://portal.example.com/engineer/welcome?login=a%2Bb%40example.com',
    );
  });

  it('carries the credentials, the button link and escapes HTML', () => {
    const mail = buildEngineerOnboardingEmail(input);
    expect(mail.subject).toContain('AXE-12345');
    expect(mail.onboardingUrl).toBe('https://portal.example.com/engineer/welcome?login=rohan.k%2Bfield%40example.com');
    expect(mail.htmlContent).toContain(mail.onboardingUrl.replace(/&/g, '&amp;'));
    expect(mail.htmlContent).toContain('Ab3$xyZ9qwPk');
    expect(mail.htmlContent).toContain('Rohan &lt;K&gt;');
    expect(mail.htmlContent).not.toContain('Rohan <K>');
    expect(mail.htmlContent).toContain('Murugan &amp; Sons');
    expect(mail.textContent).toContain('Ab3$xyZ9qwPk');
    expect(mail.textContent).toContain(mail.onboardingUrl);
  });
});
