import { z } from 'zod';
import { LANGUAGES, PRIORITIES } from './enums';

export const indianPhoneSchema = z
  .string()
  .trim()
  .regex(/^(\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number')
  .transform((val) => (val.startsWith('+91') ? val : `+91${val}`));

export const phoneSchema = z
  .string()
  .trim()
  .transform((val) => val.replace(/[\s()-]/g, ''))
  .refine(
    (val) => {
      if (/^[6-9]\d{9}$/.test(val)) return true;
      if (val.startsWith('+91')) return /^\+91[6-9]\d{9}$/.test(val);
      return /^\+[1-9]\d{6,14}$/.test(val);
    },
    { message: 'Enter a valid mobile number with country code' },
  )
  .transform((val) => (val.startsWith('+') ? val : `+91${val}`));

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address');

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'OTP must be a 6-digit number');

export const totpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Authenticator code must be 6 digits');

export const authPortalSchema = z.enum(['ADMIN', 'PARTNER', 'CUSTOMER', 'ENGINEER', 'PORTAL']);

export const SUPPORT_SERVICE_CATEGORIES = ['CCTV', 'ROUTER', 'FIREWALL', 'OT_SHIELD'] as const;
export const PARTNER_ENTITY_TYPES = [
  'PROPRIETORSHIP',
  'PARTNERSHIP',
  'LLP',
  'PVT_LTD',
  'PUBLIC_LTD',
] as const;

export const pincodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter a valid 6-digit pincode');

export const optionalGstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .optional()
  .transform((v) => (v ? v : undefined))
  .refine(
    (v) => !v || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(v),
    'Enter a valid 15-character GSTIN',
  );

export const optionalPanSchema = z
  .string()
  .trim()
  .toUpperCase()
  .optional()
  .transform((v) => (v ? v : undefined))
  .refine((v) => !v || /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(v), 'Enter a valid 10-character PAN');

export const sendOtpSchema = z.object({
  phone: phoneSchema,
  audience: z.enum(['CUSTOMER', 'ENGINEER', 'PORTAL']).default('PORTAL'),
});

export const verifyOtpSchema = z.object({
  phone: phoneSchema,
  code: otpCodeSchema,
  audience: z.enum(['CUSTOMER', 'ENGINEER', 'PORTAL']).default('PORTAL'),
  deviceId: z.string().trim().min(1).max(128).optional(),
  preferredLanguage: z.enum(LANGUAGES).optional(),
});

export const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must not exceed 128 characters')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/\d/, 'Password must include at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must include at least one special character');

export const passwordLoginSchema = z.object({
  identifier: z.string().trim().min(3, 'Email or mobile number is required').max(255),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  portal: authPortalSchema.default('PARTNER'),
  deviceId: z.string().trim().min(1).max(128).optional(),
});

export const registerCustomerSchema = z
  .object({
    accountType: z.enum(['INDIVIDUAL', 'BUSINESS']).default('INDIVIDUAL'),
    fullName: z.string().trim().min(2, 'Full name is required').max(120),
    companyName: z.string().trim().max(200).optional().or(z.literal('').transform(() => undefined)),
    gstin: optionalGstinSchema,
    phone: phoneSchema,
    otpCode: otpCodeSchema,
    email: emailSchema.optional().or(z.literal('').transform(() => undefined)),
    password: strongPasswordSchema.optional().or(z.literal('').transform(() => undefined)),
    addressLine: z.string().trim().min(5, 'Service address is required').max(300),
    city: z.string().trim().min(2, 'City is required').max(100),
    state: z.string().trim().min(2, 'State is required').max(100),
    pincode: pincodeSchema,
    preferredLanguage: z.enum(LANGUAGES).default('en'),
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: 'Please accept the Terms & Privacy Policy' }),
    }),
    deviceId: z.string().trim().min(1).max(128).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.accountType === 'BUSINESS' && (!data.companyName || data.companyName.length < 2)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['companyName'],
        message: 'Company / organization name is required for business accounts',
      });
    }
    if (data.password && !data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'Email address is required when setting a password',
      });
    }
  });

const partnerBaseFields = {
  companyName: z.string().trim().min(2, 'Company legal name is required').max(200),
  tradeName: z.string().trim().max(200).optional().or(z.literal('').transform(() => undefined)),
  entityType: z.enum(PARTNER_ENTITY_TYPES),
  contactName: z.string().trim().min(2, 'Primary contact name is required').max(120),
  email: emailSchema,
  phone: phoneSchema,
  password: strongPasswordSchema,
  gstin: optionalGstinSchema,
  pan: optionalPanSchema,
  addressLine: z.string().trim().min(5, 'Registered office address is required').max(300),
  city: z.string().trim().min(2, 'City is required').max(100),
  state: z.string().trim().min(2, 'State is required').max(100),
  pincode: pincodeSchema,
  serviceCategories: z
    .array(z.enum(SUPPORT_SERVICE_CATEGORIES))
    .min(1, 'Select at least one supported product category'),
  maxRadiusKm: z.coerce.number().int().refine((v) => v === 10 || v === 25 || v === 50, {
    message: 'Radius must be 10, 25, or 50 km',
  }).default(10),
  teamSize: z.coerce.number().int().min(1, 'At least 1 technician required').max(5000).default(1),
};

export const registerPartnerSchema = z.object({
  ...partnerBaseFields,
  acceptTerms: z.literal(true, {
    errorMap: () => ({ message: 'Please accept Partner Onboarding & Verification terms' }),
  }),
  deviceId: z.string().trim().min(1).max(128).optional(),
});

export const adminCreatePartnerSchema = z.object({
  ...partnerBaseFields,
  tier: z.enum(['A', 'B', 'C']).default('B'),
  maxOpenTickets: z.coerce.number().int().min(1).max(500).default(10),
});

export const adminApprovePartnerSchema = z.object({
  tier: z.enum(['A', 'B', 'C']).default('C'),
  maxOpenTickets: z.coerce.number().int().min(1).max(500).default(10),
  maxRadiusKm: z.coerce.number().int().refine((v) => v === 10 || v === 25 || v === 50).optional(),
});

export const adminRejectPartnerSchema = z.object({
  reason: z.string().trim().min(5, 'Provide a rejection reason (min 5 chars)').max(500),
});

export const adminSuspendPartnerSchema = z.object({
  reason: z.string().trim().min(5, 'Provide a suspension reason (min 5 chars)').max(500),
});

export const adminRequestInfoSchema = z.object({
  message: z.string().trim().min(5, 'Provide a clear question or missing document note').max(1000),
});

export const adminAssignTierSchema = z.object({
  tier: z.enum(['A', 'B', 'C']),
  maxOpenTickets: z.coerce.number().int().min(1).max(500).optional(),
  maxRadiusKm: z.coerce.number().int().refine((v) => v === 10 || v === 25 || v === 50).optional(),
});

export const partnerDocumentTypes = [
  'GST_CERTIFICATE',
  'PAN_CARD',
  'INCORPORATION_CERTIFICATE',
  'BANK_PROOF',
  'ADDRESS_PROOF',
  'FINANCIAL_STATEMENT',
  'INSURANCE_POLICY',
  'OTHER',
] as const;

export const engineerDocumentTypes = [
  'PROFILE_PHOTO',
  'AADHAAR_MASKED',
  'ID_CARD',
  'POLICE_VERIFICATION',
  'CERTIFICATE',
] as const;

export const allowedUploadMimeTypes = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const presignPartnerDocumentSchema = z.object({
  docType: z.enum(partnerDocumentTypes),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(allowedUploadMimeTypes),
  sizeBytes: z.coerce.number().int().min(1).max(10 * 1024 * 1024, 'File must be under 10 MB'),
  docNumberMasked: z.string().trim().max(60).optional(),
  expiresAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format')
    .optional(),
});

export const confirmDocumentUploadSchema = z.object({
  documentId: z.string().uuid(),
});

export const reviewDocumentSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  rejectionReason: z.string().trim().max(500).optional(),
});

export const partnerFinancialsSchema = z.object({
  bankName: z.string().trim().min(2).max(120),
  accountHolderName: z.string().trim().min(2).max(150),
  bankAccountNumber: z
    .string()
    .trim()
    .regex(/^\d{8,20}$/, 'Enter a valid bank account number (8-20 digits)'),
  ifscCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid 11-character IFSC code'),
  annualTurnoverPaise: z.coerce.number().int().min(0).max(9_000_000_000_000_00),
  netWorthPaise: z.coerce.number().int().min(0).max(9_000_000_000_000_00).optional(),
  turnoverBand: z.enum(['UNDER_50L', '50L_TO_2CR', '2CR_TO_10CR', '10CR_TO_50CR', 'ABOVE_50CR']),
  financialYear: z.string().trim().regex(/^\d{4}-\d{2}$/, 'Use FY format e.g. 2025-26'),
  consentGiven: z.literal(true, {
    errorMap: () => ({ message: 'Financial verification consent is required' }),
  }),
});

export const reviewFinancialsSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  reviewNotes: z.string().trim().max(500).optional(),
  extractedFiguresJson: z.record(z.unknown()).optional(),
});

export const partnerOnboardingProfileSchema = z.object({
  companyName: z.string().trim().min(2).max(200).optional(),
  tradeName: z.string().trim().max(200).optional(),
  entityType: z.enum(PARTNER_ENTITY_TYPES).optional(),
  gstin: optionalGstinSchema,
  pan: optionalPanSchema,
  addressLine: z.string().trim().min(5).max(300).optional(),
  city: z.string().trim().min(2).max(100).optional(),
  state: z.string().trim().min(2).max(100).optional(),
  pincode: pincodeSchema.optional(),
  teamSize: z.coerce.number().int().min(1).max(5000).optional(),
});

export const partnerServicesUpdateSchema = z.object({
  services: z
    .array(
      z.object({
        serviceCategoryCode: z.enum(SUPPORT_SERVICE_CATEGORIES),
        experienceYears: z.coerce.number().int().min(1).max(50).default(1),
        notes: z.string().trim().max(300).optional(),
      }),
    )
    .min(1, 'Select at least one service category'),
});

export const partnerCoverageCreateSchema = z.object({
  pincode: pincodeSchema,
  radiusKm: z.coerce
    .number()
    .int()
    .refine((v) => v === 10 || v === 25 || v === 50, {
      message: 'Radius must be 10, 25, or 50 km',
    }),
  label: z.string().trim().max(120).optional(),
});

export const partnerMessageSchema = z.object({
  message: z.string().trim().min(2, 'Message cannot be empty').max(1000),
});

export const onboardingSessionSchema = z.object({
  email: emailSchema,
  password: z.string().min(8).max(128),
});

export const createEngineerSchema = z.object({
  fullName: z.string().trim().min(2, 'Engineer name is required').max(150),
  phone: phoneSchema,
  email: emailSchema.optional().or(z.literal('').transform(() => undefined)),
  password: strongPasswordSchema.optional().or(z.literal('').transform(() => undefined)),
  employeeCode: z.string().trim().max(40).optional(),
  aadhaarLast4: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'Enter ONLY the last 4 digits of Aadhaar (never full number)')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  skills: z
    .array(z.enum(SUPPORT_SERVICE_CATEGORIES))
    .min(1, 'Assign at least one product skill'),
});

export const verifyEngineerSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED', 'SUSPENDED']),
  rejectionReason: z.string().trim().max(500).optional(),
});

export const presignEngineerDocumentSchema = z.object({
  docType: z.enum(engineerDocumentTypes),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(allowedUploadMimeTypes),
  sizeBytes: z.coerce.number().int().min(1).max(10 * 1024 * 1024),
  numberLast4: z.string().trim().max(8).optional(),
  expiresAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export const runKybChecksSchema = z.object({
  checkTypes: z.array(z.enum(['GST', 'PAN', 'MCA', 'UDYAM', 'BANK'])).min(1).optional(),
});

export const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(3, 'Enter your registered email or mobile number').max(255),
  portal: authPortalSchema.default('CUSTOMER'),
});

export const resetPasswordSchema = z.object({
  identifier: z.string().trim().min(3, 'Enter your registered email or mobile number').max(255),
  portal: authPortalSchema.default('CUSTOMER'),
  code: otpCodeSchema,
  newPassword: strongPasswordSchema,
});

export const verify2faSchema = z.object({
  challengeToken: z.string().min(16),
  code: totpCodeSchema,
});

export const updateSettingSchema = z.object({
  value: z.record(z.unknown()),
  description: z.string().max(500).optional(),
});

export const prioritySchema = z.enum(PRIORITIES);
