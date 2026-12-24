import { Injectable, Logger } from '@nestjs/common';
import { loadEnv } from '../../config/env.config';
import { sendSmtpMail } from '../auth/otp-delivery.provider';

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const BREVO_TIMEOUT_MS = 15_000;

/** A file sent with an email (Brevo: base64 `attachment`; SMTP: nodemailer attachment). */
export interface EmailAttachment {
  name: string;
  content: Buffer;
  contentType?: string;
}

export interface SendEmailResult {
  sent: boolean;
  provider: 'brevo' | 'smtp' | 'skipped';
  error?: string;
}

export interface PartnerApprovedEmailPayload {
  partnerId: string;
  companyName: string;
  contactName: string;
  contactEmail: string;
  tier: string;
  maxOpenTickets: number;
  maxRadiusKm: number;
  /** Authorized Service Partner certificate attached to the email, when issued. */
  certificateNo?: string;
}

export interface PartnerSignupAdminEmailPayload {
  partnerId: string;
  companyName: string;
  tradeName?: string | null;
  entityType: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  gstin?: string | null;
  pan?: string | null;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
  teamSize: number;
  serviceCategories: string[];
  coverages?: Array<{ pincode: string; radiusKm: number; label?: string | null }>;
  documents?: Array<{ docType: string; originalName: string; scanStatus: string }>;
  financialSummary?: {
    bankName: string;
    accountLast4: string;
    ifscPrefix: string;
    turnoverBand: string;
    financialYear: string;
  } | null;
  kybChecks?: Array<{ checkType: string; status: string }>;
  isResubmission?: boolean;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseRecipientList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));
}

@Injectable()
export class BrevoEmailService {
  private readonly logger = new Logger(BrevoEmailService.name);

  async sendEmail(params: {
    to: string[];
    subject: string;
    htmlContent: string;
    textContent: string;
    replyTo?: { email: string; name?: string };
    attachments?: EmailAttachment[];
  }): Promise<SendEmailResult> {
    const env = loadEnv();
    const recipients = [...new Set(params.to.map((e) => e.trim()).filter((e) => e.includes('@')))];
    if (recipients.length === 0) {
      this.logger.warn(`Email skipped ("${params.subject}"): no recipient email configured`);
      return { sent: false, provider: 'skipped', error: 'No recipient email configured' };
    }

    if (env.NODE_ENV === 'test') {
      return { sent: false, provider: 'skipped', error: 'Test environment' };
    }

    const brevoKey = env.BREVO_API_KEY?.trim();
    const senderName = env.EMAIL_SENDER_NAME?.trim() || 'AnexSecure Support';
    const senderEmail = env.EMAIL_SENDER_EMAIL?.trim() || env.SMTP_FROM || 'no-reply@anexticket.local';

    if (brevoKey) {
      const deliverable = recipients.filter((email) => !email.endsWith('.local') && !email.endsWith('.test'));
      if (deliverable.length === 0) {
        this.logger.warn(`Brevo email skipped ("${params.subject}"): only local/test recipients provided`);
        return { sent: false, provider: 'skipped', error: 'No routable external recipient configured' };
      }

      try {
        const res = await fetch(BREVO_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'api-key': brevoKey,
          },
          body: JSON.stringify({
            sender: { name: senderName, email: senderEmail },
            to: deliverable.map((email) => ({ email })),
            subject: params.subject,
            htmlContent: params.htmlContent,
            textContent: params.textContent,
            ...(params.attachments?.length
              ? { attachment: params.attachments.map((a) => ({ name: a.name, content: a.content.toString('base64') })) }
              : {}),
            ...(params.replyTo?.email
              ? {
                  replyTo: {
                    email: params.replyTo.email,
                    name: params.replyTo.name || params.replyTo.email,
                  },
                }
              : {}),
          }),
          signal: AbortSignal.timeout(BREVO_TIMEOUT_MS),
        });

        if (res.ok) {
          this.logger.log(`Brevo email sent ("${params.subject}") to ${deliverable.join(', ')}`);
          return { sent: true, provider: 'brevo' };
        }

        const errText = await res.text().catch(() => '');
        this.logger.error(`Brevo API error ${res.status}: ${errText.slice(0, 300)}`);
        return { sent: false, provider: 'brevo', error: `Brevo HTTP ${res.status}` };
      } catch (err) {
        const msg = (err as Error).message.slice(0, 200);
        this.logger.error(`Brevo API request failed: ${msg}`);
        return { sent: false, provider: 'brevo', error: msg };
      }
    }

    // Local dev fallback via SMTP / Mailpit when BREVO_API_KEY is not set
    try {
      await sendSmtpMail({
        to: recipients.join(', '),
        subject: params.subject,
        text: params.textContent,
        html: params.htmlContent,
        attachments: params.attachments?.map((a) => ({ filename: a.name, content: a.content, contentType: a.contentType })),
        strict: false,
      });
      return { sent: true, provider: 'smtp' };
    } catch (err) {
      return { sent: false, provider: 'smtp', error: (err as Error).message.slice(0, 200) };
    }
  }

  async sendPartnerSignupAdminNotification(
    payload: PartnerSignupAdminEmailPayload,
  ): Promise<SendEmailResult> {
    const env = loadEnv();
    const recipients = parseRecipientList(env.ADMIN_NOTIFY_EMAIL);
    const adminBase = (env.NEXT_PUBLIC_ADMIN_URL || 'http://localhost:3001').replace(/\/+$/, '');
    const dossierUrl = `${adminBase}/partners/${encodeURIComponent(payload.partnerId)}`;
    const refId = payload.partnerId.slice(0, 12).toUpperCase();
    const eventLabel = payload.isResubmission
      ? 'Partner Application Resubmitted'
      : 'New Partner Signup Request';

    const subject = `${eventLabel}: ${payload.companyName} (${payload.contactName})`;

    const badgeColors = (status: string) => {
      const upper = status.toUpperCase();
      if (upper === 'PASSED' || upper === 'CLEAN' || upper === 'APPROVED') {
        return { bg: '#e4f7f6', color: '#167a75', border: '#b8e8e5' };
      }
      if (upper === 'FAILED' || upper === 'QUARANTINED' || upper === 'REJECTED') {
        return { bg: '#fdecec', color: '#c4141d', border: '#f8c4c7' };
      }
      return { bg: '#fff0e5', color: '#b84a00', border: '#ffd5b8' };
    };

    const pillHtml = (text: string, bg: string, color: string, border: string) =>
      `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background-color:${bg};border:1px solid ${border};color:${color};font-size:10px;font-weight:700;letter-spacing:0.03em;text-transform:uppercase;white-space:nowrap;">${escapeHtml(text)}</span>`;

    const cellPair = (
      label: string,
      value: string,
      borderRight = false,
      alt = false,
    ) => `
      <td width="16%" bgcolor="${alt ? '#f7f8fc' : '#ffffff'}" style="background-color:${alt ? '#f7f8fc' : '#ffffff'};padding:7px 10px;border-bottom:1px solid #e6e8f2;font-size:11px;color:#5d6286;font-weight:700;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td>
      <td width="34%" bgcolor="${alt ? '#f7f8fc' : '#ffffff'}" style="background-color:${alt ? '#f7f8fc' : '#ffffff'};padding:7px 10px;border-bottom:1px solid #e6e8f2;${borderRight ? 'border-right:1px solid #e6e8f2;' : ''}font-size:12px;color:#0b0d3a;font-weight:500;vertical-align:top;line-height:1.35;">${value}</td>`;

    const pairedRows: Array<[[string, string], [string, string]]> = [
      [
        ['Company', `<strong style="color:#000066;">${escapeHtml(payload.companyName)}</strong>${payload.tradeName ? `<span style="color:#6a6f8f;font-size:11px;"> (${escapeHtml(payload.tradeName)})</span>` : ''}`],
        ['Entity Type', escapeHtml(payload.entityType.replace(/_/g, ' '))],
      ],
      [
        ['Contact', `<strong>${escapeHtml(payload.contactName)}</strong>`],
        ['Mobile', `<a href="tel:${escapeHtml(payload.contactPhone)}" style="color:#0b0d3a;text-decoration:none;font-family:Consolas,Monaco,monospace;">${escapeHtml(payload.contactPhone)}</a>`],
      ],
      [
        ['Email', `<a href="mailto:${escapeHtml(payload.contactEmail)}" style="color:#0000b8;text-decoration:none;font-weight:600;word-break:break-all;">${escapeHtml(payload.contactEmail)}</a>`],
        ['Product Lines', `<strong style="color:#000066;">${escapeHtml(payload.serviceCategories.join(', '))}</strong>`],
      ],
      [
        [
          'GSTIN',
          payload.gstin
            ? `<span style="font-family:Consolas,Monaco,monospace;font-weight:600;">${escapeHtml(payload.gstin)}</span>`
            : '<span style="color:#6a6f8f;">Not provided</span>',
        ],
        [
          'PAN',
          payload.pan
            ? `<span style="font-family:Consolas,Monaco,monospace;font-weight:600;">${escapeHtml(payload.pan)}</span>`
            : '<span style="color:#6a6f8f;">Not provided</span>',
        ],
      ],
      [
        [
          'Coverage',
          payload.coverages && payload.coverages.length > 0
            ? payload.coverages
                .map(
                  (c) =>
                    `${escapeHtml(c.pincode)}${c.label ? ` (${escapeHtml(c.label)})` : ''} · <strong>${c.radiusKm}km</strong>`,
                )
                .join(', ')
            : '<span style="color:#6a6f8f;">Not added</span>',
        ],
        [
          'Financials',
          payload.financialSummary
            ? `${escapeHtml(payload.financialSummary.bankName)} · <span style="font-family:Consolas,Monaco,monospace;">••••${escapeHtml(payload.financialSummary.accountLast4)}</span> · ${escapeHtml(payload.financialSummary.turnoverBand.replace(/_/g, ' '))}`
            : '<span style="color:#6a6f8f;">Skipped (optional)</span>',
        ],
      ],
    ];

    const docsTableRows =
      payload.documents && payload.documents.length > 0
        ? payload.documents
            .map((d, idx) => {
              const tone = badgeColors(d.scanStatus);
              const bg = idx % 2 === 1 ? '#f7f8fc' : '#ffffff';
              return `
                <tr bgcolor="${bg}" style="background-color:${bg};">
                  <td style="padding:7px 10px;border-bottom:1px solid #e6e8f2;font-size:11px;color:#0b0d3a;font-weight:700;vertical-align:middle;">
                    ${escapeHtml(d.docType.replace(/_/g, ' '))}
                    <span style="display:block;margin-top:1px;font-size:10px;color:#6a6f8f;font-weight:400;word-break:break-all;">${escapeHtml(d.originalName)}</span>
                  </td>
                  <td align="right" style="padding:7px 10px;border-bottom:1px solid #e6e8f2;vertical-align:middle;width:78px;">
                    ${pillHtml(d.scanStatus, tone.bg, tone.color, tone.border)}
                  </td>
                </tr>`;
            })
            .join('')
        : `<tr><td style="padding:10px;font-size:11px;color:#6a6f8f;">No documents attached yet.</td></tr>`;

    const kybListRows =
      payload.kybChecks && payload.kybChecks.length > 0
        ? payload.kybChecks
            .map((k, idx) => {
              const tone = badgeColors(k.status);
              const bg = idx % 2 === 1 ? '#f7f8fc' : '#ffffff';
              return `
                <tr bgcolor="${bg}" style="background-color:${bg};">
                  <td style="padding:7px 10px;border-bottom:1px solid #e6e8f2;font-size:11px;font-weight:700;color:#0b0d3a;">${escapeHtml(k.checkType)}</td>
                  <td align="right" style="padding:7px 10px;border-bottom:1px solid #e6e8f2;">${pillHtml(k.status.replace(/_/g, ' '), tone.bg, tone.color, tone.border)}</td>
                </tr>`;
            })
            .join('')
        : `<tr><td style="padding:10px;font-size:11px;color:#6a6f8f;">Pending manual verification</td></tr>`;

    const coverageText =
      payload.coverages && payload.coverages.length > 0
        ? payload.coverages
            .map((c) => `${c.pincode}${c.label ? ` (${c.label})` : ''} — ${c.radiusKm} km`)
            .join(', ')
        : 'Not added yet';

    const kybText =
      payload.kybChecks && payload.kybChecks.length > 0
        ? payload.kybChecks.map((k) => `${k.checkType}: ${k.status}`).join(' | ')
        : 'Pending review';

    const financialText = payload.financialSummary
      ? `${payload.financialSummary.bankName} (••••${payload.financialSummary.accountLast4}, IFSC ${payload.financialSummary.ifscPrefix}••••) · ${payload.financialSummary.turnoverBand.replace(/_/g, ' ')} · FY ${payload.financialSummary.financialYear}`
      : 'Skipped (optional)';

    const docsCount = payload.documents?.length ?? 0;
    const zonesCount = payload.coverages?.length ?? 0;
    const headerSubtitle = [payload.companyName, [payload.city, payload.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ');

    // Wide, compact table layout (880px max) with solid bgcolor attributes so Zoho Mail,
    // Outlook, Gmail & Apple Mail render the exact AnexTicket 60/30/10 Navy-Red-Teal theme.
    const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f5fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0b0d3a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f5fa" style="background-color:#f4f5fa;padding:16px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="880" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:880px;background-color:#ffffff;border:1px solid #e6e8f2;border-radius:14px;overflow:hidden;">

          <!-- 60 / 30 / 10 Brand Stripe: Navy · Red · Teal -->
          <tr>
            <td style="padding:0;font-size:0;line-height:0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="60%" height="4" bgcolor="#000066" style="background-color:#000066;height:4px;font-size:0;line-height:0;">&nbsp;</td>
                  <td width="30%" height="4" bgcolor="#e31e27" style="background-color:#e31e27;height:4px;font-size:0;line-height:0;">&nbsp;</td>
                  <td width="10%" height="4" bgcolor="#1eaaa3" style="background-color:#1eaaa3;height:4px;font-size:0;line-height:0;">&nbsp;</td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Compact Solid Navy Header -->
          <tr>
            <td bgcolor="#000066" style="background-color:#000066;padding:15px 22px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td width="32" height="32" align="center" valign="middle" bgcolor="#e31e27" style="width:32px;height:32px;background-color:#e31e27;border-radius:8px;color:#ffffff;font-size:12px;font-weight:800;">AT</td>
                        <td style="padding-left:10px;vertical-align:middle;">
                          <div style="font-size:17px;font-weight:800;color:#ffffff;line-height:1.15;">${escapeHtml(eventLabel)}</div>
                          <div style="font-size:11px;color:#ddddfd;margin-top:2px;">
                            AnexTicket &nbsp;·&nbsp; Ref: <span style="font-family:Consolas,Monaco,monospace;font-weight:700;color:#ffffff;">${escapeHtml(refId)}</span> &nbsp;·&nbsp; ${escapeHtml(headerSubtitle)}
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" style="vertical-align:middle;white-space:nowrap;">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#fff0e5;color:#b84a00;font-size:10px;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;">
                      ${payload.isResubmission ? 'RESUBMITTED' : 'PENDING REVIEW'}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Compact Body -->
          <tr>
            <td bgcolor="#ffffff" style="padding:16px 22px 18px 22px;background-color:#ffffff;">

              <!-- Lead + 4 Inline KPI Chips -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:14px;">
                <tr>
                  <td style="vertical-align:middle;padding-right:12px;font-size:13px;line-height:1.4;color:#0b0d3a;">
                    <strong style="color:#000066;">${escapeHtml(payload.contactName)}</strong> from <strong style="color:#000066;">${escapeHtml(payload.companyName)}</strong> submitted a partner signup request for verification.
                  </td>
                  <td align="right" style="vertical-align:middle;white-space:nowrap;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td bgcolor="#f7f8fc" style="background-color:#f7f8fc;border:1px solid #e6e8f2;border-radius:8px;padding:6px 10px;text-align:center;">
                          <div style="font-size:9px;font-weight:700;color:#6a6f8f;text-transform:uppercase;">Team</div>
                          <div style="font-size:13px;font-weight:800;color:#000066;">${payload.teamSize}</div>
                        </td>
                        <td width="6">&nbsp;</td>
                        <td bgcolor="#e4f7f6" style="background-color:#e4f7f6;border:1px solid #b8e8e5;border-radius:8px;padding:6px 10px;text-align:center;">
                          <div style="font-size:9px;font-weight:700;color:#167a75;text-transform:uppercase;">Docs</div>
                          <div style="font-size:13px;font-weight:800;color:#167a75;">${docsCount}</div>
                        </td>
                        <td width="6">&nbsp;</td>
                        <td bgcolor="#eeeefb" style="background-color:#eeeefb;border:1px solid #ddddfd;border-radius:8px;padding:6px 10px;text-align:center;">
                          <div style="font-size:9px;font-weight:700;color:#000066;text-transform:uppercase;">Zones</div>
                          <div style="font-size:13px;font-weight:800;color:#000066;">${zonesCount}</div>
                        </td>
                        <td width="6">&nbsp;</td>
                        <td bgcolor="#fdecec" style="background-color:#fdecec;border:1px solid #f8c4c7;border-radius:8px;padding:6px 10px;text-align:center;">
                          <div style="font-size:9px;font-weight:700;color:#c4141d;text-transform:uppercase;">Lines</div>
                          <div style="font-size:13px;font-weight:800;color:#c4141d;">${payload.serviceCategories.length}</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- 2-Column Company & Applicant Grid -->
              <div style="font-size:10px;font-weight:800;color:#000066;letter-spacing:0.06em;text-transform:uppercase;margin:0 0 6px 0;">
                Company &amp; Applicant Details
              </div>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e6e8f2;border-radius:10px;border-collapse:separate;border-spacing:0;overflow:hidden;margin-bottom:14px;">
                ${pairedRows.map(([left, right], idx) => `<tr>${cellPair(left[0], left[1], true, idx % 2 === 1)}${cellPair(right[0], right[1], false, idx % 2 === 1)}</tr>`).join('')}
                <tr bgcolor="#ffffff" style="background-color:#ffffff;">
                  <td width="16%" style="padding:7px 10px;font-size:11px;color:#5d6286;font-weight:700;vertical-align:top;white-space:nowrap;">Office Address</td>
                  <td colspan="3" style="padding:7px 10px;font-size:12px;color:#0b0d3a;font-weight:500;vertical-align:top;line-height:1.35;">${escapeHtml(`${payload.addressLine}, ${payload.city}, ${payload.state} - ${payload.pincode}`)}</td>
                </tr>
              </table>

              <!-- Side-by-Side: KYB Checks (Left) + Verified Documents (Right) -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:14px;">
                <tr>
                  <td width="40%" style="vertical-align:top;padding-right:8px;">
                    <div style="font-size:10px;font-weight:800;color:#000066;letter-spacing:0.06em;text-transform:uppercase;margin:0 0 6px 0;">
                      Automated KYB Checks
                    </div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e6e8f2;border-radius:10px;border-collapse:separate;border-spacing:0;overflow:hidden;">
                      ${kybListRows}
                    </table>
                  </td>
                  <td width="60%" style="vertical-align:top;padding-left:8px;">
                    <div style="font-size:10px;font-weight:800;color:#000066;letter-spacing:0.06em;text-transform:uppercase;margin:0 0 6px 0;">
                      Verified Documents (${docsCount})
                    </div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e6e8f2;border-radius:10px;border-collapse:separate;border-spacing:0;overflow:hidden;">
                      ${docsTableRows}
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Compact Footer Action Bar -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f7f8fc" style="background-color:#f7f8fc;border:1px solid #e6e8f2;border-radius:10px;">
                <tr>
                  <td style="padding:10px 14px;vertical-align:middle;font-size:11px;color:#5d6286;line-height:1.4;">
                    <strong style="color:#000066;">AnexTicket Operations</strong> · Sign in as Admin to review.<br/>
                    Reply directly to reach ${escapeHtml(payload.contactName)} (${escapeHtml(payload.contactEmail)}).
                  </td>
                  <td align="right" style="padding:10px 14px;vertical-align:middle;white-space:nowrap;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td bgcolor="#000066" style="background-color:#000066;border-radius:8px;">
                          <a href="${escapeHtml(dossierUrl)}" style="display:inline-block;padding:10px 18px;font-size:12px;font-weight:700;color:#ffffff;text-decoration:none;">
                            View Partner Profile &rarr;
                          </a>
                        </td>
                        <td width="8">&nbsp;</td>
                        <td bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid #000066;border-radius:8px;">
                          <a href="${escapeHtml(`mailto:${payload.contactEmail}?subject=${encodeURIComponent(`Re: AnexTicket Partner Application (${payload.companyName})`)}`)}" style="display:inline-block;padding:9px 14px;font-size:12px;font-weight:700;color:#000066;text-decoration:none;">
                            Reply
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const textContent = [
      `${eventLabel} (Ref: ${refId})`,
      '',
      `${payload.contactName} from ${payload.companyName} submitted a partner signup request.`,
      `Entity Type: ${payload.entityType.replace(/_/g, ' ')}`,
      `Email: ${payload.contactEmail}`,
      `Phone: ${payload.contactPhone}`,
      `GSTIN: ${payload.gstin || 'Not provided'}`,
      `PAN: ${payload.pan || 'Not provided'}`,
      `Address: ${payload.addressLine}, ${payload.city}, ${payload.state} - ${payload.pincode}`,
      `Team Size: ${payload.teamSize}`,
      `Product Lines: ${payload.serviceCategories.join(', ')}`,
      `Coverage: ${coverageText}`,
      `Bank & Financials: ${financialText}`,
      `KYB Checks: ${kybText}`,
      `Documents (${payload.documents?.length ?? 0}): ${
        payload.documents?.map((d) => `${d.docType} (${d.originalName}, ${d.scanStatus})`).join('; ') || 'None'
      }`,
      '',
      `View Partner Profile: ${dossierUrl}`,
    ].join('\n');

    return this.sendEmail({
      to: recipients,
      subject,
      htmlContent,
      textContent,
      replyTo: { email: payload.contactEmail, name: payload.contactName },
    });
  }

  async sendPartnerApprovedEmail(
    payload: PartnerApprovedEmailPayload,
    attachments?: EmailAttachment[],
  ): Promise<SendEmailResult> {
    const env = loadEnv();
    const adminBase = (env.NEXT_PUBLIC_ADMIN_URL || 'http://localhost:3001').replace(/\/+$/, '');
    const loginUrl = `${adminBase}/?tab=PARTNER&next=%2Fpartner`;
    const refId = payload.partnerId.slice(0, 12).toUpperCase();
    const subject = `Partner Account Approved: ${payload.companyName} — Welcome to AnexTicket`;

    const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f5fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0b0d3a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f5fa" style="background-color:#f4f5fa;padding:16px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="880" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:880px;background-color:#ffffff;border:1px solid #e6e8f2;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="padding:0;font-size:0;line-height:0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="60%" height="4" bgcolor="#000066" style="background-color:#000066;height:4px;font-size:0;line-height:0;">&nbsp;</td>
                  <td width="30%" height="4" bgcolor="#e31e27" style="background-color:#e31e27;height:4px;font-size:0;line-height:0;">&nbsp;</td>
                  <td width="10%" height="4" bgcolor="#1eaaa3" style="background-color:#1eaaa3;height:4px;font-size:0;line-height:0;">&nbsp;</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td bgcolor="#000066" style="background-color:#000066;padding:16px 22px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td width="32" height="32" align="center" valign="middle" bgcolor="#e31e27" style="width:32px;height:32px;background-color:#e31e27;border-radius:8px;color:#ffffff;font-size:12px;font-weight:800;">AT</td>
                        <td style="padding-left:10px;vertical-align:middle;">
                          <div style="font-size:18px;font-weight:800;color:#ffffff;line-height:1.15;">Your Partner Account Is Approved</div>
                          <div style="font-size:11px;color:#ddddfd;margin-top:2px;">
                            AnexTicket &nbsp;·&nbsp; Ref: <span style="font-family:Consolas,Monaco,monospace;font-weight:700;color:#ffffff;">${escapeHtml(refId)}</span> &nbsp;·&nbsp; ${escapeHtml(payload.companyName)}
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" style="vertical-align:middle;white-space:nowrap;">
                    <span style="display:inline-block;padding:4px 11px;border-radius:999px;background-color:#e4f7f6;color:#167a75;font-size:10px;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;">APPROVED</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td bgcolor="#ffffff" style="padding:18px 22px;background-color:#ffffff;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:14px;">
                <tr>
                  <td style="vertical-align:middle;padding-right:12px;font-size:13px;line-height:1.5;color:#0b0d3a;">
                    Hi <strong style="color:#000066;">${escapeHtml(payload.contactName)}</strong>, great news! Your organization <strong style="color:#000066;">${escapeHtml(payload.companyName)}</strong> has been verified and approved by <strong>AnexSECURE Operations</strong>. Your Partner Desk access is now active.
                  </td>
                  <td align="right" style="vertical-align:middle;white-space:nowrap;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td bgcolor="#eeeefb" style="background-color:#eeeefb;border:1px solid #ddddfd;border-radius:8px;padding:6px 10px;text-align:center;">
                          <div style="font-size:9px;font-weight:700;color:#000066;text-transform:uppercase;">Tier</div>
                          <div style="font-size:13px;font-weight:800;color:#000066;">Tier ${escapeHtml(payload.tier)}</div>
                        </td>
                        <td width="6">&nbsp;</td>
                        <td bgcolor="#f7f8fc" style="background-color:#f7f8fc;border:1px solid #e6e8f2;border-radius:8px;padding:6px 10px;text-align:center;">
                          <div style="font-size:9px;font-weight:700;color:#6a6f8f;text-transform:uppercase;">Capacity</div>
                          <div style="font-size:13px;font-weight:800;color:#000066;">${payload.maxOpenTickets}</div>
                        </td>
                        <td width="6">&nbsp;</td>
                        <td bgcolor="#e4f7f6" style="background-color:#e4f7f6;border:1px solid #b8e8e5;border-radius:8px;padding:6px 10px;text-align:center;">
                          <div style="font-size:9px;font-weight:700;color:#167a75;text-transform:uppercase;">Radius</div>
                          <div style="font-size:13px;font-weight:800;color:#167a75;">${payload.maxRadiusKm} km</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:14px;">
                <tr>
                  <td width="52%" style="vertical-align:top;padding-right:8px;">
                    <div style="font-size:10px;font-weight:800;color:#000066;letter-spacing:0.06em;text-transform:uppercase;margin:0 0 6px 0;">Account Summary</div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e6e8f2;border-radius:10px;border-collapse:separate;border-spacing:0;overflow:hidden;">
                      <tr bgcolor="#ffffff"><td style="padding:8px 10px;border-bottom:1px solid #e6e8f2;font-size:11px;color:#5d6286;font-weight:700;width:38%;">Company</td><td style="padding:8px 10px;border-bottom:1px solid #e6e8f2;font-size:12px;color:#000066;font-weight:700;">${escapeHtml(payload.companyName)}</td></tr>
                      <tr bgcolor="#f7f8fc"><td style="padding:8px 10px;border-bottom:1px solid #e6e8f2;font-size:11px;color:#5d6286;font-weight:700;">Login Email</td><td style="padding:8px 10px;border-bottom:1px solid #e6e8f2;font-size:12px;color:#0000b8;font-weight:600;">${escapeHtml(payload.contactEmail)}</td></tr>
                      <tr bgcolor="#ffffff"><td style="padding:8px 10px;border-bottom:1px solid #e6e8f2;font-size:11px;color:#5d6286;font-weight:700;">Assigned Tier</td><td style="padding:8px 10px;border-bottom:1px solid #e6e8f2;font-size:12px;color:#0b0d3a;">Tier ${escapeHtml(payload.tier)} · Max ${payload.maxOpenTickets} open tickets</td></tr>
                      <tr bgcolor="#f7f8fc"><td style="padding:8px 10px;${payload.certificateNo ? 'border-bottom:1px solid #e6e8f2;' : ''}font-size:11px;color:#5d6286;font-weight:700;">Status</td><td style="padding:8px 10px;${payload.certificateNo ? 'border-bottom:1px solid #e6e8f2;' : ''}font-size:12px;color:#167a75;font-weight:700;">ACTIVE &amp; READY</td></tr>${
                        payload.certificateNo
                          ? `
                      <tr bgcolor="#ffffff"><td style="padding:8px 10px;font-size:11px;color:#5d6286;font-weight:700;">Certificate</td><td style="padding:8px 10px;font-size:12px;color:#000066;font-weight:700;">${escapeHtml(payload.certificateNo)} · signed PDF attached</td></tr>`
                          : ''
                      }
                    </table>
                  </td>
                  <td width="48%" style="vertical-align:top;padding-left:8px;">
                    <div style="font-size:10px;font-weight:800;color:#000066;letter-spacing:0.06em;text-transform:uppercase;margin:0 0 6px 0;">Next Steps to Go Live</div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e6e8f2;border-radius:10px;border-collapse:separate;border-spacing:0;overflow:hidden;">
                      <tr bgcolor="#ffffff"><td style="padding:8px 12px;border-bottom:1px solid #e6e8f2;font-size:12px;color:#0b0d3a;"><strong style="color:#000066;">1. Sign in</strong> using your registered email &amp; password on the Partner Desk.</td></tr>
                      <tr bgcolor="#f7f8fc"><td style="padding:8px 12px;border-bottom:1px solid #e6e8f2;font-size:12px;color:#0b0d3a;"><strong style="color:#000066;">2. Onboard Field Engineers</strong> (phone, skills &amp; ID proof) from your dashboard.</td></tr>
                      <tr bgcolor="#ffffff"><td style="padding:8px 12px;font-size:12px;color:#0b0d3a;"><strong style="color:#000066;">3. Receive &amp; dispatch</strong> assigned AnexSECURE service tickets in your coverage zones.</td></tr>
                    </table>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f7f8fc" style="background-color:#f7f8fc;border:1px solid #e6e8f2;border-radius:10px;">
                <tr>
                  <td style="padding:12px 14px;vertical-align:middle;font-size:11px;color:#5d6286;line-height:1.4;">
                    <strong style="color:#000066;">Welcome to AnexTicket Operations</strong> (AnexSECURE / AnexGATE).<br/>
                    Use the button to sign in directly to your Partner Desk onboarding workspace.
                  </td>
                  <td align="right" style="padding:12px 14px;vertical-align:middle;white-space:nowrap;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td bgcolor="#17817c" style="background-color:#17817c;border-radius:8px;">
                          <a href="${escapeHtml(loginUrl)}" style="display:inline-block;padding:11px 20px;font-size:12px;font-weight:700;color:#ffffff;text-decoration:none;">
                            Complete Onboarding &amp; Sign In &rarr;
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const textContent = [
      `Your Partner Account Is Approved! (Ref: ${refId})`,
      '',
      `Hi ${payload.contactName},`,
      `Your organization ${payload.companyName} has been approved by AnexSECURE Operations.`,
      `Assigned Tier: Tier ${payload.tier} | Max Open Tickets: ${payload.maxOpenTickets} | Radius: ${payload.maxRadiusKm} km`,
      ...(payload.certificateNo
        ? [`Authorized Service Partner certificate: ${payload.certificateNo} (digitally signed PDF attached)`]
        : []),
      '',
      'Next steps:',
      '1. Sign in to the Partner Desk using your registered email and password.',
      '2. Add your Field Engineers (phone, skills, ID verification).',
      '3. Start accepting and dispatching service requests.',
      '',
      `Complete Onboarding & Sign In: ${loginUrl}`,
    ].join('\n');

    return this.sendEmail({
      to: [payload.contactEmail],
      subject,
      htmlContent,
      textContent,
      attachments,
    });
  }

  async sendPasswordResetOtpEmail(params: {
    toEmail: string;
    recipientName?: string | null;
    code: string;
    expiresMinutes: number;
    portalLabel?: string;
  }): Promise<SendEmailResult> {
    const portalLabel = params.portalLabel || 'AnexTicket Partner Desk';
    const recipient = params.recipientName?.trim() || 'Partner';
    const subject = `Your AnexTicket Password Reset OTP: ${params.code}`;

    const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f5fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0b0d3a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f5fa" style="background-color:#f4f5fa;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:560px;background-color:#ffffff;border:1px solid #e6e8f2;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="padding:0;font-size:0;line-height:0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="60%" height="4" bgcolor="#000066" style="background-color:#000066;height:4px;font-size:0;line-height:0;">&nbsp;</td>
                  <td width="30%" height="4" bgcolor="#e31e27" style="background-color:#e31e27;height:4px;font-size:0;line-height:0;">&nbsp;</td>
                  <td width="10%" height="4" bgcolor="#1eaaa3" style="background-color:#1eaaa3;height:4px;font-size:0;line-height:0;">&nbsp;</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td bgcolor="#000066" style="background-color:#000066;padding:18px 24px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="32" height="32" align="center" valign="middle" bgcolor="#e31e27" style="width:32px;height:32px;background-color:#e31e27;border-radius:8px;color:#ffffff;font-size:12px;font-weight:800;">AT</td>
                  <td style="padding-left:10px;vertical-align:middle;">
                    <div style="font-size:17px;font-weight:800;color:#ffffff;line-height:1.15;">Password Reset OTP</div>
                    <div style="font-size:11px;color:#ddddfd;margin-top:2px;">${escapeHtml(portalLabel)}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td bgcolor="#ffffff" style="background-color:#ffffff;padding:24px;">
              <p style="margin:0 0 14px 0;font-size:14px;line-height:1.5;color:#0b0d3a;">
                Hi <strong style="color:#000066;">${escapeHtml(recipient)}</strong>, use the 6-digit one-time code below to reset your password:
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;">
                <tr>
                  <td align="center" bgcolor="#eeeefb" style="background-color:#eeeefb;border:1px solid #ddddfd;border-radius:12px;padding:18px 16px;">
                    <div style="font-size:10px;font-weight:700;color:#5d6286;letter-spacing:0.08em;text-transform:uppercase;margin-bottom:6px;">One-Time Verification Code</div>
                    <div style="font-family:Consolas,Monaco,'Courier New',monospace;font-size:32px;font-weight:800;letter-spacing:0.32em;color:#000066;">${escapeHtml(params.code)}</div>
                    <div style="font-size:11px;color:#5d6286;margin-top:8px;">Valid for <strong>${params.expiresMinutes} minutes</strong> · Do not share this code</div>
                  </td>
                </tr>
              </table>
              <p style="margin:0;font-size:12px;line-height:1.5;color:#5d6286;">
                If you did not request a password reset, you can safely ignore this email — your account remains secure.
              </p>
            </td>
          </tr>
          <tr>
            <td bgcolor="#f7f8fc" style="background-color:#f7f8fc;border-top:1px solid #e6e8f2;padding:12px 24px;text-align:center;font-size:11px;color:#6a6f8f;">
              Automated security email from <strong style="color:#000066;">AnexTicket Operations</strong> (AnexSECURE / AnexGATE).
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const textContent = [
      `Your ${portalLabel} Password Reset OTP: ${params.code}`,
      '',
      `Hi ${recipient},`,
      `Use this 6-digit OTP to reset your password. It is valid for ${params.expiresMinutes} minutes.`,
      '',
      'Do not share this code with anyone. If you did not request this reset, please ignore this email.',
    ].join('\n');

    return this.sendEmail({
      to: [params.toEmail],
      subject,
      htmlContent,
      textContent,
    });
  }
}
