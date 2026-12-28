import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { updateSettingSchema } from '@anexticket/shared';
import { z } from 'zod';
import { CurrentUser, Public, RequirePermissions } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthenticatedPrincipal, RequestMeta } from '../../common/types/auth-principal';
import { SettingsService } from './settings.service';
import { ProductLinesService } from '../catalog/product-lines.service';
import { TiersService } from '../catalog/tiers.service';

@ApiTags('App & Settings')
@Controller()
export class SettingsController {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly productLines: ProductLinesService,
    private readonly tiers: TiersService,
  ) {}

  @Public()
  @Get('app/config')
  @ApiOperation({ summary: 'Public bootstrap config (min versions, support info, feature flags)' })
  async getAppConfig() {
    return { ...this.settingsService.getAppConfig(), productLines: await this.productLines.activeCodes() };
  }

  @Public()
  @Get('catalog/product-lines')
  @ApiOperation({ summary: 'Active product lines for pickers (sign-up, requests, filters)' })
  getProductLines() {
    return this.productLines.active();
  }

  @Public()
  @Get('catalog/service-ranges')
  @ApiOperation({ summary: 'Service range options (km) partners can pick' })
  getServiceRanges() {
    return this.tiers.rangeOptions();
  }

  @Get('settings/master-data')
  @ApiBearerAuth()
  @RequirePermissions('settings:read')
  @ApiOperation({ summary: 'Read active categories, issues, devices, brands, SLA & dispatch policies' })
  getMasterData() {
    return this.settingsService.getMasterData();
  }

  @Get('admin/overview')
  @ApiBearerAuth()
  @RequirePermissions('dashboard:admin_read')
  @ApiOperation({ summary: 'Admin overview counts and latest audit events' })
  getAdminOverview() {
    return this.settingsService.getAdminSummary();
  }

  @Get('admin/overview/maps')
  @ApiBearerAuth()
  @RequirePermissions('dashboard:admin_read')
  @ApiOperation({ summary: 'Geo coordinates for Partner & Customer India maps and analytics breakdown' })
  getAdminGeoOverview() {
    return this.settingsService.getAdminGeoOverview();
  }

  @Put('admin/settings/:key')
  @ApiBearerAuth()
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Update configurable platform policy JSON (Super Admin, audited)' })
  updateSetting(
    @Param('key') key: string,
    @Body(new ZodValidationPipe(updateSettingSchema)) body: z.infer<typeof updateSettingSchema>,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.settingsService.updateSetting(key, body, user.userId, meta);
  }
}
