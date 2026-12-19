import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import { GeoService } from './geo.service';

@ApiTags('Geo')
@ApiBearerAuth()
@Controller('geo/pincodes')
export class GeoController {
  constructor(private readonly geoService: GeoService) {}

  @Get()
  @RequirePermissions('geo:read')
  @ApiOperation({ summary: 'Search Indian pincodes from PostGIS reference table' })
  @ApiQuery({ name: 'q', required: false })
  search(@Query('q') q = '') {
    return this.geoService.searchPincodes(q);
  }

  @Get(':pincode')
  @RequirePermissions('geo:read')
  @ApiOperation({ summary: 'Lookup exact 6-digit Indian pincode with coordinates' })
  find(@Param('pincode') pincode: string) {
    return this.geoService.findByPincode(pincode);
  }
}
