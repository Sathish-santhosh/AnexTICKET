import { HttpStatus, Injectable } from '@nestjs/common';
import { PartnerTierCode, Prisma, PriorityLevel } from '@prisma/client';
import {
  CreateHolidayInput,
  HolidayDto,
  OpsSettingsDto,
  PRIORITIES,
  PARTNER_TIERS,
  PartnerTier,
  Priority,
  SETTING_VALUE_SCHEMAS,
  SlaPolicyDto,
  TemplateDto,
  TierDto,
  UpdateSlaPolicyInput,
  UpdateTemplateInput,
  UpdateTierInput,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RulesService } from '../rules/rules.service';

/** Rule keys an admin edits from the settings screens. */
export const EDITABLE_RULE_KEYS = ['ops_rules', 'complaint_rules', 'scorecard_rules', 'ticket_rules'] as const;
export type EditableRuleKey = (typeof EDITABLE_RULE_KEYS)[number];

const HOLIDAY_PAST_DAYS = 30;

/** Phase 5 settings screens: SLA, tiers, holidays, templates and rule knobs. Every change is audited. */
@Injectable()
export class OpsSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rules: RulesService,
  ) {}

  async get(now = new Date()): Promise<OpsSettingsDto> {
    const since = new Date(now.getTime() - HOLIDAY_PAST_DAYS * 24 * 3600 * 1000);
    const [sla, holidays, tiers, templates, ops, complaints, scorecard, closureWindowHours] = await Promise.all([
      this.prisma.slaPolicy.findMany(),
      this.prisma.holidayCalendar.findMany({ where: { date: { gte: since } }, orderBy: [{ date: 'asc' }, { stateCode: 'asc' }] }),
      this.prisma.partnerTier.findMany(),
      this.prisma.notificationTemplate.findMany({ orderBy: [{ code: 'asc' }, { channel: 'asc' }, { language: 'asc' }, { version: 'desc' }] }),
      this.rules.ops(),
      this.rules.complaints(),
      this.rules.scorecard(),
      this.rules.closureWindowHours(),
    ]);
    return {
      slaPolicies: sla
        .sort((a, b) => PRIORITIES.indexOf(a.priority as Priority) - PRIORITIES.indexOf(b.priority as Priority))
        .map(
          (p): SlaPolicyDto => ({
            id: p.id,
            priority: p.priority as Priority,
            assignWithinMinutes: p.assignWithinMinutes,
            reachWithinMinutes: p.reachWithinMinutes,
            completeWithinMinutes: p.completeWithinMinutes,
            reminderAfterMinutes: p.reminderAfterMinutes,
            escalateAfterMinutes: p.escalateAfterMinutes,
            calendar: p.calendar,
            version: p.version,
            updatedAt: p.updatedAt.toISOString(),
          }),
        ),
      holidays: holidays.map(
        (h): HolidayDto => ({ id: h.id, date: h.date.toISOString().slice(0, 10), name: h.name, stateCode: h.stateCode }),
      ),
      tiers: tiers
        .sort((a, b) => PARTNER_TIERS.indexOf(a.code as PartnerTier) - PARTNER_TIERS.indexOf(b.code as PartnerTier))
        .map(
          (t): TierDto => ({
            code: t.code as PartnerTier,
            name: t.name,
            defaultMaxOpenTickets: t.defaultMaxOpenTickets,
            defaultMaxRadiusKm: t.defaultMaxRadiusKm,
            priorityWeight: t.priorityWeight,
            minVerifiedEngineers: t.minVerifiedEngineers,
            description: t.description,
          }),
        ),
      templates: templates.map(
        (t): TemplateDto => ({
          id: t.id,
          code: t.code,
          channel: t.channel,
          language: t.language,
          version: t.version,
          subject: t.subject,
          body: t.body,
          dltTemplateId: t.dltTemplateId,
          isActive: t.isActive,
          updatedAt: t.updatedAt.toISOString(),
        }),
      ),
      rules: { ops, complaints, scorecard, closureWindowHours },
    };
  }

  private record(userId: string, meta: RequestMeta, action: string, entity: string, entityId: string, before: unknown, after: unknown) {
    return this.audit.record({
      actorUserId: userId,
      action,
      entity,
      entityId,
      before: before as Record<string, unknown>,
      after: after as Record<string, unknown>,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  /** New due times apply to requests raised after the change; open requests keep theirs. */
  async updateSlaPolicy(priority: Priority, input: UpdateSlaPolicyInput, userId: string, meta: RequestMeta): Promise<void> {
    const before = await this.prisma.slaPolicy.findUnique({ where: { priority: priority as PriorityLevel } });
    if (!before) throw new AppException('SLA_POLICY_NOT_FOUND', 'SLA policy not found', HttpStatus.NOT_FOUND);
    const { expectedVersion, ...data } = input;
    const res = await this.prisma.slaPolicy.updateMany({
      where: { id: before.id, version: expectedVersion },
      data: { ...data, version: { increment: 1 } },
    });
    if (res.count === 0) {
      throw new AppException('VERSION_CONFLICT', 'Someone else changed this policy; reload and try again', HttpStatus.CONFLICT);
    }
    const { id: _id, updatedAt: _u, ...old } = before;
    await this.record(userId, meta, 'SLA_POLICY_UPDATED', 'sla_policy', priority, old, data);
  }

  async createHoliday(input: CreateHolidayInput, userId: string, meta: RequestMeta): Promise<HolidayDto> {
    const date = new Date(`${input.date}T00:00:00.000Z`);
    // NULL state codes are distinct in a unique index, so national holidays are checked here
    const dup = await this.prisma.holidayCalendar.findFirst({ where: { date, stateCode: input.stateCode } });
    if (dup) throw new AppException('HOLIDAY_EXISTS', 'That holiday is already on the calendar', HttpStatus.CONFLICT);
    try {
      const h = await this.prisma.holidayCalendar.create({
        data: { id: newId(), date, name: input.name, stateCode: input.stateCode },
      });
      await this.record(userId, meta, 'HOLIDAY_ADDED', 'holiday', h.id, null, input);
      return { id: h.id, date: input.date, name: h.name, stateCode: h.stateCode };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppException('HOLIDAY_EXISTS', 'That holiday is already on the calendar', HttpStatus.CONFLICT);
      }
      throw err;
    }
  }

  async deleteHoliday(id: string, userId: string, meta: RequestMeta): Promise<void> {
    const h = await this.prisma.holidayCalendar.findUnique({ where: { id } });
    if (!h) throw new AppException('HOLIDAY_NOT_FOUND', 'Holiday not found', HttpStatus.NOT_FOUND);
    await this.prisma.holidayCalendar.delete({ where: { id } });
    await this.record(userId, meta, 'HOLIDAY_REMOVED', 'holiday', id, { date: h.date.toISOString().slice(0, 10), name: h.name, stateCode: h.stateCode }, null);
  }

  /** Tier defaults apply to partners approved or re-tiered after the change. */
  async updateTier(code: PartnerTier, input: UpdateTierInput, userId: string, meta: RequestMeta): Promise<void> {
    const before = await this.prisma.partnerTier.findUnique({ where: { code: code as PartnerTierCode } });
    if (!before) throw new AppException('TIER_NOT_FOUND', 'Tier not found', HttpStatus.NOT_FOUND);
    await this.prisma.partnerTier.update({ where: { code: code as PartnerTierCode }, data: input });
    const { updatedAt: _u, ...old } = before;
    await this.record(userId, meta, 'TIER_UPDATED', 'partner_tier', code, old, input);
  }

  async updateTemplate(id: string, input: UpdateTemplateInput, userId: string, meta: RequestMeta): Promise<void> {
    const before = await this.prisma.notificationTemplate.findUnique({ where: { id } });
    if (!before) throw new AppException('TEMPLATE_NOT_FOUND', 'Template not found', HttpStatus.NOT_FOUND);
    if (before.channel === 'SMS' && input.body.length > 480) {
      throw new AppException('TEMPLATE_TOO_LONG', 'SMS templates are limited to 480 characters', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    await this.prisma.notificationTemplate.update({ where: { id }, data: input });
    await this.record(
      userId,
      meta,
      'TEMPLATE_UPDATED',
      'notification_template',
      id,
      { subject: before.subject, body: before.body, dltTemplateId: before.dltTemplateId, isActive: before.isActive },
      input,
    );
  }

  /** Replace one rule object after validating it. `ticket_rules` keeps its other keys. */
  async updateRules(key: EditableRuleKey, value: Record<string, unknown>, userId: string, meta: RequestMeta): Promise<void> {
    const parsed = SETTING_VALUE_SCHEMAS[key].safeParse(value);
    if (!parsed.success) {
      throw new AppException(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid values',
        HttpStatus.UNPROCESSABLE_ENTITY,
        parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      );
    }
    const existing = await this.prisma.appSetting.findUnique({ where: { key } });
    const next = key === 'ticket_rules' ? { ...((existing?.value as Record<string, unknown>) ?? {}), ...parsed.data } : parsed.data;
    await this.prisma.appSetting.upsert({
      where: { key },
      create: { key, value: next as Prisma.InputJsonValue, updatedBy: userId },
      update: { value: next as Prisma.InputJsonValue, version: { increment: 1 }, updatedBy: userId },
    });
    this.rules.invalidate(key);
    await this.record(userId, meta, 'SETTING_UPDATED', 'app_setting', key, existing?.value ?? null, next);
  }
}
