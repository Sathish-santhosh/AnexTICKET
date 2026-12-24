import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import * as forge from 'node-forge';
import { PDFDocument } from 'pdf-lib';
import { buildPartnerCertificatePdf, CertificatePdfData, pdfSafe } from './partner-certificate.pdf';
import { createDevSigningIdentity, describeP12, sha256Hex, signPdf } from './pdf-signing';

const sample: CertificatePdfData = {
  certificateNo: 'AXS-AP-2026-TEST2345',
  legalName: 'Sri Murugan Security Systems & Integration Services Private Limited',
  tradeName: 'Murugan Secure',
  gstin: '33ABCDE1234F1Z5',
  city: 'Chennai',
  state: 'Tamil Nadu',
  productLines: ['CCTV', 'IAS', 'ACS', 'AFAS'],
  tier: 'B',
  issuedAt: new Date('2026-12-24T10:00:00Z'),
  validUntil: new Date('2027-12-24T10:00:00Z'),
  verifyUrl: 'http://localhost:3000/verify/partner/abcdefghijklmnopqrstuvwxyz012345',
  supportEmail: 'support@anexticket.local',
};

/** Pull the ByteRange-covered bytes and the CMS blob out of a signed PDF. */
function extractSignature(pdf: Buffer): { signedBytes: Buffer; cms: Buffer; byteRange: number[] } {
  const text = pdf.toString('latin1');
  const m = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(text);
  if (!m) throw new Error('No ByteRange in PDF');
  const [a, b, c, d] = m.slice(1).map(Number);
  const signedBytes = Buffer.concat([pdf.subarray(a, a + b), pdf.subarray(c, c + d)]);
  let hex = text.slice(a + b + 1, c - 1); // strip the < > around /Contents
  hex = hex.replace(/(00)+$/, '');
  if (hex.length % 2) hex += '0';
  return { signedBytes, cms: Buffer.from(hex, 'hex'), byteRange: [a, b, c, d] };
}

describe('partner certificate PDF', () => {
  jest.setTimeout(30_000);

  it('sanitises text to WinAnsi so standard fonts never throw', () => {
    expect(pdfSafe('Access Control – “ACS” → ok ✓')).toBe('Access Control – “ACS” -> ok ');
    expect(pdfSafe('Café ₹500')).toBe('Cafe Rs.500');
  });

  it('builds an unsigned one-page certificate when no identity is configured', async () => {
    const bytes = await buildPartnerCertificatePdf(sample, null);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeGreaterThan(height); // A4 landscape
    expect(Buffer.from(bytes).toString('latin1')).not.toContain('/ByteRange');
  });

  it('signs with a passphrase-protected P12 and the CMS digest covers the whole file', async () => {
    const identity = createDevSigningIdentity('s3cret-pass');
    expect(identity.selfSigned).toBe(true);
    expect(describeP12(identity.p12, 's3cret-pass')).toBe(identity.signerName);

    const signed = await signPdf(await buildPartnerCertificatePdf(sample, identity), identity);
    if (process.env.CERT_SAMPLE_OUT) writeFileSync(process.env.CERT_SAMPLE_OUT, signed);

    const { signedBytes, cms, byteRange } = extractSignature(signed);
    // ByteRange starts at 0 and ends at EOF: nothing outside the signature is unsigned
    expect(byteRange[0]).toBe(0);
    expect(byteRange[2] + byteRange[3]).toBe(signed.length);

    const p7 = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(forge.util.createBuffer(cms.toString('binary')))) as forge.pkcs7.PkcsSignedData & {
      rawCapture: { authenticatedAttributes: forge.asn1.Asn1[] };
    };
    const signerCert = p7.certificates[0];
    expect(identity.signerName).toContain(signerCert.subject.getField('CN')?.value as string);

    // messageDigest (OID 1.2.840.113549.1.9.4) must equal sha256 of the ByteRange content
    const attrs = p7.rawCapture.authenticatedAttributes;
    const digestAttr = attrs.find((attr) => {
      const oid = forge.asn1.derToOid((attr.value as forge.asn1.Asn1[])[0].value as string);
      return oid === forge.pki.oids.messageDigest;
    });
    expect(digestAttr).toBeDefined();
    const digestSet = (digestAttr!.value as forge.asn1.Asn1[])[1];
    const digest = Buffer.from(((digestSet.value as forge.asn1.Asn1[])[0].value as string), 'binary').toString('hex');
    expect(digest).toBe(createHash('sha256').update(signedBytes).digest('hex'));

    // The signed file still opens and is still one page
    expect((await PDFDocument.load(signed)).getPageCount()).toBe(1);
    expect(sha256Hex(signed)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects a wrong P12 passphrase', () => {
    const identity = createDevSigningIdentity('right-pass');
    expect(() => describeP12(identity.p12, 'wrong-pass')).toThrow();
  });
});
