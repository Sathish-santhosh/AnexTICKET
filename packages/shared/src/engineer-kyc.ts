/**
 * Engineer KYC captured by the partner on the "Add engineer" page.
 * Aadhaar and bank account numbers are sent once, stored encrypted, and only ever
 * shown masked (last 4). The same schema validates the form in the browser and the API body.
 */
import { z } from 'zod';
import { phoneSchema, pincodeSchema, productLineCodeSchema } from './schemas';

export const ENGINEER_GENDERS = ['MALE', 'FEMALE', 'OTHER'] as const;
export type EngineerGender = (typeof ENGINEER_GENDERS)[number];
export const ENGINEER_GENDER_LABELS: Record<EngineerGender, string> = { MALE: 'Male', FEMALE: 'Female', OTHER: 'Other' };

export const INDIAN_STATES_AND_UTS = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh',
  'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry',
  'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand',
  'West Bengal',
] as const;

// Verhoeff check digit, the scheme UIDAI uses for the 12th Aadhaar digit
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function isValidVerhoeff(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let c = 0;
  const rev = digits.split('').reverse();
  for (let i = 0; i < rev.length; i += 1) c = VERHOEFF_D[c][VERHOEFF_P[i % 8][Number(rev[i])]];
  return c === 0;
}

export const onlyDigits = (v: string): string => v.replace(/\D/g, '');

/** 12 digits, first digit 2-9, valid Verhoeff check digit. Spaces and hyphens are ignored. */
export const aadhaarNumberSchema = z
  .string({ required_error: 'Enter the 12-digit Aadhaar number' })
  .transform((v) => v.replace(/[\s-]/g, ''))
  .refine((v) => v.length > 0, 'Enter the 12-digit Aadhaar number')
  .refine((v) => v.length === 0 || /^\d{12}$/.test(v), 'Aadhaar must be exactly 12 digits')
  .refine((v) => !/^\d{12}$/.test(v) || (/^[2-9]/.test(v) && isValidVerhoeff(v)), 'This is not a valid Aadhaar number. Check the digits.');

export const maskAadhaar = (last4: string | null | undefined): string | null => (last4 ? `XXXX XXXX ${last4}` : null);
export const maskAccount = (last4: string | null | undefined): string | null => (last4 ? `XXXXXX${last4}` : null);

export const ifscSchema = z
  .string({ required_error: 'Enter the IFSC code' })
  .trim()
  .toUpperCase()
  .refine((v) => v.length > 0, 'Enter the IFSC code')
  .refine((v) => v.length === 0 || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), 'IFSC is 11 characters, like HDFC0001234 (5th character is 0)');

export const bankAccountNumberSchema = z
  .string({ required_error: 'Enter the account number' })
  .transform((v) => v.replace(/\s/g, ''))
  .refine((v) => v.length > 0, 'Enter the account number')
  .refine((v) => v.length === 0 || /^\d{9,18}$/.test(v), 'Account number must be 9 to 18 digits');

/** Indian DL, e.g. KA01 20190001234 / KA-0120190001234. Spaces and hyphens are ignored. */
export const drivingLicenceSchema = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, '').toUpperCase())
  .refine((v) => v.length === 0 || /^[A-Z]{2}[0-9A-Z]{2}[0-9]{4}[0-9]{7}$|^[A-Z]{2}[0-9A-Z]{9,14}$/.test(v), 'Enter a valid licence number, like KA0120190001234');

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Whole years between an ISO day and today. */
export function ageOn(isoDay: string, today = localToday()): number {
  const [y, m, d] = isoDay.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters`)
    .optional()
    .transform((v) => (v ? v : undefined));

export const createEngineerProfileSchema = z
  .object({
    // Personal
    fullName: z.string().trim().min(2, "Enter the engineer's full name").max(150),
    phone: phoneSchema,
    // Mandatory: the onboarding email with the login ID and temporary password goes here
    email: z
      .string({ required_error: "Enter the engineer's email. Login details are sent here." })
      .trim()
      .toLowerCase()
      .min(1, "Enter the engineer's email. Login details are sent here.")
      .email('Enter a valid email address'),
    dateOfBirth: z
      .string({ required_error: 'Enter the date of birth' })
      .refine((v) => ISO_DAY.test(v), 'Enter the date of birth')
      .refine((v) => !ISO_DAY.test(v) || ageOn(v) >= 18, 'The engineer must be at least 18 years old')
      .refine((v) => !ISO_DAY.test(v) || ageOn(v) <= 70, 'Check the year of birth'),
    gender: z.enum(ENGINEER_GENDERS, { errorMap: () => ({ message: 'Select the gender' }) }),
    qualification: optionalText(120),
    experienceYears: z.preprocess(
      (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
      z
        .number({ invalid_type_error: 'Enter years as a number' })
        .int('Enter whole years')
        .min(0, 'Cannot be negative')
        .max(50, 'Check the years of experience')
        .optional(),
    ),
    employeeCode: optionalText(40),
    // Address
    addressLine: z.string().trim().min(5, 'Enter the house / street address').max(300),
    city: z.string().trim().min(2, 'Enter the city').max(100),
    state: z.string().trim().min(2, 'Select the state').max(100),
    pincode: pincodeSchema,
    // Emergency contact
    emergencyContactName: z.string().trim().min(2, 'Enter a contact name').max(120),
    emergencyContactPhone: phoneSchema,
    // Identity
    aadhaarNumber: aadhaarNumberSchema,
    aadhaarConsent: z.literal(true, {
      errorMap: () => ({ message: 'Confirm the engineer agreed to share their Aadhaar' }),
    }),
    drivingLicenceNo: drivingLicenceSchema.optional().transform((v) => (v ? v : undefined)),
    drivingLicenceExpiry: z
      .string()
      .optional()
      .transform((v) => (v ? v : undefined))
      .refine((v) => !v || ISO_DAY.test(v), 'Enter the expiry date')
      .refine((v) => !v || !ISO_DAY.test(v) || v >= localToday(), 'This licence has expired'),
    // Bank
    bankAccountHolder: z.string().trim().min(2, 'Enter the name as on the bank account').max(150),
    bankName: z.string().trim().min(2, 'Enter the bank name').max(120),
    bankAccountNumber: bankAccountNumberSchema,
    bankAccountNumberConfirm: z.string({ required_error: 'Re-enter the account number' }).transform((v) => v.replace(/\s/g, '')),
    bankIfsc: ifscSchema,
    // Work
    skills: z.array(productLineCodeSchema).min(1, 'Pick at least one product skill'),
    // No password here: the system emails a temporary one and the engineer sets their own at first login
  })
  .superRefine((v, ctx) => {
    for (const issue of engineerProfileCrossChecks(v)) ctx.addIssue({ code: z.ZodIssueCode.custom, ...issue });
  });

/**
 * Checks that span two fields. Zod skips the object-level refinement while any field has a
 * type error, so the form also calls this directly to show every problem in one pass.
 */
export function engineerProfileCrossChecks(v: {
  phone?: string;
  emergencyContactPhone?: string;
  bankAccountNumber?: string;
  bankAccountNumberConfirm?: string;
  drivingLicenceNo?: string;
  drivingLicenceExpiry?: string;
}): Array<{ path: [CreateEngineerProfileField]; message: string }> {
  const out: Array<{ path: [CreateEngineerProfileField]; message: string }> = [];
  const acct = (v.bankAccountNumber ?? '').replace(/\s/g, '');
  const confirm = (v.bankAccountNumberConfirm ?? '').replace(/\s/g, '');
  if (!confirm) out.push({ path: ['bankAccountNumberConfirm'], message: 'Re-enter the account number' });
  else if (acct && confirm !== acct) out.push({ path: ['bankAccountNumberConfirm'], message: 'Account numbers do not match' });
  const dl = (v.drivingLicenceNo ?? '').trim();
  if (dl && !v.drivingLicenceExpiry) out.push({ path: ['drivingLicenceExpiry'], message: 'Enter the licence expiry date' });
  if (!dl && v.drivingLicenceExpiry) out.push({ path: ['drivingLicenceNo'], message: 'Enter the licence number too' });
  const norm = (p?: string) => (p ?? '').replace(/[\s()-]/g, '').replace(/^(?=[6-9]\d{9}$)/, '+91');
  if (v.phone && v.emergencyContactPhone && norm(v.phone) === norm(v.emergencyContactPhone)) {
    out.push({ path: ['emergencyContactPhone'], message: "Use someone else's number, not the engineer's own" });
  }
  return out;
}

export type CreateEngineerProfileInput = z.input<typeof createEngineerProfileSchema>;
export type CreateEngineerProfile = z.output<typeof createEngineerProfileSchema>;
export type CreateEngineerProfileField = keyof CreateEngineerProfileInput;

/** API error codes for a duplicate value, and the form field each one belongs to. */
export const ENGINEER_CONFLICT_FIELDS: Record<string, CreateEngineerProfileField> = {
  PHONE_ALREADY_REGISTERED: 'phone',
  EMAIL_ALREADY_REGISTERED: 'email',
  AADHAAR_ALREADY_REGISTERED: 'aadhaarNumber',
};

/** Admin read-only view of one engineer (verify / reject stays with the partner). */
export interface AdminEngineerDetail {
  id: string;
  anexEngineerId: string;
  employeeCode: string | null;
  fullName: string;
  phone: string;
  email: string | null;
  gender: string | null;
  dateOfBirth: string | null;
  qualification: string | null;
  experienceYears: number | null;
  addressLine: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  aadhaarMasked: string | null;
  aadhaarConsentAt: string | null;
  drivingLicenceNo: string | null;
  drivingLicenceExpiry: string | null;
  bankAccountHolder: string | null;
  bankName: string | null;
  bankAccountMasked: string | null;
  bankIfsc: string | null;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
  rejectionReason: string | null;
  verifiedAt: string | null;
  verifiedByName: string | null;
  isActive: boolean;
  onboardingEmailSentAt: string | null;
  createdAt: string;
  updatedAt: string;
  skills: string[];
  partner: { id: string; name: string; city: string | null; tier: string; contactPhone: string | null };
  account: { userId: string; status: string; lastLoginAt: string | null; mfaEnabled: boolean } | null;
  documents: Array<{
    id: string;
    docType: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    numberLast4: string | null;
    reviewStatus: string;
    scanStatus: string;
    expiresAt: string | null;
    createdAt: string;
  }>;
  stats: { totalJobs: number; openJobs: number; completedJobs: number; lastJobAt: string | null };
  recentJobs: Array<{ id: string; ticketNo: string; status: string; serviceCategoryCode: string; createdAt: string; siteCity: string | null }>;
}
