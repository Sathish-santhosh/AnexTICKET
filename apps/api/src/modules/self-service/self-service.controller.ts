import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  accountUpdateSchema,
  changePasswordSchema,
  partnerChangeRequestSchema,
  partnerContactUpdateSchema,
  PARTNER_INSIGHT_DAYS,
} from '@anexticket/shared';
import { AllowPendingPasswordChange, AuthenticatedOnly, CurrentUser, RequirePermissions } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AppException } from '../../common/exceptions/app-exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthenticatedPrincipal, RequestMeta } from '../../common/types/auth-principal';
import { AccountService } from './account.service';
import { EngineerInsightsService } from './engineer-insights.service';
import { PartnerInsightsService } from './partner-insights.service';
import { PartnerProfileService } from './partner-profile.service';

export function requirePartnerId(user: AuthenticatedPrincipal): string {
  if (user.userType !== 'PARTNER_USER' || !user.partnerId) {
    throw new AppException('FORBIDDEN', 'Partner account context required', HttpStatus.FORBIDDEN);
  }
  return user.partnerId;
}

function requireEngineerUser(user: AuthenticatedPrincipal): string {
  if (user.userType !== 'ENGINEER') {
    throw new AppException('FORBIDDEN', 'Engineer account context required', HttpStatus.FORBIDDEN);
  }
  return user.userId;
}

@ApiTags('Partner desk')
@ApiBearerAuth()
@Controller('partner/me')
export class PartnerInsightsController {
  constructor(
    private readonly insights: PartnerInsightsService,
    private readonly profile: PartnerProfileService,
  ) {}

  @Get('dashboard')
  @RequirePermissions('dashboard:partner_read')
  @ApiOperation({ summary: 'Your company at a glance: engineers, requests, SLA, ratings and a 6-month trend' })
  dashboard(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.insights.dashboard(requirePartnerId(user));
  }

  @Get('insights')
  @RequirePermissions('dashboard:partner_read')
  @ApiOperation({ summary: 'Performance charts: daily received/completed, ratings, SLA by priority, product mix (7, 30 or 90 days)' })
  performanceInsights(@CurrentUser() user: AuthenticatedPrincipal, @Query('days') days?: string) {
    const n = Number(days ?? 30);
    const safe = (PARTNER_INSIGHT_DAYS as readonly number[]).includes(n) ? n : 30;
    return this.insights.insights(requirePartnerId(user), safe);
  }

  @Patch('contact')
  @RequirePermissions('partner:manage_own')
  @ApiOperation({ summary: 'Change company contact email, phone or address (legal identity needs a change request)' })
  updateContact(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(partnerContactUpdateSchema)) body: z.output<typeof partnerContactUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.profile.updateContact(requirePartnerId(user), user.userId, body, meta);
  }

  @Post('change-requests')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @RequirePermissions('partner:read_own')
  @ApiOperation({ summary: 'Ask AnexSECURE to change verified company details (legal name, GSTIN, PAN …)' })
  requestChange(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(partnerChangeRequestSchema)) body: z.output<typeof partnerChangeRequestSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.profile.requestChange(requirePartnerId(user), user.userId, body, meta);
  }
}

@ApiTags('Engineer')
@ApiBearerAuth()
@Controller('engineer/me')
export class EngineerSelfController {
  constructor(private readonly insights: EngineerInsightsService) {}

  @Get('stats')
  @RequirePermissions('ticket:read_assigned')
  @ApiOperation({ summary: 'Your jobs today, completions, rating and on-time rate' })
  stats(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.insights.stats(requireEngineerUser(user));
  }

  @Get('profile')
  @RequirePermissions('ticket:read_assigned')
  @ApiOperation({ summary: 'Your engineer ID, service desk, skills and documents' })
  profile(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.insights.profile(requireEngineerUser(user));
  }
}

@ApiTags('Account')
@ApiBearerAuth()
@Controller('account')
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Get('settings')
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Your account settings' })
  settings(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.account.settings(user.userId);
  }

  @Patch('settings')
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Change your display name or language' })
  update(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(accountUpdateSchema)) body: z.output<typeof accountUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.account.update(user.userId, body, meta);
  }

  @Post('password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @AuthenticatedOnly()
  @AllowPendingPasswordChange()
  @ApiOperation({ summary: 'Set or change your password; signs out every session' })
  changePassword(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(changePasswordSchema)) body: z.output<typeof changePasswordSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.account.changePassword(user.userId, body, meta);
  }
}
