import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import { withMeta } from '../../common/interceptors/response-envelope.interceptor';
import { ActorGroup, isUserGroup } from '@anexticket/shared';
import { AuditService } from './audit.service';

/** YYYY-MM-DD (or any ISO) → Date; `endOfDay` makes a bare day inclusive. */
function parseDay(raw: string | undefined, endOfDay: boolean): Date | undefined {
  if (!raw) return undefined;
  const bareDay = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const d = new Date(bareDay ? `${raw}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+05:30` : raw);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

@ApiTags('Admin - Audit')
@ApiBearerAuth()
@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'List immutable audit logs with search and filters' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'q', required: false, type: String, description: 'Action, entity, record id, person, email, phone or IP' })
  @ApiQuery({ name: 'action', required: false, type: String })
  @ApiQuery({ name: 'entity', required: false, type: String })
  @ApiQuery({ name: 'group', required: false, enum: ['ADMIN', 'PARTNER', 'ENGINEER', 'CUSTOMER', 'SYSTEM'] })
  @ApiQuery({ name: 'from', required: false, type: String, description: 'ISO date (inclusive)' })
  @ApiQuery({ name: 'to', required: false, type: String, description: 'ISO date (inclusive)' })
  async list(
    @Query('page') pageRaw?: string,
    @Query('limit') limitRaw?: string,
    @Query('action') action?: string,
    @Query('entity') entity?: string,
    @Query('q') q?: string,
    @Query('group') groupRaw?: string,
    @Query('from') fromRaw?: string,
    @Query('to') toRaw?: string,
  ) {
    const page = Math.max(1, Number(pageRaw) || 1);
    const limit = Math.min(100, Math.max(1, Number(limitRaw) || 25));
    const group: ActorGroup | undefined =
      groupRaw === 'SYSTEM' ? 'SYSTEM' : isUserGroup(groupRaw) ? groupRaw : undefined;
    const from = parseDay(fromRaw, false);
    const to = parseDay(toRaw, true);
    const { items, total } = await this.auditService.list({
      page,
      limit,
      action: action?.slice(0, 120),
      entity: entity?.slice(0, 80),
      q: q?.slice(0, 120),
      group,
      from,
      to,
    });
    return withMeta(items, { page, limit, total });
  }

  @Get('summary')
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'Audit totals by role group, entity and top actions' })
  async summary() {
    return this.auditService.summary();
  }

  @Get('verify')
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'Verify SHA-256 hash-chain integrity of audit logs' })
  async verify() {
    return this.auditService.verifyChainIntegrity(1000);
  }
}
