import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import forge from 'node-forge';
import signpdf from '@signpdf/signpdf';
import { P12Signer } from '@signpdf/signer-p12';

/**
 * Signing identity for partner certificates (PAdES signature via @signpdf).
 * Production: the company's PKCS#12 certificate (e.g. a Class 3 DSC) from
 * PARTNER_CERT_P12_BASE64 / PARTNER_CERT_P12_PASSPHRASE.
 * Development and tests: a self-signed certificate made once per process. PDF readers show
 * such a signature as "validity unknown" until a real certificate is configured.
 */
export interface SigningIdentity {
  p12: Buffer;
  passphrase: string;
  /** e.g. "AnexSECURE Operations (AnexSECURE Technologies Pvt Ltd)" */
  signerName: string;
  selfSigned: boolean;
}

let devIdentity: SigningIdentity | null = null;

function subjectName(cert: forge.pki.Certificate): string {
  const cn = cert.subject.getField('CN')?.value as string | undefined;
  const org = cert.subject.getField('O')?.value as string | undefined;
  if (cn && org && cn !== org) return `${cn} (${org})`;
  return cn || org || 'Unknown signer';
}

/** Reads the signer name from a PKCS#12 file; throws when the passphrase is wrong. */
export function describeP12(p12: Buffer, passphrase: string): string {
  const asn1 = forge.asn1.fromDer(forge.util.createBuffer(p12.toString('binary')));
  const pkcs12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, passphrase);
  const bags = pkcs12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
  const cert = bags.find((b) => b.cert)?.cert;
  if (!cert) throw new Error('The signing certificate file has no certificate in it');
  return subjectName(cert);
}

/** Self-signed RSA-2048 identity for development (never used in production). */
export function createDevSigningIdentity(passphrase = randomBytes(12).toString('hex')): SigningIdentity {
  const { privateKey: privatePem } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  });
  const privateKey = forge.pki.privateKeyFromPem(privatePem) as forge.pki.rsa.PrivateKey;
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.setRsaPublicKey(privateKey.n, privateKey.e);
  cert.serialNumber = `01${randomBytes(8).toString('hex')}`;
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 5 * 365 * 24 * 60 * 60 * 1000);
  const attrs = [
    { name: 'commonName', value: 'AnexSECURE Certificate Signing (development)' },
    { name: 'organizationName', value: 'AnexSECURE' },
    { name: 'countryName', value: 'IN' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, nonRepudiation: true },
  ]);
  cert.sign(privateKey, forge.md.sha256.create());
  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(privateKey, [cert], passphrase, { algorithm: '3des' });
  const p12 = Buffer.from(forge.asn1.toDer(p12Asn1).getBytes(), 'binary');
  return { p12, passphrase, signerName: subjectName(cert), selfSigned: true };
}

/**
 * The identity to sign with, or null when none may be used (production without a
 * configured certificate: the PDF is then issued unsigned and flagged as such).
 */
export function resolveSigningIdentity(env: {
  NODE_ENV: string;
  PARTNER_CERT_P12_BASE64?: string;
  PARTNER_CERT_P12_PASSPHRASE?: string;
}): SigningIdentity | null {
  const b64 = env.PARTNER_CERT_P12_BASE64?.trim();
  if (b64) {
    const p12 = Buffer.from(b64, 'base64');
    const passphrase = env.PARTNER_CERT_P12_PASSPHRASE ?? '';
    return { p12, passphrase, signerName: describeP12(p12, passphrase), selfSigned: false };
  }
  if (env.NODE_ENV === 'production') return null;
  devIdentity ??= createDevSigningIdentity();
  return devIdentity;
}

/** Applies the PAdES signature to a PDF that already contains a signature placeholder. */
export async function signPdf(pdfWithPlaceholder: Uint8Array, identity: SigningIdentity): Promise<Buffer> {
  const signer = new P12Signer(identity.p12, { passphrase: identity.passphrase });
  return signpdf.sign(Buffer.from(pdfWithPlaceholder), signer);
}

export function sha256Hex(buf: Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex');
}
