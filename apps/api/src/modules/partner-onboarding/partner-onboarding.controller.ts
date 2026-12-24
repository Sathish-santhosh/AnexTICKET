import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  completePartnerRegistrationSchema,
  confirmDocumentUploadSchema,
  onboardingSessionSchema,
  partnerCoverageCreateSchema,
  partnerFinancialsSchema,
  partnerMessageSchema,
  partnerOnboardingProfileSchema,
  partnerRegistrationCheckSchema,
  partnerServicesUpdateSchema,
  presignPartnerDocumentSchema,
  savePartnerDraftSchema,
  verifyStagingDocumentSchema,
} from '@anexticket/shared';

const submitOnboardingSchema = z
  .object({ strict: z.boolean().optional(), acceptTerms: z.boolean().optional() })
  .optional();
import { Public } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { RequestMeta } from '../../common/types/auth-principal';
import { OnboardingTokenService } from './onboarding-token.service';
import { PartnerOnboardingService } from './partner-onboarding.service';

/**
 * Restricted onboarding routes for PENDING_REVIEW / DRAFT / INFO_REQUESTED applicants.
 * Uses a separate-audience ES256 onboarding token (NOT accepted on any operational API).
 */
@ApiTags('Partner Onboarding')
@Controller('partner-onboarding')
export class PartnerOnboardingController {
  constructor(
    private readonly onboarding: PartnerOnboardingService,
    private readonly tokens: OnboardingTokenService,
  ) {}

  @Public()
  @Post('check')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Pre-flight check for email, mobile, GSTIN & PAN (zero DB writes)' })
  async checkRegistration(
    @Body(new ZodValidationPipe(partnerRegistrationCheckSchema))
    body: z.infer<typeof partnerRegistrationCheckSchema>,
  ) {
    return this.onboarding.checkRegistrationAvailability(body);
  }

  @Public()
  @Post('draft')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Save validated Tab 1 details as a server-side DRAFT so applicant can resume from any tab',
  })
  async createDraft(
    @Body(new ZodValidationPipe(savePartnerDraftSchema))
    body: z.infer<typeof savePartnerDraftSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.onboarding.createDraft(body, meta);
  }

  @Public()
  @Post('staging/presign')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Presign S3 upload for a document BEFORE creating Partner/User DB rows' })
  async presignStagingDoc(
    @Body(new ZodValidationPipe(presignPartnerDocumentSchema))
    body: z.infer<typeof presignPartnerDocumentSchema>,
  ) {
    return this.onboarding.presignStagingDocument(body);
  }

  @Public()
  @Post('staging/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Run magic-byte & malware scan on a staged S3 document BEFORE submit' })
  async verifyStagingDoc(
    @Body(new ZodValidationPipe(verifyStagingDocumentSchema))
    body: z.infer<typeof verifyStagingDocumentSchema>,
  ) {
    return this.onboarding.verifyStagingDocument(body.stagingToken);
  }

  @Public()
  @Post('register-complete')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Atomically create partner, verified documents, financials & coverage after all checks pass',
  })
  async registerComplete(
    @Body(new ZodValidationPipe(completePartnerRegistrationSchema))
    body: z.infer<typeof completePartnerRegistrationSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.onboarding.registerComplete(body, meta);
  }

  @Public()
  @Post('session')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Start a scoped KYB onboarding session for unapproved partner applicants' })
  async startSession(
    @Body(new ZodValidationPipe(onboardingSessionSchema))
    body: z.infer<typeof onboardingSessionSchema>,
  ) {
    return this.onboarding.createOnboardingSession(body.email, body.password);
  }

  @Public()
  @Get('status')
  @ApiOperation({ summary: 'Get applicant onboarding dossier, KYB status, docs & Admin Q&A thread' })
  async getStatus(@Headers('authorization') authHeader: string | undefined) {
    const claims = this.tokens.verifyFromHeader(authHeader);
    return this.onboarding.getDossier(claims.partnerId);
  }

  @Public()
  @Patch('profile')
  @ApiOperation({ summary: 'Step 1: Update company profile details' })
  async updateProfile(
    @Headers('authorization') authHeader: string | undefined,
    @Body(new ZodValidationPipe(partnerOnboardingProfileSchema))
    body: z.infer<typeof partnerOnboardingProfileSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    const claims = this.tokens.verifyFromHeader(authHeader);
    return this.onboarding.updateProfile(claims.partnerId, claims.sub, body, meta);
  }

  @Public()
  @Post('documents/presign')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Step 2: Create S3 presigned POST URL (10 min expiry, max 10 MB)' })
  async presignDoc(
    @Headers('authorization') authHeader: string | undefined,
    @Body(new ZodValidationPipe(presignPartnerDocumentSchema))
    body: z.infer<typeof presignPartnerDocumentSchema>,
  ) {
    const claims = this.tokens.verifyFromHeader(authHeader);
    return this.onboarding.presignDocument(claims.partnerId, claims.sub, body);
  }

  @Public()
  @Post('documents/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Step 2: Confirm S3 upload (runs magic-byte check & malware scan)' })
  async confirmDoc(
    @Headers('authorization') authHeader: string | undefined,
    @Body(new ZodValidationPipe(confirmDocumentUploadSchema))
    body: z.infer<typeof confirmDocumentUploadSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    const claims = this.tokens.verifyFromHeader(authHeader);
    return this.onboarding.confirmDocument(claims.partnerId, claims.sub, body.documentId, meta);
  }

  @Public()
  @Put('financials')
  @ApiOperation({ summary: 'Step 3: Submit bank & turnover details with consent (AES-256-GCM encrypted)' })
  async upsertFinancials(
    @Headers('authorization') authHeader: string | undefined,
    @Body(new ZodValidationPipe(partnerFinancialsSchema))
    body: z.infer<typeof partnerFinancialsSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    const claims = this.tokens.verifyFromHeader(authHeader);
    return this.onboarding.upsertFinancials(claims.partnerId, claims.sub, body, meta);
  }

  @Public()
  @Get('financials')
  @ApiOperation({ summary: 'Step 3: View own masked financial summary (audit logged)' })
  async getFinancials(
    @Headers('authorization') authHeader: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    const claims = this.tokens.verifyFromHeader(authHeader);
    return this.onboarding.getFinancialsMasked(claims.partnerId, claims.sub, meta, false);
  }

  @Public()
  @Put('services')
  @ApiOperation({ summary: 'Step 4a: Update supported AnexGATE product lines' })
  async updateServices(
    @Headers('authorization') authHeader: string | undefined,
    @Body(new ZodValidationPipe(partnerServicesUpdateSchema))
    body: z.infer<typeof partnerServicesUpdateSchema>,
  ) {
    const claims = this.tokens.verifyFromHeader(authHeader);
    return this.onboarding.updateServices(claims.partnerId, body);
  }

  @Public()
  @Post('coverage')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Step 4b: Add pincode + radius coverage (precomputes PostGIS ST_Buffer)' })
  async addCoverage(
    @Headers('authorization') authHeader: string | undefined,
    @Body(new ZodValidationPipe(partnerCoverageCreateSchema))
    body: z.infer<typeof partnerCoverageCreateSchema>,
  ) {
    const claims = this.tokens.verifyFromHeader(authHeader);
    return this.onboarding.addCoverage(claims.partnerId, body);
  }

  @Public()
  @Delete('coverage/:coverageId')
  @ApiOperation({ summary: 'Step 4b: Remove a coverage pincode' })
  async removeCoverage(
    @Headers('authorization') authHeader: string | undefined,
    @Param('coverageId', ParseUUIDPipe) coverageId: string,
  ) {
    const claims = this.tokens.verifyFromHeader(authHeader);
    return this.onboarding.removeCoverage(claims.partnerId, coverageId);
  }

  @Public()
  @Post('submit')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Submit or resubmit onboarding dossier and trigger sandbox KYB checks' })
  async submit(
    @Headers('authorization') authHeader: string | undefined,
    @Body(new ZodValidationPipe(submitOnboardingSchema))
    body: z.infer<typeof submitOnboardingSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    const claims = this.tokens.verifyFromHeader(authHeader);
    return this.onboarding.submitForReview(claims.partnerId, claims.sub, meta, {
      strict: body?.strict === true,
      acceptTerms: body?.acceptTerms === true,
    });
  }

  @Public()
  @Post('messages')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Reply to Admin verification questions (INFO_REQUESTED)' })
  async reply(
    @Headers('authorization') authHeader: string | undefined,
    @Body(new ZodValidationPipe(partnerMessageSchema))
    body: z.infer<typeof partnerMessageSchema>,
  ) {
    const claims = this.tokens.verifyFromHeader(authHeader);
    return this.onboarding.postMessage(claims.partnerId, claims.sub, 'PARTNER', body.message);
  }
}
