import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AdminCreatePartnerDto {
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

  @ApiPropertyOptional({ enum: ['A', 'B', 'C'], default: 'B' })
  tier?: 'A' | 'B' | 'C';

  @ApiPropertyOptional({ example: 10, default: 10 })
  maxOpenTickets?: number;
}

export class AdminApprovePartnerDto {
  @ApiPropertyOptional({ enum: ['A', 'B', 'C'], default: 'C' })
  tier?: 'A' | 'B' | 'C';

  @ApiPropertyOptional({ example: 10, default: 10 })
  maxOpenTickets?: number;

  @ApiPropertyOptional({ enum: [10, 25, 50] })
  maxRadiusKm?: number;
}

export class AdminRejectPartnerDto {
  @ApiProperty({ example: 'Incomplete business address and GSTIN verification details' })
  reason: string;
}
