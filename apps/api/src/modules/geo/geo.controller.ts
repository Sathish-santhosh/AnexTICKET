import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public, RequirePermissions } from '../../common/decorators/auth.decorators';
import { GeoService } from './geo.service';

@ApiTags('Geo')
@Controller('geo')
export class GeoController {
  constructor(private readonly geoService: GeoService) {}

  @Public()
  @Get('public/pincodes')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Public all-India pincode/locality search (registration & address auto-fill)' })
  @ApiQuery({ name: 'q', required: false })
  publicSearch(@Query('q') q = '') {
    const clean = q.trim();
    if (clean.length < 3) return [];
    return this.geoService.searchPincodes(clean, 20);
  }

  @Public()
  @Get('public/pincodes/:pincode')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Public exact 6-digit Indian pincode lookup (India Post live + PostGIS cache)' })
  publicFind(@Param('pincode') pincode: string) {
    return this.geoService.findByPincode(pincode);
  }

  @Get('pincodes')
  @ApiBearerAuth()
  @RequirePermissions('geo:read')
  @ApiOperation({ summary: 'Search Indian pincodes (PostGIS cache + live India Post fallback)' })
  @ApiQuery({ name: 'q', required: false })
  search(@Query('q') q = '') {
    return this.geoService.searchPincodes(q);
  }

  @Get('pincodes/:pincode')
  @ApiBearerAuth()
  @RequirePermissions('geo:read')
  @ApiOperation({ summary: 'Lookup exact 6-digit Indian pincode with coordinates (PostGIS cache + live India Post)' })
  find(@Param('pincode') pincode: string) {
    return this.geoService.findByPincode(pincode);
  }
}
