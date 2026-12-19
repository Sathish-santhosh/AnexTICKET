import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  adminApprovePartnerSchema,
  adminCreatePartnerSchema,
  adminRejectPartnerSchema,
} from '@anexticket/shared';
import { CurrentUser, RequirePermissions } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthenticatedPrincipal, RequestMeta } from '../../common/types/auth-principal';
import {
  AdminApprovePartnerDto,
  AdminCreatePartnerDto,
  AdminRejectPartnerDto,
} from './partners.dto';
import { PartnersService } from './partners.service';

@ApiTags('Admin - Partners')
@ApiBearerAuth()
@Controller('admin/partners')
export class PartnersController {
  constructor(private readonly partnersService: PartnersService) {}

  @Get()
  @RequirePermissions('partner:read_all')
  @ApiOperation({ summary: 'List registered service partners with approval status filter' })
  async list(@Query('status') status?: string) {
    return this.partnersService.listPartners({ status });
  }

  @Post()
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

  @Post(':id/approve')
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

  @Post(':id/reject')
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
}
