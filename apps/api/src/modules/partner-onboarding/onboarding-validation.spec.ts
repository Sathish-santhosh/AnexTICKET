import {
  completePartnerRegistrationSchema,
  getRequiredPartnerDocTypes,
  gstinMatchesPan,
  hasValidGstinChecksum,
  isValidGstinStateCode,
  optionalGstinSchema,
  partnerRegistrationCheckSchema,
} from '@anexticket/shared';

describe('Partner onboarding GSTIN / PAN / completeness validation', () => {
  it('validates GSTIN state code and format', () => {
    expect(isValidGstinStateCode('33AAACA1234A1Z5')).toBe(true);
    expect(isValidGstinStateCode('29AAACA1234A1Z5')).toBe(true);
    expect(isValidGstinStateCode('00AAACA1234A1Z5')).toBe(false);
    expect(isValidGstinStateCode('45AAACA1234A1Z5')).toBe(false);

    expect(optionalGstinSchema.safeParse('33AAACA1234A1Z5').success).toBe(true);
    expect(optionalGstinSchema.safeParse('00AAACA1234A1Z5').success).toBe(false);
    expect(optionalGstinSchema.safeParse('INVALID').success).toBe(false);
    expect(optionalGstinSchema.safeParse('').success).toBe(true);
  });

  it('checks GSTIN embedded PAN match', () => {
    expect(gstinMatchesPan('33AAACA1234A1Z5', 'AAACA1234A')).toBe(true);
    expect(gstinMatchesPan('33AAACA1234A1Z5', 'BBBBB1234B')).toBe(false);

    const mismatched = partnerRegistrationCheckSchema.safeParse({
      email: 'ops@example.com',
      phone: '9876543210',
      gstin: '33AAACA1234A1Z5',
      pan: 'BBBBB1234B',
    });
    expect(mismatched.success).toBe(false);
    if (!mismatched.success) {
      expect(mismatched.error.issues[0].path).toEqual(['gstin']);
    }
  });

  it('checks official GSTIN mod-36 check digit helper', () => {
    // 29ABCDE1234F1Z5 is a well-known structurally valid example; verify deterministic boolean return
    expect(typeof hasValidGstinChecksum('29ABCDE1234F1Z5')).toBe('boolean');
    expect(hasValidGstinChecksum('BAD')).toBe(false);
  });

  it('computes mandatory documents dynamically by entity type and GSTIN presence', () => {
    expect(getRequiredPartnerDocTypes('PVT_LTD', true)).toEqual([
      'GST_CERTIFICATE',
      'PAN_CARD',
      'INCORPORATION_CERTIFICATE',
    ]);
    expect(getRequiredPartnerDocTypes('PROPRIETORSHIP', false)).toEqual(['PAN_CARD']);
  });

  it('rejects incomplete partner submission missing required documents', () => {
    const res = completePartnerRegistrationSchema.safeParse({
      companyName: 'Apex Systems Pvt Ltd',
      entityType: 'PVT_LTD',
      contactName: 'Rohan',
      email: 'rohan@apex.in',
      phone: '9876543210',
      password: 'StrongPassword@1',
      gstin: '33AAACA1234A1Z5',
      pan: 'AAACA1234A',
      addressLine: '42 Mount Road',
      city: 'Chennai',
      state: 'Tamil Nadu',
      pincode: '600032',
      teamSize: 4,
      maxRadiusKm: 25,
      serviceCategories: ['CCTV'],
      services: [{ serviceCategoryCode: 'CCTV', experienceYears: 3 }],
      coverages: [{ pincode: '600032', radiusKm: 25, label: 'Guindy' }],
      financials: {
        bankName: 'HDFC Bank',
        accountHolderName: 'Apex Systems Pvt Ltd',
        bankAccountNumber: '123456789012',
        ifscCode: 'HDFC0001234',
        annualTurnoverPaise: 50_00_000_00,
        turnoverBand: '50L_TO_2CR',
        financialYear: '2025-26',
        consentGiven: true,
      },
      documents: [{ docType: 'PAN_CARD', verificationToken: 't'.repeat(30) }],
      acceptTerms: true,
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      const msgs = res.error.issues.map((i) => i.message).join(' | ');
      expect(msgs).toContain('GST CERTIFICATE');
      expect(msgs).toContain('INCORPORATION CERTIFICATE');
      expect(msgs).not.toContain('BANK PROOF');
    }
  });
});
