import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  ParseUUIDPipe,
  PipeTransform,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AddServiceRangeInput,
  CreateHolidayInput,
  CreateTierInput,
  addServiceRangeSchema,
  createTierSchema,
  CreateIssueTypeInput,
  CreateProductLineInput,
  UpdateIssueTypeInput,
  UpdateProductLineInput,
  createIssueTypeSchema,
  createProductLineSchema,
  updateIssueTypeSchema,
  updateProductLineSchema,
  CreateReportInput,
  DashboardQuery,
  DashboardTrendQuery,
  PRIORITIES,
  Priority,
  ScorecardListQuery,
  UpdateSlaPolicyInput,
  UpdateTemplateInput,
  UpdateTierInput,
  createHolidaySchema,
  createReportSchema,
  dashboardQuerySchema,
  dashboardTrendQuerySchema,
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
import { ProductLinesService } from '../catalog/product-lines.service';
import { TiersService } from '../catalog/tiers.service';
import { ScorecardService } from './scorecard.service';

const ruleValueSchema = z.object({ value: z.record(z.unknown()) });

/** Path codes for product lines and issue types: upper-snake, bounded length. */
class ParseProductCodePipe implements PipeTransform<string, string> {
  constructor(
    private readonly max = 20,
    private readonly min = 2,
  ) {}
  transform(value: string): string {
    const code = String(value ?? '').trim().toUpperCase();
    if (!new RegExp(`^[A-Z][A-Z0-9_]{${this.min - 1},${this.max - 1}}$`).test(code)) {
      throw new AppException('VALIDATION_ERROR', 'Invalid code', HttpStatus.BAD_REQUEST);
    }
    return code;
  }
}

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
    private readonly productLines: ProductLinesService,
    private readonly tiers: TiersService,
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

  @Get('dashboard/trend')
  @RequirePermissions('dashboard:admin_read')
  @ApiOperation({ summary: 'New vs completed requests per day (30), week (12), month (12) or year (5), IST' })
  getTrend(@Query(new ZodValidationPipe(dashboardTrendQuerySchema)) q: DashboardTrendQuery) {
    return this.dashboard.trend(q.bucket);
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

  // ---------------------------------------------------------------------------
  // Products (product lines) and their issue types
  // ---------------------------------------------------------------------------

  @Post('ops-settings/product-lines')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Add a product line (starts with one "General service" issue)' })
  async addProductLine(
    @Body(new ZodValidationPipe(createProductLineSchema)) body: CreateProductLineInput,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.productLines.create(body, user.userId, meta);
    return this.settings.get();
  }

  @Put('ops-settings/product-lines/:code')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Rename, reorder or switch a product line on/off' })
  async updateProductLine(
    @Param('code', new ParseProductCodePipe()) code: string,
    @Body(new ZodValidationPipe(updateProductLineSchema)) body: UpdateProductLineInput,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.productLines.update(code, body, user.userId, meta);
    return this.settings.get();
  }

  @Delete('ops-settings/product-lines/:code')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Delete a product line nobody uses (409 with usage when in use)' })
  async removeProductLine(
    @Param('code', new ParseProductCodePipe()) code: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.productLines.remove(code, user.userId, meta);
    return this.settings.get();
  }

  @Post('ops-settings/product-lines/:code/issue-types')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Add an issue customers can pick for this product line' })
  async addIssueType(
    @Param('code', new ParseProductCodePipe()) code: string,
    @Body(new ZodValidationPipe(createIssueTypeSchema)) body: CreateIssueTypeInput,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.productLines.addIssueType(code, body, user.userId, meta);
    return this.settings.get();
  }

  @Put('ops-settings/issue-types/:code')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Rename an issue, change its default priority or switch it off' })
  async updateIssueType(
    @Param('code', new ParseProductCodePipe(80)) code: string,
    @Body(new ZodValidationPipe(updateIssueTypeSchema)) body: UpdateIssueTypeInput,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.productLines.updateIssueType(code, body, user.userId, meta);
    return this.settings.get();
  }

  @Delete('ops-settings/issue-types/:code')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Delete an issue no request uses' })
  async removeIssueType(
    @Param('code', new ParseProductCodePipe(80)) code: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.productLines.removeIssueType(code, user.userId, meta);
    return this.settings.get();
  }

  @Post('ops-settings/tiers')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Add a partner tier' })
  async addTier(
    @Body(new ZodValidationPipe(createTierSchema)) body: CreateTierInput,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.tiers.createTier(body, user.userId, meta);
    return this.settings.get();
  }

  @Put('ops-settings/tiers/:code')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Update tier name, defaults or switch it on/off' })
  async updateTier(
    @Param('code', new ParseProductCodePipe(20, 1)) code: string,
    @Body(new ZodValidationPipe(updateTierSchema)) body: UpdateTierInput,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.tiers.updateTier(code, body, user.userId, meta);
    return this.settings.get();
  }

  @Delete('ops-settings/tiers/:code')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Delete a tier no partner or certificate uses (409 when in use)' })
  async removeTier(
    @Param('code', new ParseProductCodePipe(20, 1)) code: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.tiers.deleteTier(code, user.userId, meta);
    return this.settings.get();
  }

  @Post('ops-settings/service-ranges')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Add a service range option (km)' })
  async addRange(
    @Body(new ZodValidationPipe(addServiceRangeSchema)) body: AddServiceRangeInput,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.tiers.addRange(body.km, user.userId, meta);
    return this.settings.get();
  }

  @Delete('ops-settings/service-ranges/:km')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Remove a service range option no partner uses' })
  async removeRange(
    @Param('km', new ParseIntPipe()) km: number,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.tiers.removeRange(km, user.userId, meta);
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
