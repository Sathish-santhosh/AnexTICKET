import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { isUserGroup, USER_GROUPS } from '@anexticket/shared';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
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
  @ApiOperation({ summary: 'List people with search, role group and status filters' })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'group', required: false, enum: USER_GROUPS })
  @ApiQuery({ name: 'status', required: false, enum: UserStatus })
  async list(
    @Query('page') pageRaw?: string,
    @Query('limit') limitRaw?: string,
    @Query('q') q?: string,
    @Query('group') groupRaw?: string,
    @Query('status') statusRaw?: string,
  ) {
    const page = Math.max(1, Number(pageRaw) || 1);
    const limit = Math.min(100, Math.max(1, Number(limitRaw) || 25));
    const status = Object.values(UserStatus).includes(statusRaw as UserStatus) ? (statusRaw as UserStatus) : undefined;
    const { items, total } = await this.usersService.listUsers({
      page,
      limit,
      q: q?.slice(0, 120),
      group: isUserGroup(groupRaw) ? groupRaw : undefined,
      status,
    });
    return withMeta(items, { page, limit, total });
  }

  @Get('summary')
  @RequirePermissions('admin_users:manage')
  @ApiOperation({ summary: 'People totals by role group and status' })
  async summary() {
    return this.usersService.summary();
  }

  @Get(':id')
  @RequirePermissions('admin_users:manage')
  @ApiOperation({ summary: 'Full detail of one person: profile, organisation, sessions, sign-ins, activity' })
  async detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.usersService.getUserDetail(id);
  }

  @Post(':id/revoke-sessions')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('admin_users:manage')
  @ApiOperation({ summary: 'Sign the person out of every device' })
  async revokeSessions(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.usersService.revokeSessions(id, actor.userId, meta);
  }

  @Post(':id/unlock')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('admin_users:manage')
  @ApiOperation({ summary: 'Clear a lock-out after too many wrong passwords' })
  async unlock(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.usersService.unlockUser(id, actor.userId, meta);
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
