import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Public, RequirePermissions } from '../../../common/decorators/auth.decorators';
import { ReqMeta } from '../../../common/decorators/request-meta.decorator';
import { AppException } from '../../../common/exceptions/app-exception';
import { AuthenticatedPrincipal, RequestMeta } from '../../../common/types/auth-principal';
import { PartnerCertificateService } from './partner-certificate.service';

/** AnexSECURE staff: list, re-issue and download a partner's certificates. */
@ApiTags('Admin Partners')
@ApiBearerAuth()
@Controller('admin')
export class AdminPartnerCertificatesController {
  constructor(private readonly certificates: PartnerCertificateService) {}

  @Get('partners/:id/certificates')
  @RequirePermissions('partner:read_all')
  @ApiOperation({ summary: 'List the Authorized Service Partner certificates issued to a partner' })
  list(@Param('id', ParseUUIDPipe) id: string) {
    return this.certificates.listForPartner(id);
  }

  @Post('partners/:id/certificates')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('partner:approve')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Issue a new signed certificate (replaces the current one)' })
  async reissue(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return (await this.certificates.issue(id, actor.userId, meta)).certificate;
  }

  @Get('partners/:id/certificates/:certId/download')
  @RequirePermissions('partner:read_all')
  @ApiOperation({ summary: 'Presigned download URL for a certificate PDF' })
  download(@Param('id', ParseUUIDPipe) id: string, @Param('certId', ParseUUIDPipe) certId: string) {
    return this.certificates.downloadUrl(id, certId);
  }
}

/** Partner desk: their own certificate. */
@ApiTags('Partner Self-Service')
@ApiBearerAuth()
@Controller('partner/me')
export class PartnerSelfCertificatesController {
  constructor(private readonly certificates: PartnerCertificateService) {}

  private partnerId(user: AuthenticatedPrincipal): string {
    if (user.userType !== 'PARTNER_USER' || !user.partnerId) {
      throw new AppException('FORBIDDEN', 'Partner account context required', HttpStatus.FORBIDDEN);
    }
    return user.partnerId;
  }

  @Get('certificates')
  @RequirePermissions('partner:read_own')
  @ApiOperation({ summary: 'Own Authorized Service Partner certificates, newest first' })
  list(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.certificates.listForPartner(this.partnerId(user));
  }

  @Get('certificates/:certId/download')
  @RequirePermissions('partner:read_own')
  @ApiOperation({ summary: 'Presigned download URL for own certificate PDF' })
  download(@CurrentUser() user: AuthenticatedPrincipal, @Param('certId', ParseUUIDPipe) certId: string) {
    return this.certificates.downloadUrl(this.partnerId(user), certId);
  }
}

/** Anyone who scans the QR code on a certificate. */
@ApiTags('Public')
@Controller('verify')
export class PublicCertificateVerifyController {
  constructor(private readonly certificates: PartnerCertificateService) {}

  @Public()
  @Get('partner-certificates/:token')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Check whether an Authorized Service Partner certificate is genuine and valid' })
  verify(@Param('token') token: string) {
    return this.certificates.verify(token);
  }
}
