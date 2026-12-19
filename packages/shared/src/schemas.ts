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
