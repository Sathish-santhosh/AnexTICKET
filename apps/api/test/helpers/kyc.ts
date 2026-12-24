import { isValidVerhoeff } from '@anexticket/shared';

/** A 12-digit Aadhaar-format number (valid Verhoeff check digit), unique per seed. Test data only. */
export function testAadhaar(seed: string): string {
  const base = `9${seed.replace(/\D/g, '').padStart(10, '0').slice(-10)}`;
  for (let c = 0; c <= 9; c += 1) if (isValidVerhoeff(`${base}${c}`)) return `${base}${c}`;
  throw new Error('no Verhoeff check digit');
}

/** The KYC part of POST /partner/me/engineers (personal, address, emergency, Aadhaar, bank). */
export function engineerKyc(seed: string): Record<string, unknown> {
  const account = `50100${seed.replace(/\D/g, '').padStart(7, '0').slice(-7)}`;
  return {
    dateOfBirth: '1994-03-12',
    gender: 'MALE',
    qualification: 'Diploma ECE',
    experienceYears: 3,
    addressLine: '18, 2nd Cross, Hoodi Main Road',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560048',
    emergencyContactName: 'Family Contact',
    emergencyContactPhone: '+919845099999',
    aadhaarNumber: testAadhaar(seed),
    aadhaarConsent: true,
    bankAccountHolder: 'Test Engineer',
    bankName: 'State Bank of India',
    bankAccountNumber: account,
    bankAccountNumberConfirm: account,
    bankIfsc: 'SBIN0001234',
  };
}
