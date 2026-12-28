import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'pdf-lib';
import { pdflibAddPlaceholder } from '@signpdf/placeholder-pdf-lib';
import QRCode from 'qrcode';
import { productLineLabel } from '@anexticket/shared';
import { SigningIdentity } from './pdf-signing';

export interface CertificatePdfData {
  certificateNo: string;
  legalName: string;
  tradeName: string | null;
  gstin: string | null;
  city: string | null;
  state: string | null;
  productLines: string[];
  tier: string;
  issuedAt: Date;
  validUntil: Date;
  verifyUrl: string;
  supportEmail: string;
}

const NAVY = rgb(0, 0, 0.4); // #000066
const RED = rgb(0.89, 0.118, 0.153); // #e31e27
const INK = rgb(0.043, 0.051, 0.227);
const MUTE = rgb(0.36, 0.38, 0.53);
const A4_LANDSCAPE: [number, number] = [841.89, 595.28];

/** Standard PDF fonts only encode WinAnsi: fold accents and replace anything else. */
export function pdfSafe(text: string): string {
  return text
    .replace(/\u20B9/g, 'Rs.')
    .replace(/\u2192/g, '->')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022]/g, '');
}

function formatDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'long', year: 'numeric' });
}

function centered(page: PDFPage, text: string, y: number, font: PDFFont, size: number, color = INK): void {
  const safe = pdfSafe(text);
  const width = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, { x: (page.getWidth() - width) / 2, y, size, font, color });
}

/** Largest size (down to min) at which the text fits the width. */
function fitSize(font: PDFFont, text: string, maxWidth: number, size: number, min: number): number {
  let s = size;
  while (s > min && font.widthOfTextAtSize(pdfSafe(text), s) > maxWidth) s -= 0.5;
  return s;
}

/** Splits items joined by a separator into lines no wider than maxWidth. */
function wrapItems(items: string[], sep: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const item of items.map(pdfSafe)) {
    const next = current ? `${current}${sep}${item}` : item;
    if (current && font.widthOfTextAtSize(next, size) > maxWidth) {
      lines.push(current);
      current = item;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Builds the certificate PDF. With a signing identity, a signature placeholder is added so
 * the returned bytes can be passed to signPdf().
 */
export async function buildPartnerCertificatePdf(data: CertificatePdfData, identity: SigningIdentity | null): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Authorized Service Partner Certificate ${data.certificateNo}`);
  pdf.setAuthor('AnexSECURE');
  pdf.setSubject(`Authorized Service Partner: ${pdfSafe(data.legalName)}`);
  pdf.setKeywords(['AnexSECURE', 'Authorized Service Partner', data.certificateNo]);
  pdf.setCreator('AnexTicket');
  pdf.setProducer('AnexTicket');
  pdf.setCreationDate(data.issuedAt);

  const page = pdf.addPage(A4_LANDSCAPE);
  const { width, height } = page.getSize();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);

  // Frame
  page.drawRectangle({ x: 18, y: 18, width: width - 36, height: height - 36, borderColor: NAVY, borderWidth: 2.5 });
  page.drawRectangle({ x: 26, y: 26, width: width - 52, height: height - 52, borderColor: RED, borderWidth: 0.8 });
  page.drawRectangle({ x: 26, y: height - 34, width: (width - 52) * 0.7, height: 8, color: NAVY });
  page.drawRectangle({ x: 26 + (width - 52) * 0.7, y: height - 34, width: (width - 52) * 0.3, height: 8, color: RED });

  // Header
  page.drawText('AnexSECURE', { x: 56, y: height - 78, size: 22, font: bold, color: NAVY });
  page.drawText('Unified support for AnexGATE security systems', { x: 56, y: height - 94, size: 9, font: regular, color: MUTE });
  const tag = 'AUTHORIZED SERVICE PARTNER';
  page.drawText(tag, { x: width - 56 - bold.widthOfTextAtSize(tag, 10), y: height - 78, size: 10, font: bold, color: RED });

  // Title
  centered(page, 'CERTIFICATE OF AUTHORIZATION', height - 150, bold, 28, NAVY);
  page.drawRectangle({ x: width / 2 - 60, y: height - 166, width: 120, height: 2, color: RED });
  centered(page, 'This is to certify that', height - 200, italic, 13, MUTE);

  // Partner
  const nameSize = fitSize(bold, data.legalName, width - 160, 26, 14);
  centered(page, data.legalName, height - 236, bold, nameSize, NAVY);
  let y = height - 258;
  if (data.tradeName && data.tradeName.trim().toLowerCase() !== data.legalName.trim().toLowerCase()) {
    centered(page, `Trading as ${data.tradeName}`, y, regular, 11, INK);
    y -= 18;
  }
  const idLine = [data.gstin ? `GSTIN ${data.gstin}` : null, [data.city, data.state].filter(Boolean).join(', ') || null]
    .filter(Boolean)
    .join('   |   ');
  if (idLine) {
    centered(page, idLine, y, regular, 10, MUTE);
    y -= 16;
  }

  y -= 14;
  centered(page, 'is an Authorized Service Partner of AnexSECURE for the installation, service and', y, regular, 12, INK);
  centered(page, 'maintenance of the following product lines:', y - 17, regular, 12, INK);
  y -= 46;
  const lines = wrapItems(data.productLines.map((code) => productLineLabel(code)), '   \u2022   ', bold, 12.5, width - 180);
  for (const line of lines) {
    centered(page, line, y, bold, 12.5, NAVY);
    y -= 18;
  }
  centered(page, `Partner tier: Tier ${data.tier}`, y - 4, regular, 11, INK);

  // Details (bottom left)
  const rows: Array<[string, string]> = [
    ['Certificate No.', data.certificateNo],
    ['Issued on', formatDate(data.issuedAt)],
    ['Valid until', formatDate(data.validUntil)],
  ];
  let ry = 150;
  for (const [label, value] of rows) {
    page.drawText(label, { x: 56, y: ry, size: 9, font: regular, color: MUTE });
    page.drawText(pdfSafe(value), { x: 150, y: ry, size: 11, font: bold, color: INK });
    ry -= 20;
  }

  // QR code (bottom right) pointing at the public verification page
  const qrPng = await QRCode.toBuffer(data.verifyUrl, {
    type: 'png',
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 300,
    color: { dark: '#000066', light: '#FFFFFF' },
  });
  const qr = await pdf.embedPng(qrPng);
  const qrSize = 96;
  page.drawImage(qr, { x: width - 56 - qrSize, y: 64, width: qrSize, height: qrSize });
  const scan = 'Scan to verify';
  page.drawText(scan, { x: width - 56 - qrSize / 2 - regular.widthOfTextAtSize(scan, 8) / 2, y: 52, size: 8, font: regular, color: MUTE });

  // Signature line (bottom centre)
  const signedLine = identity
    ? `Digitally signed by ${identity.signerName}`
    : 'Issued electronically by AnexSECURE';
  centered(page, signedLine, 92, bold, 10, NAVY);
  centered(page, 'Valid only while the partner remains active with AnexSECURE.', 76, regular, 8.5, MUTE);
  centered(page, `Verify: ${data.verifyUrl}`, 62, regular, 7.5, MUTE);
  centered(page, `Questions: ${data.supportEmail}`, 49, regular, 7.5, MUTE);

  if (identity) {
    pdflibAddPlaceholder({
      pdfDoc: pdf,
      reason: `Authorized Service Partner certificate ${data.certificateNo}`,
      contactInfo: data.supportEmail,
      name: identity.signerName,
      location: 'India',
    });
  }
  return pdf.save();
}
