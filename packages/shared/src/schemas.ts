import { z } from 'zod';
import { LANGUAGES, PRIORITIES } from './enums';

export const indianPhoneSchema = z
  .string()
  .trim()
  .regex(/^(\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number')
  .transform((val) => (val.startsWith('+91') ? val : `+91${val}`));

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address');

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'OTP must be a 6-digit number');

export const totpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Authenticator code must be 6 digits');

export const sendOtpSchema = z.object({
  phone: indianPhoneSchema,
  audience: z.enum(['CUSTOMER', 'ENGINEER']).default('CUSTOMER'),
});

export const verifyOtpSchema = z.object({
  phone: indianPhoneSchema,
  code: otpCodeSchema,
  audience: z.enum(['CUSTOMER', 'ENGINEER']).default('CUSTOMER'),
  deviceId: z.string().trim().min(1).max(128).optional(),
  preferredLanguage: z.enum(LANGUAGES).optional(),
});

export const passwordLoginSchema = z.object({
  identifier: z.string().trim().min(3, 'Email or mobile number is required').max(255),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  portal: z.enum(['ADMIN', 'PARTNER']).default('PARTNER'),
  deviceId: z.string().trim().min(1).max(128).optional(),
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
