import { HttpStatus, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ReportJob } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import {
  COMPLAINT_CATEGORY_LABELS,
  ComplaintCategory,
  CreateReportInput,
  REPORT_TYPE_LABELS,
  ReportFormat,
  ReportJobDto,
  ReportStatus,
  ReportType,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { newId } from '../../common/utils/uuid';
import { RequestMeta } from '../../common/types/auth-principal';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import { ScorecardService } from './scorecard.service';

export const REPORT_MAX_ROWS = 100_000;
const STUCK_MS = 15 * 60_000;
const MAX_ATTEMPTS = 3;
const LIST_LIMIT = 50;

type Cell = string | number | null;
interface Column {
  header: string;
  key: string;
  width: number;
}
interface Table {
  columns: Column[];
  rows: Array<Record<string, Cell>>;
}

const IST = 'Asia/Kolkata';
/** "2026-12-22 15:04" in IST, or empty. */
export function istStamp(d: Date | null | undefined): string {
  if (!d) return '';
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')}`;
}

/** A cell a spreadsheet could read as a formula is prefixed with a quote (CSV injection). */
export function csvCell(v: Cell): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(t: Table): Buffer {
  const lines = [t.columns.map((c) => csvCell(c.header)).join(',')];
  for (const r of t.rows) lines.push(t.columns.map((c) => csvCell(r[c.key] ?? null)).join(','));
  // BOM so Excel opens UTF-8 (₹, Tamil names) correctly
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

async function toXlsx(t: Table, sheet: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'AnexTicket';
  const ws = wb.addWorksheet(sheet, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = t.columns;
  ws.getRow(1).font = { bold: true };
  for (const r of t.rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function toDto(j: ReportJob & { requestedBy: { fullName: string | null } | null }): ReportJobDto {
  const type = j.type as ReportType;
  return {
    id: j.id,
    type,
    typeLabel: REPORT_TYPE_LABELS[type],
    format: j.format as ReportFormat,
    status: j.status as ReportStatus,
    from: j.dateFrom.toISOString().slice(0, 10),
    to: j.dateTo.toISOString().slice(0, 10),
    rowCount: j.rowCount,
    error: j.error,
    requestedByName: j.requestedBy?.fullName ?? null,
    createdAt: j.createdAt.toISOString(),
    finishedAt: j.finishedAt?.toISOString() ?? null,
    fileName: j.status === 'DONE' ? j.fileName : null,
  };
}

const withRequester = { requestedBy: { select: { fullName: true } } } as const;

/** Phase 5 async exports: request -> queue -> worker builds XLSX/CSV -> exports bucket -> presigned link. */
@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly scorecards: ScorecardService,
  ) {}

  async create(input: CreateReportInput, userId: string, meta: RequestMeta): Promise<ReportJobDto> {
    const job = await this.prisma.reportJob.create({
      data: {
        id: newId(),
        type: input.type,
        format: input.format,
        dateFrom: new Date(`${input.from}T00:00:00.000Z`),
        dateTo: new Date(`${input.to}T00:00:00.000Z`),
        requestedByUserId: userId,
      },
      include: withRequester,
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'REPORT_REQUESTED',
      entity: 'report_job',
      entityId: job.id,
      after: { type: input.type, format: input.format, from: input.from, to: input.to },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return toDto(job);
  }

  async list(): Promise<ReportJobDto[]> {
    const rows = await this.prisma.reportJob.findMany({
      orderBy: { createdAt: 'desc' },
      take: LIST_LIMIT,
      include: withRequester,
    });
    return rows.map(toDto);
  }

  async downloadUrl(id: string, userId: string, meta: RequestMeta): Promise<{ url: string; expiresInSeconds: number }> {
    const job = await this.prisma.reportJob.findUnique({ where: { id } });
    if (!job) throw new AppException('REPORT_NOT_FOUND', 'Report not found', HttpStatus.NOT_FOUND);
    if (job.status !== 'DONE' || !job.s3Key || !job.fileName) {
      throw new AppException('REPORT_NOT_READY', 'This report is not ready yet', HttpStatus.CONFLICT);
    }
    const link = await this.storage.createPresignedDownloadUrl({
      bucket: loadEnv().S3_BUCKET_EXPORTS,
      s3Key: job.s3Key,
      downloadFileName: job.fileName,
    });
    // Exports can carry customer names: every download is audited
    await this.audit.record({
      actorUserId: userId,
      action: 'REPORT_DOWNLOADED',
      entity: 'report_job',
      entityId: id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return link;
  }

  // ---------------------------------------------------------------------------
  // Worker
  // ---------------------------------------------------------------------------

  /** Claim the oldest queued job (or one stuck RUNNING past 15 min). */
  private async claim(now: Date): Promise<ReportJob | null> {
    const stuck = new Date(now.getTime() - STUCK_MS);
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      UPDATE report_jobs r SET status = 'RUNNING', started_at = ${now}, attempts = r.attempts + 1
       WHERE r.id = (
         SELECT j.id FROM report_jobs j
          WHERE j.status = 'QUEUED' OR (j.status = 'RUNNING' AND j.started_at < ${stuck} AND j.attempts < ${MAX_ATTEMPTS})
          ORDER BY j.created_at
          LIMIT 1
          FOR UPDATE SKIP LOCKED)
      RETURNING r.id`;
    if (!rows[0]) return null;
    return this.prisma.reportJob.findUnique({ where: { id: rows[0].id } });
  }

  /** Run queued jobs until none are left (max `limit`). Returns how many finished. */
  async runOnce(limit = 5, now = new Date()): Promise<number> {
    let done = 0;
    for (let i = 0; i < limit; i++) {
      const job = await this.claim(now);
      if (!job) break;
      await this.process(job);
      done++;
    }
    return done;
  }

  private async process(job: ReportJob): Promise<void> {
    try {
      const table = await this.build(job);
      if (table.rows.length > REPORT_MAX_ROWS) {
        throw new AppException('REPORT_TOO_LARGE', `More than ${REPORT_MAX_ROWS.toLocaleString('en-IN')} rows; pick a shorter period`, HttpStatus.UNPROCESSABLE_ENTITY);
      }
      const type = job.type as ReportType;
      const from = job.dateFrom.toISOString().slice(0, 10);
      const to = job.dateTo.toISOString().slice(0, 10);
      const ext = job.format === 'CSV' ? 'csv' : 'xlsx';
      const fileName = `anexticket-${type.toLowerCase().replace(/_/g, '-')}-${from}-to-${to}.${ext}`;
      const body = job.format === 'CSV' ? toCsv(table) : await toXlsx(table, REPORT_TYPE_LABELS[type]);
      const s3Key = `reports/${job.id}/${fileName}`;
      await this.storage.putObject({
        bucket: loadEnv().S3_BUCKET_EXPORTS,
        s3Key,
        body,
        contentType: job.format === 'CSV' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      await this.prisma.reportJob.update({
        where: { id: job.id },
        data: { status: 'DONE', s3Key, fileName, rowCount: table.rows.length, error: null, finishedAt: new Date() },
      });
    } catch (err) {
      const message = err instanceof AppException ? err.message : 'Export failed; try again';
      this.logger.error(`Report ${job.id} failed: ${(err as Error).message}`);
      await this.prisma.reportJob.update({
        where: { id: job.id },
        data: { status: 'FAILED', error: message.slice(0, 500), finishedAt: new Date() },
      });
    }
  }

  /** IST day range [from 00:00, to+1 00:00). */
  private window(job: ReportJob) {
    const from = new Date(`${job.dateFrom.toISOString().slice(0, 10)}T00:00:00+05:30`);
    const to = new Date(new Date(`${job.dateTo.toISOString().slice(0, 10)}T00:00:00+05:30`).getTime() + 24 * 3600 * 1000);
    return { from, to };
  }

  private async build(job: ReportJob): Promise<Table> {
    switch (job.type as ReportType) {
      case 'TICKETS':
        return this.ticketsTable(job);
      case 'SLA':
        return this.slaTable(job);
      case 'COMPLAINTS':
        return this.complaintsTable(job);
      case 'PARTNER_SCORECARDS':
        return this.scorecardTable(job);
    }
  }

  private async ticketsTable(job: ReportJob): Promise<Table> {
    const { from, to } = this.window(job);
    const rows = await this.prisma.ticket.findMany({
      where: { createdAt: { gte: from, lt: to } },
      orderBy: { createdAt: 'asc' },
      take: REPORT_MAX_ROWS + 1,
      select: {
        ticketNo: true,
        createdAt: true,
        status: true,
        priority: true,
        pincode: true,
        allocatedAt: true,
        reachedAt: true,
        completedAt: true,
        closedAt: true,
        cancelledAt: true,
        closeReason: true,
        ratingStars: true,
        isDisputed: true,
        slaAssignBreachedAt: true,
        slaReachBreachedAt: true,
        slaCompleteBreachedAt: true,
        serviceCategory: { select: { code: true } },
        issueType: { select: { name: true } },
        site: { select: { city: true, state: true } },
        customer: { select: { user: { select: { fullName: true } } } },
        partner: { select: { legalName: true, tradeName: true } },
        engineer: { select: { fullName: true, anexEngineerId: true } },
      },
    });
    return {
      columns: [
        { header: 'Ticket no', key: 'ticketNo', width: 18 },
        { header: 'Raised (IST)', key: 'createdAt', width: 18 },
        { header: 'Status', key: 'status', width: 22 },
        { header: 'Priority', key: 'priority', width: 10 },
        { header: 'Product', key: 'product', width: 10 },
        { header: 'Issue', key: 'issue', width: 28 },
        { header: 'Customer', key: 'customer', width: 24 },
        { header: 'City', key: 'city', width: 16 },
        { header: 'State', key: 'state', width: 16 },
        { header: 'Pincode', key: 'pincode', width: 9 },
        { header: 'Partner', key: 'partner', width: 28 },
        { header: 'Engineer', key: 'engineer', width: 24 },
        { header: 'Allocated (IST)', key: 'allocatedAt', width: 18 },
        { header: 'Reached (IST)', key: 'reachedAt', width: 18 },
        { header: 'Completed (IST)', key: 'completedAt', width: 18 },
        { header: 'Closed (IST)', key: 'closedAt', width: 18 },
        { header: 'Cancelled (IST)', key: 'cancelledAt', width: 18 },
        { header: 'Close reason', key: 'closeReason', width: 12 },
        { header: 'Rating', key: 'rating', width: 7 },
        { header: 'Target missed', key: 'slaMissed', width: 22 },
        { header: 'Disputed', key: 'disputed', width: 9 },
      ],
      rows: rows.map((t) => ({
        ticketNo: t.ticketNo,
        createdAt: istStamp(t.createdAt),
        status: t.status,
        priority: t.priority,
        product: t.serviceCategory.code,
        issue: t.issueType.name,
        customer: t.customer.user.fullName ?? '',
        city: t.site.city,
        state: t.site.state,
        pincode: t.pincode,
        partner: t.partner ? (t.partner.tradeName ?? t.partner.legalName) : '',
        engineer: t.engineer ? `${t.engineer.fullName} (${t.engineer.anexEngineerId})` : '',
        allocatedAt: istStamp(t.allocatedAt),
        reachedAt: istStamp(t.reachedAt),
        completedAt: istStamp(t.completedAt),
        closedAt: istStamp(t.closedAt),
        cancelledAt: istStamp(t.cancelledAt),
        closeReason: t.closeReason ?? '',
        rating: t.ratingStars,
        slaMissed: [t.slaAssignBreachedAt && 'Assign', t.slaReachBreachedAt && 'Reach', t.slaCompleteBreachedAt && 'Complete']
          .filter(Boolean)
          .join(', '),
        disputed: t.isDisputed ? 'Yes' : '',
      })),
    };
  }

  private async slaTable(job: ReportJob): Promise<Table> {
    const { from, to } = this.window(job);
    const rows = await this.prisma.ticket.findMany({
      where: { createdAt: { gte: from, lt: to } },
      orderBy: { createdAt: 'asc' },
      take: REPORT_MAX_ROWS + 1,
      select: {
        ticketNo: true,
        priority: true,
        status: true,
        createdAt: true,
        allocatedAt: true,
        reachedAt: true,
        completedAt: true,
        slaAssignDueAt: true,
        slaReachDueAt: true,
        slaCompleteDueAt: true,
        slaAssignBreachedAt: true,
        slaReachBreachedAt: true,
        slaCompleteBreachedAt: true,
      },
    });
    const met = (due: Date | null, at: Date | null, breached: Date | null): string => {
      if (!due) return '';
      if (breached) return 'Missed';
      if (!at) return 'Open';
      return at <= due ? 'Met' : 'Missed';
    };
    return {
      columns: [
        { header: 'Ticket no', key: 'ticketNo', width: 18 },
        { header: 'Priority', key: 'priority', width: 10 },
        { header: 'Status', key: 'status', width: 22 },
        { header: 'Raised (IST)', key: 'createdAt', width: 18 },
        { header: 'Assign due', key: 'assignDue', width: 18 },
        { header: 'Allocated', key: 'allocatedAt', width: 18 },
        { header: 'Assign SLA', key: 'assign', width: 11 },
        { header: 'Reach due', key: 'reachDue', width: 18 },
        { header: 'Reached', key: 'reachedAt', width: 18 },
        { header: 'Reach SLA', key: 'reach', width: 11 },
        { header: 'Complete due', key: 'completeDue', width: 18 },
        { header: 'Completed', key: 'completedAt', width: 18 },
        { header: 'Complete SLA', key: 'complete', width: 12 },
      ],
      rows: rows.map((t) => ({
        ticketNo: t.ticketNo,
        priority: t.priority,
        status: t.status,
        createdAt: istStamp(t.createdAt),
        assignDue: istStamp(t.slaAssignDueAt),
        allocatedAt: istStamp(t.allocatedAt),
        assign: met(t.slaAssignDueAt, t.allocatedAt, t.slaAssignBreachedAt),
        reachDue: istStamp(t.slaReachDueAt),
        reachedAt: istStamp(t.reachedAt),
        reach: met(t.slaReachDueAt, t.reachedAt, t.slaReachBreachedAt),
        completeDue: istStamp(t.slaCompleteDueAt),
        completedAt: istStamp(t.completedAt),
        complete: met(t.slaCompleteDueAt, t.completedAt, t.slaCompleteBreachedAt),
      })),
    };
  }

  private async complaintsTable(job: ReportJob): Promise<Table> {
    const { from, to } = this.window(job);
    const rows = await this.prisma.complaint.findMany({
      where: { createdAt: { gte: from, lt: to } },
      orderBy: { createdAt: 'asc' },
      take: REPORT_MAX_ROWS + 1,
      include: {
        ticket: {
          select: {
            ticketNo: true,
            partner: { select: { legalName: true, tradeName: true } },
            site: { select: { city: true } },
          },
        },
      },
    });
    const owners = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(rows.map((c) => c.ownerUserId).filter((x): x is string => Boolean(x)))] } },
      select: { id: true, fullName: true },
    });
    const ownerName = new Map(owners.map((o) => [o.id, o.fullName ?? '']));
    return {
      columns: [
        { header: 'Ticket no', key: 'ticketNo', width: 18 },
        { header: 'Raised (IST)', key: 'createdAt', width: 18 },
        { header: 'Category', key: 'category', width: 20 },
        { header: 'Status', key: 'status', width: 13 },
        { header: 'City', key: 'city', width: 16 },
        { header: 'Partner', key: 'partner', width: 28 },
        { header: 'Owner', key: 'owner', width: 20 },
        { header: 'Acknowledge due', key: 'ackDue', width: 18 },
        { header: 'Acknowledged', key: 'ackAt', width: 18 },
        { header: 'Ack late', key: 'ackLate', width: 9 },
        { header: 'Resolve due', key: 'resolveDue', width: 18 },
        { header: 'Resolved', key: 'resolvedAt', width: 18 },
        { header: 'Resolve late', key: 'resolveLate', width: 12 },
        { header: 'Complaint', key: 'description', width: 50 },
        { header: 'Resolution', key: 'resolution', width: 50 },
      ],
      rows: rows.map((c) => ({
        ticketNo: c.ticket.ticketNo,
        createdAt: istStamp(c.createdAt),
        category: COMPLAINT_CATEGORY_LABELS[c.category as ComplaintCategory] ?? c.category,
        status: c.status,
        city: c.ticket.site.city,
        partner: c.ticket.partner ? (c.ticket.partner.tradeName ?? c.ticket.partner.legalName) : '',
        owner: c.ownerUserId ? (ownerName.get(c.ownerUserId) ?? '') : '',
        ackDue: istStamp(c.ackDueAt),
        ackAt: istStamp(c.acknowledgedAt),
        ackLate: c.ackBreachedAt ? 'Yes' : '',
        resolveDue: istStamp(c.resolveDueAt),
        resolvedAt: istStamp(c.closedAt),
        resolveLate: c.resolveBreachedAt ? 'Yes' : '',
        description: c.description,
        resolution: c.resolution ?? '',
      })),
    };
  }

  private async scorecardTable(job: ReportJob): Promise<Table> {
    const items = await this.scorecards.snapshotsBetween(job.dateFrom, job.dateTo);
    return {
      columns: [
        { header: 'Partner', key: 'partnerName', width: 30 },
        { header: 'Tier', key: 'tier', width: 6 },
        { header: 'City', key: 'city', width: 16 },
        { header: 'As of', key: 'asOf', width: 11 },
        { header: 'Score', key: 'score', width: 7 },
        { header: 'Band', key: 'bandLabel', width: 15 },
        { header: 'Completed', key: 'completed', width: 10 },
        { header: 'On-time %', key: 'onTimePct', width: 10 },
        { header: 'Rating', key: 'ratingAvg', width: 8 },
        { header: 'Rated', key: 'ratedCount', width: 7 },
        { header: 'First-visit fix %', key: 'firstVisitFixPct', width: 15 },
        { header: 'Complaints', key: 'complaints', width: 11 },
        { header: 'Complaint %', key: 'complaintRatePct', width: 11 },
        { header: 'Moves', key: 'moves', width: 7 },
        { header: 'Move %', key: 'movesRatePct', width: 8 },
      ],
      rows: items.map((s) => ({
        partnerName: s.partnerName,
        tier: s.tier,
        city: s.city,
        asOf: s.asOf,
        score: s.score,
        bandLabel: s.bandLabel,
        completed: s.completed,
        onTimePct: s.onTimePct,
        ratingAvg: s.ratingAvg,
        ratedCount: s.ratedCount,
        firstVisitFixPct: s.firstVisitFixPct,
        complaints: s.complaints,
        complaintRatePct: s.complaintRatePct,
        moves: s.moves,
        movesRatePct: s.movesRatePct,
      })),
    };
  }
}

/** Polls the queue every REPORT_POLL_MS (0 = off; e2e calls runOnce). */
@Injectable()
export class ReportWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReportWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private busy = false;

  constructor(private readonly reports: ReportsService) {}

  onApplicationBootstrap(): void {
    const ms = loadEnv().REPORT_POLL_MS;
    if (ms <= 0) return;
    this.timer = setInterval(() => void this.tick(), ms);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.reports.runOnce();
    } catch (err) {
      // Never let a DB hiccup become an unhandled rejection: that would crash the whole API.
      this.logger.error(`Report worker tick failed: ${(err as Error).message}`);
    } finally {
      this.busy = false;
    }
  }
}
