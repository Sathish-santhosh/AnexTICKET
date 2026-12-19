import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { withMeta } from '../../common/interceptors/response-envelope.interceptor';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthenticatedPrincipal, RequestMeta } from '../../common/types/auth-principal';
import { UsersService } from './users.service';

const suspendSchema = z.object({
  reason: z.string().trim().min(5, 'Provide a reason (min 5 chars)').max(400),
});

@ApiTags('Admin - Users')
@ApiBearerAuth()
@Controller('admin/users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermissions('admin_users:manage')
  @ApiOperation({ summary: 'List platform users and roles (Super Admin)' })
  async list(@Query('page') pageRaw?: string, @Query('limit') limitRaw?: string) {
    const page = Math.max(1, Number(pageRaw) || 1);
    const limit = Math.min(100, Math.max(1, Number(limitRaw) || 25));
    const { items, total } = await this.usersService.listUsers({ page, limit });
    return withMeta(items, { page, limit, total });
  }

  @Post(':id/suspend')
  @RequirePermissions('admin_users:manage')
  @ApiOperation({ summary: 'Suspend user and revoke all active sessions immediately' })
  async suspend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(suspendSchema)) body: { reason: string },
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.usersService.suspendUser(id, actor.userId, body.reason, meta);
  }

  @Post(':id/reactivate')
  @RequirePermissions('admin_users:manage')
  @ApiOperation({ summary: 'Reactivate a suspended user account' })
  async reactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.usersService.reactivateUser(id, actor.userId, meta);
  }
}
