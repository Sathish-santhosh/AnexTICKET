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
import { z } from 'zod';
import {
  confirmDocumentUploadSchema,
  createEngineerSchema,
  partnerCoverageCreateSchema,
  partnerServicesUpdateSchema,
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

  @Post('engineers')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('engineer:manage_own_partner')
  @ApiOperation({ summary: 'Add a field engineer (masked Aadhaar last 4, generates AXE ID & login user)' })
  async createEngineer(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createEngineerSchema)) body: z.infer<typeof createEngineerSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partners.createEngineer(this.requirePartnerId(user), body, user.userId, meta);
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
