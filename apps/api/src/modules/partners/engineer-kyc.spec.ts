import { createEngineerProfileSchema, engineerProfileCrossChecks, isValidVerhoeff, maskAadhaar } from '@anexticket/shared';

/** Builds a 12-digit number with a valid Verhoeff check digit. */
function aadhaarFrom(base11: string): string {
  for (let c = 0; c <= 9; c += 1) if (isValidVerhoeff(`${base11}${c}`)) return `${base11}${c}`;
  throw new Error('no check digit');
}

const AADHAAR = aadhaarFrom('23456789012');

function valid(overrides: Record<string, unknown> = {}) {
  return {
    fullName: 'Rohan Kulkarni',
    phone: '9876543210',
    email: 'Rohan.K@Example.com',
    dateOfBirth: '1995-06-15',
    gender: 'MALE',
    qualification: 'ITI Electrician',
    experienceYears: '4',
    employeeCode: 'ENG-104',
    addressLine: '18, 2nd Cross, Hoodi Main Road',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560048',
    emergencyContactName: 'Suresh Kulkarni',
    emergencyContactPhone: '+919845012399',
    aadhaarNumber: `${AADHAAR.slice(0, 4)} ${AADHAAR.slice(4, 8)} ${AADHAAR.slice(8)}`,
    aadhaarConsent: true,
    drivingLicenceNo: 'ka01 2019 0001234',
    drivingLicenceExpiry: '2035-01-31',
    bankAccountHolder: 'Rohan Kulkarni',
    bankName: 'State Bank of India',
    bankAccountNumber: '123456789012',
    bankAccountNumberConfirm: '1234 5678 9012',
    bankIfsc: 'sbin0001234',
    skills: ['CCTV'],
    ...overrides,
  };
}

const fieldErrors = (input: Record<string, unknown>) => {
  const r = createEngineerProfileSchema.safeParse(input);
  return r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message]));
};

describe('engineer KYC schema', () => {
  it('accepts a full profile and normalises the values', () => {
    const r = createEngineerProfileSchema.safeParse(valid());
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data).toMatchObject({
      phone: '+919876543210',
      aadhaarNumber: AADHAAR,
      bankAccountNumber: '123456789012',
      bankIfsc: 'SBIN0001234',
      drivingLicenceNo: 'KA0120190001234',
      experienceYears: 4,
      email: 'rohan.k@example.com',
    });
    expect(r.data).not.toHaveProperty('password');
  });

  it('checks the Aadhaar check digit, length and first digit', () => {
    const wrongCheck = `${AADHAAR.slice(0, 11)}${(Number(AADHAAR[11]) + 1) % 10}`;
    expect(fieldErrors(valid({ aadhaarNumber: wrongCheck })).aadhaarNumber).toMatch(/not a valid Aadhaar/);
    expect(fieldErrors(valid({ aadhaarNumber: '1234' })).aadhaarNumber).toMatch(/exactly 12 digits/);
    expect(fieldErrors(valid({ aadhaarNumber: aadhaarFrom('12345678901') })).aadhaarNumber).toMatch(/not a valid Aadhaar/);
    expect(fieldErrors(valid({ aadhaarNumber: '' })).aadhaarNumber).toMatch(/Enter the 12-digit/);
    expect(maskAadhaar(AADHAAR.slice(-4))).toBe(`XXXX XXXX ${AADHAAR.slice(-4)}`);
  });

  it('puts each problem on its own field', () => {
    const errs = fieldErrors(
      valid({ bankIfsc: 'SBIN1234', dateOfBirth: '2015-01-01', aadhaarConsent: false, skills: [], pincode: '56004', gender: '' }),
    );
    expect(Object.keys(errs).sort()).toEqual(['aadhaarConsent', 'bankIfsc', 'dateOfBirth', 'gender', 'pincode', 'skills']);
    expect(errs.dateOfBirth).toMatch(/at least 18/);
  });

  it('runs the two-field checks even while other fields are invalid', () => {
    const input = valid({ gender: '', bankAccountNumberConfirm: '999999999', drivingLicenceExpiry: '', emergencyContactPhone: '9876543210' });
    const cross = Object.fromEntries(engineerProfileCrossChecks(input).map((i) => [i.path[0], i.message]));
    expect(cross).toEqual({
      bankAccountNumberConfirm: 'Account numbers do not match',
      drivingLicenceExpiry: 'Enter the licence expiry date',
      emergencyContactPhone: "Use someone else's number, not the engineer's own",
    });
    // With every other field valid, the schema reports the same issues itself
    expect(fieldErrors(valid({ bankAccountNumberConfirm: '999999999' })).bankAccountNumberConfirm).toBe('Account numbers do not match');
  });

  it('keeps licence optional but rejects an expired one', () => {
    expect(createEngineerProfileSchema.safeParse(valid({ drivingLicenceNo: '', drivingLicenceExpiry: '' })).success).toBe(true);
    expect(fieldErrors(valid({ drivingLicenceExpiry: '2020-01-01' })).drivingLicenceExpiry).toMatch(/expired/);
  });
});
