import { Global, Injectable, Logger, Module } from '@nestjs/common';
import {
  AUTO_CLOSE_HOURS,
  ComplaintRules,
  DEFAULT_COMPLAINT_RULES,
  DEFAULT_OPS_RULES,
  DEFAULT_SCORECARD_RULES,
  OpsRules,
  ScorecardRules,
  autoCloseRulesSchema,
  complaintRulesSchema,
  opsRulesSchema,
  scorecardRulesSchema,
} from '@anexticket/shared';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';

const CACHE_MS = 30_000;

/**
 * Phase 5: configurable rules read from app_settings with a short cache.
 * A missing or invalid row falls back to the built-in default, so a bad edit
 * can never stop the sweeper or the request flow.
 */
@Injectable()
export class RulesService {
  private readonly logger = new Logger(RulesService.name);
  private readonly cache = new Map<string, { at: number; value: unknown }>();

  constructor(private readonly prisma: PrismaService) {}

  /** Drop cached values (called after an admin edits a setting). */
  invalidate(key?: string): void {
    if (key) this.cache.delete(key);
    else this.cache.clear();
  }

  private async read<T>(key: string, schema: z.ZodType<T>, fallback: T): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as T;
    let value = fallback;
    const row = await this.prisma.appSetting.findUnique({ where: { key } });
    if (row) {
      const parsed = schema.safeParse(row.value);
      if (parsed.success) value = parsed.data;
      else this.logger.warn(`Setting '${key}' is invalid; using defaults`);
    }
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  ops(): Promise<OpsRules> {
    return this.read('ops_rules', opsRulesSchema, DEFAULT_OPS_RULES);
  }

  complaints(): Promise<ComplaintRules> {
    return this.read('complaint_rules', complaintRulesSchema, DEFAULT_COMPLAINT_RULES);
  }

  scorecard(): Promise<ScorecardRules> {
    return this.read('scorecard_rules', scorecardRulesSchema as unknown as z.ZodType<ScorecardRules>, DEFAULT_SCORECARD_RULES);
  }

  /** Hours after completion before an unrated request closes itself (ticket_rules.closureWindowHours). */
  async closureWindowHours(): Promise<number> {
    const r = await this.read(
      'ticket_rules',
      autoCloseRulesSchema as unknown as z.ZodType<{ closureWindowHours: number }>,
      { closureWindowHours: AUTO_CLOSE_HOURS },
    );
    return r.closureWindowHours;
  }
}

@Global()
@Module({
  providers: [RulesService],
  exports: [RulesService],
})
export class RulesModule {}
