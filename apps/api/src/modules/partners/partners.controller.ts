import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { subject } from '@casl/ability';
import { KybCheckType } from '@prisma/client';
import { z } from 'zod';
import {
  adminApprovePartnerSchema,
  adminAssignTierSchema,
  adminCreatePartnerSchema,
  adminRejectPartnerSchema,
  adminRequestInfoSchema,
  adminSuspendPartnerSchema,
  confirmDocumentUploadSchema,
  partnerCoverageCreateSchema,
  partnerFinancialsSchema,
  presignPartnerDocumentSchema,
  reviewDocumentSchema,
  reviewFinancialsSchema,
  runKybChecksSchema,
  verifyEngineerSchema,
} from '@anexticket/shared';
import { CurrentUser, RequirePermissions } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AppException } from '../../common/exceptions/app-exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthenticatedPrincipal, RequestMeta } from '../../common/types/auth-principal';
import { CaslAbilityFactory } from '../auth/casl-ability.factory';
import { PartnerOnboardingService } from '../partner-onboarding/partner-onboarding.service';
import {
  AdminApprovePartnerDto,
  AdminCreatePartnerDto,
  AdminRejectPartnerDto,
} from './partners.dto';
import { PartnersService } from './partners.service';

@ApiTags('Admin - Partners')
@ApiBearerAuth()
@Controller('admin')
export class PartnersController {
  constructor(
    private readonly partnersService: PartnersService,
    private readonly onboardingService: PartnerOnboardingService,
    private readonly casl: CaslAbilityFactory,
  ) {}

  @Get('partners')
  @RequirePermissions('partner:read_all')
  @ApiOperation({ summary: 'List registered service partners with approval status filter' })
  async list(@Query('status') status?: string) {
    return this.partnersService.listPartners({ status });
  }

  @Get('partner-tiers')
  @RequirePermissions('partner:read_all')
  @ApiOperation({ summary: 'List configured partner tier definitions (A/B/C)' })
  async listTiers() {
    return this.partnersService.listTiers();
  }

  @Get('partners/:id')
  @RequirePermissions('partner:read_all')
  @ApiOperation({ summary: 'Get full partner verification dossier (excludes financial figures)' })
  async getDossier(@Param('id', ParseUUIDPipe) id: string) {
    return this.onboardingService.getDossier(id);
  }

  @Get('partners/:id/financials')
  @RequirePermissions('financial:view')
  @ApiOperation({ summary: 'View partner financial details (Verification Officer / Super Admin; audited)' })
  async getFinancials(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    const ability = this.casl.createForUser(actor);
    if (!ability.can('viewFinancials', subject('PartnerFinancial', { partnerId: id }))) {
      throw new AppException(
        'FORBIDDEN',
        'You are not permitted to view partner financial records',
        HttpStatus.FORBIDDEN,
      );
    }
    return this.onboardingService.getFinancialsMasked(id, actor.userId, meta, true);
  }

  @Put('partners/:id/financials/review')
  @RequirePermissions('financial:review')
  @ApiOperation({ summary: 'Record manual financial review figures & decision' })
  async reviewFinancials(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewFinancialsSchema))
    body: z.infer<typeof reviewFinancialsSchema>,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partnersService.reviewFinancials(id, body, actor.userId, meta);
  }

  @Post('partners')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('partner:approve')
  @ApiOperation({ summary: 'Create a service partner directly (auto-approved immediately)' })
  @ApiBody({ type: AdminCreatePartnerDto })
  async create(
    @Body(new ZodValidationPipe(adminCreatePartnerSchema))
    body: z.infer<typeof adminCreatePartnerSchema>,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partnersService.createPartnerAutoApproved(body, actor.userId, meta);
  }

  @Post('partners/:id/kyb/run')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('partner:approve')
  @ApiOperation({ summary: 'Run KYB checks (failed/unavailable routes to MANUAL_REVIEW, never auto-reject)' })
  async runKyb(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(runKybChecksSchema)) body: z.infer<typeof runKybChecksSchema>,
  ) {
    return this.onboardingService.runKybChecks(id, body.checkTypes as KybCheckType[] | undefined);
  }

  @Post('partners/:id/request-info')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('partner:approve')
  @ApiOperation({ summary: 'Request additional info/documents from applicant' })
  async requestInfo(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(adminRequestInfoSchema)) body: z.infer<typeof adminRequestInfoSchema>,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partnersService.requestInfo(id, body.message, actor.userId, meta);
  }

  @Post('partners/:id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('partner:approve')
  @ApiOperation({ summary: 'Approve a pending partner registration and unlock login' })
  @ApiBody({ type: AdminApprovePartnerDto })
  async approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(adminApprovePartnerSchema))
    body: z.infer<typeof adminApprovePartnerSchema>,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partnersService.approvePartner(id, body, actor.userId, meta);
  }

  @Post('partners/:id/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('partner:approve')
  @ApiOperation({ summary: 'Reject a pending partner registration with reason' })
  @ApiBody({ type: AdminRejectPartnerDto })
  async reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(adminRejectPartnerSchema))
    body: z.infer<typeof adminRejectPartnerSchema>,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partnersService.rejectPartner(id, body.reason, actor.userId, meta);
  }

  @Post('partners/:id/suspend')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('partner:suspend')
  @ApiOperation({ summary: 'Suspend an active partner and revoke all partner sessions immediately' })
  async suspend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(adminSuspendPartnerSchema))
    body: z.infer<typeof adminSuspendPartnerSchema>,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partnersService.suspendPartner(id, body.reason, actor.userId, meta);
  }

  @Post('partners/:id/reactivate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('partner:suspend')
  @ApiOperation({ summary: 'Reactivate a suspended partner' })
  async reactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partnersService.reactivatePartner(id, actor.userId, meta);
  }

  @Put('partners/:id/tier')
  @RequirePermissions('tier:assign')
  @ApiOperation({ summary: 'Assign partner tier (A/B/C) and ticket/radius limits' })
  async assignTier(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(adminAssignTierSchema)) body: z.infer<typeof adminAssignTierSchema>,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partnersService.assignTier(id, body, actor.userId, meta);
  }

  @Post('partners/:id/documents/:docId/review')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('partner:approve')
  @ApiOperation({ summary: 'Approve or reject a partner document (requires scan_status=CLEAN to approve)' })
  async reviewDoc(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('docId', ParseUUIDPipe) docId: string,
    @Body(new ZodValidationPipe(reviewDocumentSchema)) body: z.infer<typeof reviewDocumentSchema>,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partnersService.reviewDocument(id, docId, body, actor.userId, meta);
  }

  // ---- Admin onboarding on behalf of a partner (Add Partner wizard): documents, bank, coverage ----

  @Post('partners/:id/documents/presign')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('partner:approve')
  @ApiOperation({ summary: 'Presign an S3 upload of a KYB document for this partner (admin on behalf)' })
  async adminPresignDoc(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(presignPartnerDocumentSchema)) body: z.infer<typeof presignPartnerDocumentSchema>,
    @CurrentUser() actor: AuthenticatedPrincipal,
  ) {
    await this.partnersService.assertPartnerExists(id);
    return this.onboardingService.presignDocument(id, actor.userId, body);
  }

  @Post('partners/:id/documents/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('partner:approve')
  @ApiOperation({ summary: 'Confirm an admin-uploaded partner document (magic-byte + malware scan)' })
  async adminConfirmDoc(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(confirmDocumentUploadSchema)) body: z.infer<typeof confirmDocumentUploadSchema>,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.onboardingService.confirmDocument(id, actor.userId, body.documentId, meta);
  }

  @Put('partners/:id/financials')
  @RequirePermissions('partner:approve')
  @ApiOperation({ summary: 'Save bank & financials for this partner (account number encrypted, masked in responses)' })
  async adminUpsertFinancials(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(partnerFinancialsSchema)) body: z.infer<typeof partnerFinancialsSchema>,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.partnersService.assertPartnerExists(id);
    return this.onboardingService.upsertFinancials(id, actor.userId, body, meta);
  }

  @Post('partners/:id/coverage')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('partner:approve')
  @ApiOperation({ summary: 'Add a service coverage PIN code + radius for this partner' })
  async adminAddCoverage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(partnerCoverageCreateSchema)) body: z.infer<typeof partnerCoverageCreateSchema>,
  ) {
    await this.partnersService.assertPartnerExists(id);
    return this.onboardingService.addCoverage(id, body);
  }

  @Get('partners/:id/documents/:docId/download')
  @RequirePermissions('partner:read_all')
  @ApiOperation({ summary: 'Get 5-minute presigned S3 download URL for a CLEAN document' })
  async downloadDoc(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('docId', ParseUUIDPipe) docId: string,
  ) {
    return this.partnersService.getDocumentDownloadUrl(id, docId);
  }

  @Get('engineers')
  @RequirePermissions('partner:read_all')
  @ApiOperation({ summary: 'List field engineers across all partners (read-only for admins)' })
  async listEngineers(@Query('status') status?: string) {
    return this.partnersService.listAllEngineers(status);
  }

  @Get('engineers/:id')
  @RequirePermissions('partner:read_all')
  @ApiOperation({ summary: 'Full engineer profile: KYC (masked), documents, partner, account and jobs' })
  async engineerDetail(@Param('id', ParseUUIDPipe) id: string) {
    return this.partnersService.getEngineerDetail(id);
  }

  @Post('engineers/:id/verify')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('engineer:verify')
  @ApiOperation({ summary: 'Verify, reject, or suspend a field engineer profile' })
  async verifyEngineer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(verifyEngineerSchema)) body: z.infer<typeof verifyEngineerSchema>,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.partnersService.verifyEngineer(id, body, actor.userId, meta);
  }
}
