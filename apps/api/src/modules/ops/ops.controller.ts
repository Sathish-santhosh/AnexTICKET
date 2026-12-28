import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CreateHolidayInput,
  CreateReportInput,
  DashboardQuery,
  PARTNER_TIERS,
  PRIORITIES,
  PartnerTier,
  Priority,
  ScorecardListQuery,
  UpdateSlaPolicyInput,
  UpdateTemplateInput,
  UpdateTierInput,
  createHolidaySchema,
  createReportSchema,
  dashboardQuerySchema,
  scorecardListQuerySchema,
  updateSlaPolicySchema,
  updateTemplateSchema,
  updateTierSchema,
} from '@anexticket/shared';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AppException } from '../../common/exceptions/app-exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthenticatedPrincipal, RequestMeta } from '../../common/types/auth-principal';
import { ControlCentreService } from './control-centre.service';
import { OpsDashboardService } from './dashboard.service';
import { EDITABLE_RULE_KEYS, EditableRuleKey, OpsSettingsService } from './ops-settings.service';
import { ReportsService } from './reports.service';
import { ScorecardService } from './scorecard.service';

const ruleValueSchema = z.object({ value: z.record(z.unknown()) });

@ApiTags('Admin operations (Phase 5)')
@ApiBearerAuth()
@Controller('admin')
export class AdminOpsController {
  constructor(
    private readonly controlCentre: ControlCentreService,
    private readonly dashboard: OpsDashboardService,
    private readonly scorecards: ScorecardService,
    private readonly reports: ReportsService,
    private readonly settings: OpsSettingsService,
  ) {}

  @Get('control-centre')
  @RequirePermissions('ticket:read_all')
  @ApiOperation({ summary: 'Live counters and the "needs action now" list' })
  getControlCentre() {
    return this.controlCentre.get();
  }

  @Get('dashboard/summary')
  @RequirePermissions('dashboard:admin_read')
  @ApiOperation({ summary: 'Period totals, daily trend, by priority and by state' })
  getSummary(@Query(new ZodValidationPipe(dashboardQuerySchema)) q: DashboardQuery) {
    return this.dashboard.summary(q.days);
  }

  @Get('dashboard/map')
  @RequirePermissions('dashboard:admin_read')
  @ApiOperation({ summary: 'Open requests by pincode and active partner coverage, for the India map' })
  getMap() {
    return this.dashboard.map();
  }

  @Get('dashboard/ticket-pins')
  @RequirePermissions('dashboard:admin_read')
  @ApiOperation({ summary: 'Open tickets at their site, each with its 5 nearest approved partners, for the linked dashboard maps' })
  getTicketPins() {
    return this.dashboard.ticketPins();
  }

  @Get('dashboard/coverage-gaps')
  @RequirePermissions('dashboard:admin_read')
  @ApiOperation({ summary: 'Pincodes with demand that no approved, active partner covers' })
  getCoverageGaps(@Query(new ZodValidationPipe(dashboardQuerySchema)) q: DashboardQuery) {
    return this.dashboard.coverageGaps(q.days);
  }

  @Get('partner-scorecards')
  @RequirePermissions('reports:read')
  @ApiOperation({ summary: 'Latest nightly partner scorecards' })
  listScorecards(@Query(new ZodValidationPipe(scorecardListQuerySchema)) q: ScorecardListQuery) {
    return this.scorecards.list(q);
  }

  @Post('partner-scorecards/recompute')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('reports:export')
  @ApiOperation({ summary: "Recompute today's scorecards now (normally nightly)" })
  async recompute(@CurrentUser() _user: AuthenticatedPrincipal) {
    const partners = await this.scorecards.computeAll();
    return { partners };
  }

  @Post('reports')
  @RequirePermissions('reports:export')
  @ApiOperation({ summary: 'Queue an export (XLSX or CSV); poll the list for status' })
  createReport(
    @Body(new ZodValidationPipe(createReportSchema)) body: CreateReportInput,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.reports.create(body, user.userId, meta);
  }

  @Get('reports')
  @RequirePermissions('reports:read')
  @ApiOperation({ summary: 'Latest 50 exports' })
  listReports() {
    return this.reports.list();
  }

  @Get('reports/:reportId/download')
  @RequirePermissions('reports:export')
  @ApiOperation({ summary: 'Short-lived download link for a finished export (audited)' })
  downloadReport(
    @Param('reportId', new ParseUUIDPipe()) reportId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.reports.downloadUrl(reportId, user.userId, meta);
  }

  // ---------------------------------------------------------------------------
  // Settings screens
  // ---------------------------------------------------------------------------

  @Get('ops-settings')
  // settings:read is held by every role (customers too): this screen is admin-only
  @RequirePermissions('dashboard:admin_read')
  @ApiOperation({ summary: 'SLA policies, holidays, tiers, templates and rule knobs' })
  getSettings() {
    return this.settings.get();
  }

  @Put('ops-settings/sla-policies/:priority')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Update one SLA policy (applies to new requests)' })
  async updateSla(
    @Param('priority', new ParseEnumPipe(PRIORITIES)) priority: Priority,
    @Body(new ZodValidationPipe(updateSlaPolicySchema)) body: UpdateSlaPolicyInput,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.settings.updateSlaPolicy(priority, body, user.userId, meta);
    return this.settings.get();
  }

  @Post('ops-settings/holidays')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Add a national or state holiday (pauses business-hours SLA clocks)' })
  async addHoliday(
    @Body(new ZodValidationPipe(createHolidaySchema)) body: CreateHolidayInput,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.settings.createHoliday(body, user.userId, meta);
    return this.settings.get();
  }

  @Delete('ops-settings/holidays/:holidayId')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Remove a holiday' })
  async removeHoliday(
    @Param('holidayId', new ParseUUIDPipe()) holidayId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.settings.deleteHoliday(holidayId, user.userId, meta);
    return this.settings.get();
  }

  @Put('ops-settings/tiers/:code')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Update tier defaults' })
  async updateTier(
    @Param('code', new ParseEnumPipe(PARTNER_TIERS)) code: PartnerTier,
    @Body(new ZodValidationPipe(updateTierSchema)) body: UpdateTierInput,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.settings.updateTier(code, body, user.userId, meta);
    return this.settings.get();
  }

  @Put('ops-settings/templates/:templateId')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Edit a notification template' })
  async updateTemplate(
    @Param('templateId', new ParseUUIDPipe()) templateId: string,
    @Body(new ZodValidationPipe(updateTemplateSchema)) body: UpdateTemplateInput,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.settings.updateTemplate(templateId, body, user.userId, meta);
    return this.settings.get();
  }

  @Put('ops-settings/rules/:key')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Update ops, complaint, scorecard or auto-close rules' })
  async updateRules(
    @Param('key') key: string,
    @Body(new ZodValidationPipe(ruleValueSchema)) body: z.infer<typeof ruleValueSchema>,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    if (!(EDITABLE_RULE_KEYS as readonly string[]).includes(key)) {
      throw new AppException('SETTING_NOT_FOUND', `Setting '${key}' cannot be edited here`, HttpStatus.NOT_FOUND);
    }
    await this.settings.updateRules(key as EditableRuleKey, body.value, user.userId, meta);
    return this.settings.get();
  }
}

@ApiTags('Partner desk')
@ApiBearerAuth()
@Controller('partner/me')
export class PartnerScorecardController {
  constructor(private readonly scorecards: ScorecardService) {}

  @Get('scorecard')
  @RequirePermissions('dashboard:partner_read')
  @ApiOperation({ summary: 'Your latest performance scorecard' })
  get(@CurrentUser() user: AuthenticatedPrincipal) {
    if (user.userType !== 'PARTNER_USER' || !user.partnerId) {
      throw new AppException('FORBIDDEN', 'Partner account context required', HttpStatus.FORBIDDEN);
    }
    return this.scorecards.forPartner(user.partnerId);
  }
}
