import { Controller, Get, HttpStatus, Res, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Public } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';

@ApiTags('Health')
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get('live')
  @ApiOperation({ summary: 'Liveness probe (process health)' })
  live() {
    return {
      status: 'ok',
      service: 'anexticket-api',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe (PostgreSQL/PostGIS & Valkey)' })
  async ready(@Res({ passthrough: true }) res: Response) {
    const [dbOk, redisOk] = await Promise.all([this.prisma.ping(), this.redis.ping()]);
    const allHealthy = dbOk && redisOk;
    if (!allHealthy) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
    }
    return {
      status: allHealthy ? 'ready' : 'degraded',
      checks: {
        postgres: dbOk ? 'up' : 'down',
        valkey: redisOk ? 'up' : 'down',
      },
      timestamp: new Date().toISOString(),
    };
  }
}
