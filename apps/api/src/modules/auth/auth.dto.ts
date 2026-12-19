import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SendOtpDto {
  @ApiProperty({ example: '+919000000030', description: '10-digit Indian mobile number' })
  phone: string;

  @ApiPropertyOptional({ enum: ['CUSTOMER', 'ENGINEER'], default: 'CUSTOMER' })
  audience?: 'CUSTOMER' | 'ENGINEER';
}

export class VerifyOtpDto {
  @ApiProperty({ example: '+919000000030' })
  phone: string;

  @ApiProperty({ example: '123456' })
  code: string;

  @ApiPropertyOptional({ enum: ['CUSTOMER', 'ENGINEER'], default: 'CUSTOMER' })
  audience?: 'CUSTOMER' | 'ENGINEER';

  @ApiPropertyOptional({ example: 'web-browser-01' })
  deviceId?: string;

  @ApiPropertyOptional({ enum: ['en', 'ta', 'hi'], default: 'en' })
  preferredLanguage?: 'en' | 'ta' | 'hi';
}

export class PasswordLoginDto {
  @ApiProperty({ example: 'admin@anexticket.local' })
  identifier: string;

  @ApiProperty({ example: 'AnexTicket@2027!' })
  password: string;

  @ApiPropertyOptional({ enum: ['ADMIN', 'PARTNER'], default: 'PARTNER' })
  portal?: 'ADMIN' | 'PARTNER';

  @ApiPropertyOptional({ example: 'web-admin-01' })
  deviceId?: string;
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
