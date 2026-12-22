import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { rateCardUpdateSchema } from '@anexticket/shared';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthenticatedPrincipal, RequestMeta } from '../../common/types/auth-principal';
import { RateCardService } from './rate-card.service';

@ApiTags('App & Settings')
@ApiBearerAuth()
@Controller('admin/rate-card')
export class RateCardController {
  constructor(private readonly rateCard: RateCardService) {}

  @Get()
  @RequirePermissions('settings:read')
  @ApiOperation({ summary: 'Full rate card incl. inactive lines (admin)' })
  list() {
    return this.rateCard.list();
  }

  @Put()
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Replace the rate card; omitted lines are deactivated (audited)' })
  replace(
    @Body(new ZodValidationPipe(rateCardUpdateSchema)) body: z.output<typeof rateCardUpdateSchema>,
    @CurrentUser() user: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.rateCard.replace(body, user.userId, meta);
  }
}
