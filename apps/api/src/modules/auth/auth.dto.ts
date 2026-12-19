import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SendOtpDto {
  @ApiProperty({ example: '+919000000030', description: 'Mobile number in E.164 format with country code' })
  phone: string;

  @ApiPropertyOptional({ enum: ['CUSTOMER', 'ENGINEER', 'PORTAL'], default: 'PORTAL' })
  audience?: 'CUSTOMER' | 'ENGINEER' | 'PORTAL';
}

export class VerifyOtpDto {
  @ApiProperty({ example: '+919000000030', description: 'Mobile number in E.164 format with country code' })
  phone: string;

  @ApiProperty({ example: '123456' })
  code: string;

  @ApiPropertyOptional({ enum: ['CUSTOMER', 'ENGINEER', 'PORTAL'], default: 'PORTAL' })
  audience?: 'CUSTOMER' | 'ENGINEER' | 'PORTAL';

  @ApiPropertyOptional({ example: 'web-browser-01' })
  deviceId?: string;

  @ApiPropertyOptional({
    example: 'en',
    description: 'Preferred language code (English + 22 scheduled Indian languages)',
  })
  preferredLanguage?: string;
}

export class PasswordLoginDto {
  @ApiProperty({ example: 'admin@anexticket.local' })
  identifier: string;

  @ApiProperty({ example: 'AnexTicket@2027!' })
  password: string;

  @ApiPropertyOptional({ enum: ['ADMIN', 'PARTNER', 'CUSTOMER', 'ENGINEER', 'PORTAL'], default: 'PARTNER' })
  portal?: 'ADMIN' | 'PARTNER' | 'CUSTOMER' | 'ENGINEER' | 'PORTAL';

  @ApiPropertyOptional({ example: 'web-admin-01' })
  deviceId?: string;
}

export class RegisterCustomerDto {
  @ApiPropertyOptional({ enum: ['INDIVIDUAL', 'BUSINESS'], default: 'INDIVIDUAL' })
  accountType?: 'INDIVIDUAL' | 'BUSINESS';

  @ApiProperty({ example: 'Priya Sundaram' })
  fullName: string;

  @ApiPropertyOptional({ example: 'Sundaram Industrial Systems' })
  companyName?: string;

  @ApiPropertyOptional({ example: '33AAACA1234A1Z5' })
  gstin?: string;

  @ApiProperty({ example: '+919876543210' })
  phone: string;

  @ApiProperty({ example: '123456', description: '6-digit OTP sent to the mobile number' })
  otpCode: string;

  @ApiPropertyOptional({ example: 'priya@example.com' })
  email?: string;

  @ApiPropertyOptional({ example: 'SecurePass@123' })
  password?: string;

  @ApiProperty({ example: '14 Anna Nagar East' })
  addressLine: string;

  @ApiProperty({ example: 'Chennai' })
  city: string;

  @ApiProperty({ example: 'Tamil Nadu' })
  state: string;

  @ApiProperty({ example: '600102' })
  pincode: string;

  @ApiPropertyOptional({
    example: 'en',
    description: 'Preferred language code (English + 22 scheduled Indian languages)',
  })
  preferredLanguage?: string;

  @ApiProperty({ example: true })
  acceptTerms: true;

  @ApiPropertyOptional({ example: 'web-portal-01' })
  deviceId?: string;
}

export class RegisterPartnerDto {
  @ApiProperty({ example: 'Apex Security Systems Pvt Ltd' })
  companyName: string;

  @ApiPropertyOptional({ example: 'ApexSec' })
  tradeName?: string;

  @ApiProperty({ enum: ['PROPRIETORSHIP', 'PARTNERSHIP', 'LLP', 'PVT_LTD', 'PUBLIC_LTD'] })
  entityType: 'PROPRIETORSHIP' | 'PARTNERSHIP' | 'LLP' | 'PVT_LTD' | 'PUBLIC_LTD';

  @ApiProperty({ example: 'Karthik Raj' })
  contactName: string;

  @ApiProperty({ example: 'ops@apexsecurity.in' })
  email: string;

  @ApiProperty({ example: '+919876501234' })
  phone: string;

  @ApiProperty({ example: 'PartnerPass@2027!' })
  password: string;

  @ApiPropertyOptional({ example: '33AAACA1234A1Z5' })
  gstin?: string;

  @ApiPropertyOptional({ example: 'AAACA1234A' })
  pan?: string;

  @ApiProperty({ example: '42 Mount Road, Guindy' })
  addressLine: string;

  @ApiProperty({ example: 'Chennai' })
  city: string;

  @ApiProperty({ example: 'Tamil Nadu' })
  state: string;

  @ApiProperty({ example: '600032' })
  pincode: string;

  @ApiProperty({ isArray: true, enum: ['CCTV', 'ROUTER', 'FIREWALL', 'OT_SHIELD'] })
  serviceCategories: Array<'CCTV' | 'ROUTER' | 'FIREWALL' | 'OT_SHIELD'>;

  @ApiPropertyOptional({ enum: [10, 25, 50], default: 10 })
  maxRadiusKm?: number;

  @ApiPropertyOptional({ example: 5, default: 1 })
  teamSize?: number;

  @ApiProperty({ example: true })
  acceptTerms: true;

  @ApiPropertyOptional({ example: 'web-ops-01' })
  deviceId?: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: 'partner@anexticket.local' })
  identifier: string;

  @ApiPropertyOptional({ enum: ['ADMIN', 'PARTNER', 'CUSTOMER', 'ENGINEER', 'PORTAL'], default: 'PORTAL' })
  portal?: 'ADMIN' | 'PARTNER' | 'CUSTOMER' | 'ENGINEER' | 'PORTAL';
}

export class ResetPasswordDto {
  @ApiProperty({ example: 'partner@anexticket.local' })
  identifier: string;

  @ApiPropertyOptional({ enum: ['ADMIN', 'PARTNER', 'CUSTOMER', 'ENGINEER', 'PORTAL'], default: 'PORTAL' })
  portal?: 'ADMIN' | 'PARTNER' | 'CUSTOMER' | 'ENGINEER' | 'PORTAL';

  @ApiProperty({ example: '123456' })
  code: string;

  @ApiProperty({ example: 'NewSecurePass@2027!' })
  newPassword: string;
}

export class ChallengeTokenDto {
  @ApiProperty()
  challengeToken: string;
}

export class Verify2faDto {
  @ApiProperty()
  challengeToken: string;

  @ApiProperty({ example: '123456' })
  code: string;
}
