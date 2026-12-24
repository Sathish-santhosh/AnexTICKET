/**
 * Welcome email for a field engineer a partner has just added: login ID, temporary password
 * and the "Start onboarding" link. The link is an https URL on the portal host, so a phone
 * with the AnexSECURE engineer app installed (Android App Links / iOS Universal Links) opens
 * the app; any other device opens the portal sign-in page.
 */

export interface EngineerOnboardingEmailInput {
  engineerName: string;
  partnerName: string;
  anexEngineerId: string;
  email: string;
  phone: string;
  tempPassword: string;
  expiresAt: Date;
  portalBaseUrl: string;
  supportEmail: string;
  supportPhone: string;
}

export interface BuiltEmail {
  subject: string;
  htmlContent: string;
  textContent: string;
  onboardingUrl: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function engineerOnboardingUrl(portalBaseUrl: string, email: string): string {
  const base = portalBaseUrl.replace(/\/+$/, '');
  return `${base}/engineer/welcome?login=${encodeURIComponent(email)}`;
}

function formatIst(d: Date): string {
  return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
}

export function buildEngineerOnboardingEmail(p: EngineerOnboardingEmailInput): BuiltEmail {
  const onboardingUrl = engineerOnboardingUrl(p.portalBaseUrl, p.email);
  const expires = `${formatIst(p.expiresAt)} IST`;
  const subject = `Welcome to AnexSECURE: your engineer login (${p.anexEngineerId})`;
  const e = escapeHtml;

  const row = (label: string, value: string, mono = false) => `
              <tr>
                <td style="padding:10px 14px;border-bottom:1px solid #eceef6;font-size:12px;color:#5b5f86;width:42%;">${e(label)}</td>
                <td style="padding:10px 14px;border-bottom:1px solid #eceef6;font-size:14px;font-weight:700;color:#0b0d3a;${mono ? "font-family:'SFMono-Regular',Consolas,'Liberation Mono',monospace;letter-spacing:0.5px;" : ''}">${e(value)}</td>
              </tr>`;

  const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${e(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f5fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0b0d3a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f5fa" style="background-color:#f4f5fa;padding:16px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e6e8f2;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="padding:0;font-size:0;line-height:0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="70%" height="4" bgcolor="#000066" style="background-color:#000066;height:4px;">&nbsp;</td>
                  <td width="30%" height="4" bgcolor="#e31e27" style="background-color:#e31e27;height:4px;">&nbsp;</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 28px 8px;">
              <div style="font-size:12px;font-weight:800;letter-spacing:1.2px;color:#e31e27;text-transform:uppercase;">AnexSECURE field engineer</div>
              <h1 style="margin:8px 0 0;font-size:22px;line-height:1.3;color:#000066;">Welcome, ${e(p.engineerName)}</h1>
              <p style="margin:10px 0 0;font-size:14px;line-height:1.6;color:#3a3e66;">
                <strong>${e(p.partnerName)}</strong> has added you as a field engineer on AnexSECURE.
                Use the details below to sign in for the first time.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e6e8f2;border-radius:10px;border-collapse:separate;overflow:hidden;">
                ${row('Engineer ID', p.anexEngineerId, true)}
                ${row('Login ID (email)', p.email)}
                ${row('Or sign in with mobile', p.phone)}
                ${row('Temporary password', p.tempPassword, true)}
                ${row('Temporary password expires', expires)}
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:24px 28px 8px;">
              <a href="${e(onboardingUrl)}" style="display:inline-block;background-color:#000066;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 30px;border-radius:10px;">Start onboarding</a>
              <div style="margin-top:10px;font-size:12px;color:#5b5f86;">Opens the AnexSECURE app if it is installed on your phone, otherwise the sign-in page.</div>
            </td>
          </tr>
          <tr>
            <td style="padding:12px 28px 4px;">
              <div style="font-size:13px;font-weight:800;color:#000066;">What happens next</div>
              <ol style="margin:8px 0 0;padding-left:18px;font-size:13px;line-height:1.7;color:#3a3e66;">
                <li>Tap <strong>Start onboarding</strong>.</li>
                <li>Sign in with your email (or mobile) and the temporary password above.</li>
                <li>Set your own password. The temporary password stops working after that.</li>
                <li>AnexSECURE verifies your documents before jobs are assigned to you.</li>
              </ol>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px 24px;">
              <div style="background-color:#fff5f5;border:1px solid #f7d4d6;border-radius:10px;padding:12px 14px;font-size:12px;line-height:1.6;color:#7a1d22;">
                Keep this password private. AnexSECURE and ${e(p.partnerName)} will never ask you for it.
                If the button does not work, open this link: <a href="${e(onboardingUrl)}" style="color:#000066;word-break:break-all;">${e(onboardingUrl)}</a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:14px 28px;background-color:#f8f9fc;border-top:1px solid #eceef6;font-size:11px;color:#7a7ea3;">
              Need help? ${e(p.supportEmail)} · ${e(p.supportPhone)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textContent = [
    `Welcome, ${p.engineerName}`,
    '',
    `${p.partnerName} has added you as a field engineer on AnexSECURE.`,
    '',
    `Engineer ID: ${p.anexEngineerId}`,
    `Login ID (email): ${p.email}`,
    `Or sign in with mobile: ${p.phone}`,
    `Temporary password: ${p.tempPassword}`,
    `Temporary password expires: ${expires}`,
    '',
    `Start onboarding: ${onboardingUrl}`,
    '(Opens the AnexSECURE app if it is installed on your phone, otherwise the sign-in page.)',
    '',
    'What happens next:',
    '1. Open the link above.',
    '2. Sign in with your email (or mobile) and the temporary password.',
    '3. Set your own password. The temporary password stops working after that.',
    '4. AnexSECURE verifies your documents before jobs are assigned to you.',
    '',
    `Keep this password private. AnexSECURE and ${p.partnerName} will never ask you for it.`,
    `Need help? ${p.supportEmail} · ${p.supportPhone}`,
  ].join('\n');

  return { subject, htmlContent, textContent, onboardingUrl };
}
