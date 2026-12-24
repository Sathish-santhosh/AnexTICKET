import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  customerDeviceSchema,
  customerDeviceUpdateSchema,
  customerProfileUpdateSchema,
  customerSiteSchema,
  customerSiteUpdateSchema,
  DEVICE_IMPORT_MAX_BYTES,
  siteContactSchema,
} from '@anexticket/shared';
import { CurrentUser, RequirePermissions } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthenticatedPrincipal, RequestMeta } from '../../common/types/auth-principal';
import { CustomersService } from './customers.service';
import { DeviceImportService, UploadedImportFile } from './device-import/device-import.service';

const optionalUuid = z.string().uuid().optional();

@ApiTags('Customer')
@ApiBearerAuth()
@Controller('customers/me')
export class CustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly deviceImport: DeviceImportService,
  ) {}

  @Get()
  @RequirePermissions('customer:read_own')
  @ApiOperation({ summary: 'Own customer profile' })
  getProfile(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.customers.getProfile(user.userId);
  }

  @Patch()
  @RequirePermissions('customer:manage_own')
  @ApiOperation({ summary: 'Update own customer profile' })
  updateProfile(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(customerProfileUpdateSchema)) body: z.infer<typeof customerProfileUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.customers.updateProfile(user.userId, body, meta);
  }

  // Sites -------------------------------------------------------------------

  @Get('sites')
  @RequirePermissions('customer:read_own')
  @ApiOperation({ summary: 'List own sites with contacts, device and open request counts' })
  listSites(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.customers.listSites(user.userId);
  }

  @Post('sites')
  @RequirePermissions('customer:manage_own')
  @ApiOperation({ summary: 'Add a site (map pin required); the first site becomes the default' })
  createSite(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(customerSiteSchema)) body: z.infer<typeof customerSiteSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.customers.createSite(user.userId, body, meta);
  }

  @Get('sites/:siteId')
  @RequirePermissions('customer:read_own')
  getSite(@CurrentUser() user: AuthenticatedPrincipal, @Param('siteId', ParseUUIDPipe) siteId: string) {
    return this.customers.getSite(user.userId, siteId);
  }

  @Patch('sites/:siteId')
  @RequirePermissions('customer:manage_own')
  updateSite(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('siteId', ParseUUIDPipe) siteId: string,
    @Body(new ZodValidationPipe(customerSiteUpdateSchema)) body: z.infer<typeof customerSiteUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.customers.updateSite(user.userId, siteId, body, meta);
  }

  @Delete('sites/:siteId')
  @RequirePermissions('customer:manage_own')
  @ApiOperation({ summary: 'Archive a site (refused while it has open requests)' })
  archiveSite(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('siteId', ParseUUIDPipe) siteId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.customers.archiveSite(user.userId, siteId, meta);
  }

  @Post('sites/:siteId/contacts')
  @RequirePermissions('customer:manage_own')
  addContact(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('siteId', ParseUUIDPipe) siteId: string,
    @Body(new ZodValidationPipe(siteContactSchema)) body: z.infer<typeof siteContactSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.customers.addContact(user.userId, siteId, body, meta);
  }

  @Delete('sites/:siteId/contacts/:contactId')
  @RequirePermissions('customer:manage_own')
  removeContact(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('siteId', ParseUUIDPipe) siteId: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.customers.removeContact(user.userId, siteId, contactId, meta);
  }

  // Devices -----------------------------------------------------------------

  @Get('devices')
  @RequirePermissions('customer:read_own')
  listDevices(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query('siteId', new ZodValidationPipe(optionalUuid)) siteId?: string,
  ) {
    return this.customers.listDevices(user.userId, siteId);
  }

  @Get('devices/import/template')
  @RequirePermissions('customer:manage_own')
  @ApiOperation({ summary: 'Excel template for bulk product upload, with own sites, device types and brands as dropdowns' })
  importTemplate(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.deviceImport.buildTemplate(user.userId);
  }

  @Post('devices/import')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('customer:manage_own')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Bulk upload products from .xlsx or .csv. dryRun=true previews; dryRun=false saves the valid rows' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: DEVICE_IMPORT_MAX_BYTES, files: 1 } }))
  importDevices(
    @CurrentUser() user: AuthenticatedPrincipal,
    @UploadedFile() file: UploadedImportFile,
    @Query('dryRun', new ZodValidationPipe(z.enum(['true', 'false']).default('true'))) dryRun: 'true' | 'false',
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.deviceImport.importDevices(user.userId, file, dryRun !== 'false', meta);
  }

  @Post('devices')
  @RequirePermissions('customer:manage_own')
  createDevice(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(customerDeviceSchema)) body: z.infer<typeof customerDeviceSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.customers.createDevice(user.userId, body, meta);
  }

  @Patch('devices/:deviceId')
  @RequirePermissions('customer:manage_own')
  updateDevice(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('deviceId', ParseUUIDPipe) deviceId: string,
    @Body(new ZodValidationPipe(customerDeviceUpdateSchema)) body: z.infer<typeof customerDeviceUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.customers.updateDevice(user.userId, deviceId, body, meta);
  }

  @Delete('devices/:deviceId')
  @RequirePermissions('customer:manage_own')
  removeDevice(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('deviceId', ParseUUIDPipe) deviceId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.customers.removeDevice(user.userId, deviceId, meta);
  }
}

@ApiTags('Customer')
@ApiBearerAuth()
@Controller('catalog')
export class CatalogController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('ticket:create')
  @ApiOperation({ summary: 'Bookable product lines with issue types, rate card, device types and brands' })
  getCatalog() {
    return this.customers.getCatalog();
  }
}
