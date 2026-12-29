import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  confirmDocumentUploadSchema,
  createEngineerProfileSchema,
  partnerCoverageCreateSchema,
  partnerServicesUpdateSchema,
  partnerVerifyEngineerSchema,
  presignEngineerDocumentSchema,
  presignPartnerDocumentSchema,
} from '@anexticket/shared';
import { CurrentUser, RequirePermissions } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AppException } from '../../common/exceptions/app-exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthenticatedPrincipal, RequestMeta } from '../../common/types/auth-principal';
import { PartnerOnboardingService } from '../partner-onboarding/partner-onboarding.service';
import { PartnersService } from './partners.service';

@ApiTags('Partner Desk')
@ApiBearerAuth()
@Controller('partner/me')
export class PartnerSelfController {
  constructor(
    private readonly partners: PartnersService,
    private readonly onboarding: PartnerOnboardingService,
  ) {}

  private requirePartnerId(user: AuthenticatedPrincipal): string {
    if (user.userType !== 'PARTNER_USER' || !user.partnerId) {
      throw new AppException(
        'FORBIDDEN',
        'Partner account context required',
        HttpStatus.FORBIDDEN,
      );
    }
    return user.partnerId;
  }

  @Get('dossier')
  @RequirePermissions('partner:read_own')
  @ApiOperation({ summary: 'Get own partner org profile, docs, coverage, services & engineers' })
  async getMyDossier(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.onboarding.getDossier(this.requirePartnerId(user));
  }

  @Post('documents/presign')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('partner:manage_own')
  @ApiOperation({ summary: 'Presign S3 POST for partner renewal/compliance document upload' })
  async presignDoc(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(presignPartnerDocumentSchema))
    body: z.infer<typeof presignPartnerDocumentSchema>,
  ) {
    return this.onboarding.presignDocument(this.requirePartnerId(user), user.userId, body);
  }

  @Post('documents/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('partner:manage_own')
  @ApiOperation({ summary: 'Confirm partner document upload (magic-byte + malware scan)' })
  async confirmDoc(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(confirmDocumentUploadSchema))
    body: z.infer<typeof confirmDocumentUploadSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.onboarding.confirmDocument(
      this.requirePartnerId(user),
      user.userId,
      body.documentId,
      meta,
    );
  }

  @Get('documents/:docId/download')
  @RequirePermissions('partner:read_own')
  @ApiOperation({ summary: 'Get 5-minute presigned download URL for own CLEAN document' })
  async downloadDoc(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('docId', ParseUUIDPipe) docId: string,
  ) {
    return this.partners.getDocumentDownloadUrl(this.requirePartnerId(user), docId);
  }

  @Put('services')
  @RequirePermissions('partner:manage_own')
  @ApiOperation({ summary: 'Update supported AnexGATE product capabilities' })
  async updateServices(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(partnerServicesUpdateSchema))
    body: z.infer<typeof partnerServicesUpdateSchema>,
  ) {
    return this.onboarding.updateServices(this.requirePartnerId(user), body);
  }

  @Post('coverage')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('partner:manage_own')
  @ApiOperation({ summary: 'Add coverage pincode + radius (precomputes PostGIS polygon)' })
  async addCoverage(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(partnerCoverageCreateSchema))
    body: z.infer<typeof partnerCoverageCreateSchema>,
  ) {
    return this.onboarding.addCoverage(this.requirePartnerId(user), body);
  }

  @Delete('coverage/:covId')
  @RequirePermissions('partner:manage_own')
  @ApiOperation({ summary: 'Remove coverage pincode area' })
  async removeCoverage(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('covId', ParseUUIDPipe) covId: string,
  ) {
    return this.onboarding.removeCoverage(this.requirePartnerId(user), covId);
  }

  @Get('engineers')
  @RequirePermissions('engineer:read_own_partner')
  @ApiOperation({ summary: 'List own organization field engineers' })
  async listEngineers(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.partners.listEngineersForPartner(this.requirePartnerId(user));
  }

  @Get('engineers/:engId')
  @RequirePermissions('engineer:read_own_partner')
  @ApiOperation({ summary: 'One of your engineers in full: KYC (masked), documents, verification and recent jobs' })
  async getEngineer(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('engId', ParseUUIDPipe) engId: string,
  ) {
    return this.partners.getOwnEngineerDetail(this.requirePartnerId(user), engId);
  }

  @Post('engineers/:engId/verify')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('engineer:manage_own_partner')
  @ApiOperation({ summary: 'Approve or reject one of your engineers (an AnexSECURE safety suspension stays with AnexSECURE)' })
  async verifyEngineer(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('engId', ParseUUIDPipe) engId: string,
    @Body(new ZodValidationPipe(partnerVerifyEngineerSchema)) body: z.infer<typeof partnerVerifyEngineerSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partners.partnerVerifyEngineer(this.requirePartnerId(user), engId, body, user.userId, meta);
  }

  @Post('engineers')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('engineer:manage_own_partner')
  @ApiOperation({ summary: 'Add a field engineer with KYC (Aadhaar + bank encrypted, last 4 shown), generates AXE ID & login user' })
  async createEngineer(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createEngineerProfileSchema)) body: z.output<typeof createEngineerProfileSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partners.createEngineer(this.requirePartnerId(user), body, user.userId, meta);
  }

  @Post('engineers/:engId/onboarding-email')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @RequirePermissions('engineer:manage_own_partner')
  @ApiOperation({ summary: 'Resend the onboarding email with a new temporary password (only before the engineer sets their own)' })
  async resendEngineerOnboarding(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('engId', ParseUUIDPipe) engId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partners.resendEngineerOnboarding(this.requirePartnerId(user), engId, user.userId, meta);
  }

  @Post('engineers/:engId/documents/presign')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('engineer:manage_own_partner')
  @ApiOperation({ summary: 'Presign S3 POST for engineer photo/ID/police verification upload' })
  async presignEngineerDoc(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('engId', ParseUUIDPipe) engId: string,
    @Body(new ZodValidationPipe(presignEngineerDocumentSchema))
    body: z.infer<typeof presignEngineerDocumentSchema>,
  ) {
    return this.partners.presignEngineerDocument(this.requirePartnerId(user), engId, body);
  }

  @Post('engineers/:engId/documents/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('engineer:manage_own_partner')
  @ApiOperation({ summary: 'Confirm engineer document upload (magic-byte + malware scan)' })
  async confirmEngineerDoc(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('engId', ParseUUIDPipe) engId: string,
    @Body(new ZodValidationPipe(confirmDocumentUploadSchema))
    body: z.infer<typeof confirmDocumentUploadSchema>,
  ) {
    return this.partners.confirmEngineerDocument(
      this.requirePartnerId(user),
      engId,
      body.documentId,
    );
  }
}
