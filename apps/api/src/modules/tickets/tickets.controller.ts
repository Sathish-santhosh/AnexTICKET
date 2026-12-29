import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  acknowledgeComplaintSchema,
  addJobNoteSchema,
  adminComplaintListQuerySchema,
  complaintSummaryQuerySchema,
  adminCompletionOverrideSchema,
  raiseComplaintSchema,
  resolveComplaintSchema,
  adminTicketListQuerySchema,
  allocateTicketSchema,
  assignEngineerSchema,
  cancelTicketSchema,
  changeEngineerSchema,
  completionOtpSchema,
  reallocateTicketSchema,
  returnToAdminSchema,
  createQuoteSchema,
  rateTicketSchema,
  rejectQuoteSchema,
  createTicketSchema,
  engineerJobListQuerySchema,
  engineerStepSchema,
  holdJobSchema,
  markReachedSchema,
  partnerCandidatesQuerySchema,
  partnerTicketListQuerySchema,
  presignTicketPhotoSchema,
  presignWorkPhotoSchema,
  submitCompletionSchema,
  ticketListQuerySchema,
} from '@anexticket/shared';
import { CustomersService } from '../customers/customers.service';
import { FieldVisitService } from './field-visit.service';
import { ServiceCloseService } from './service-close.service';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AppException } from '../../common/exceptions/app-exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthenticatedPrincipal, RequestMeta } from '../../common/types/auth-principal';
import { PartnerTicketsService } from './partner-tickets.service';
import { TicketAllocationService } from './ticket-allocation.service';
import { TicketsService } from './tickets.service';
import { idemKey } from './idempotency';
import { ComplaintsService } from './complaints.service';

const IDEMPOTENCY_HEADER_DOC = {
  name: 'Idempotency-Key',
  required: false,
  description: '8–128 chars (the offline queue sends its clientActionId); a retry returns the first outcome',
} as const;

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

@ApiTags('Customer Requests')
@ApiBearerAuth()
@Controller('tickets')
export class TicketsController {
  constructor(
    private readonly tickets: TicketsService,
    private readonly fieldVisit: FieldVisitService,
    private readonly customers: CustomersService,
    private readonly close: ServiceCloseService,
    private readonly complaints: ComplaintsService,
  ) {}

  @Post(':ticketId/complaints')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('complaint:create')
  @ApiOperation({
    summary: 'Raise a complaint (from engineer assignment until 7 days after close; one open at a time)',
  })
  async raiseComplaint(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(raiseComplaintSchema)) body: z.output<typeof raiseComplaintSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    const customerId = await this.customers.requireCustomerId(user.userId);
    await this.complaints.raise(customerId, user.userId, ticketId, body, meta);
    return this.tickets.getForCustomer(user.userId, ticketId);
  }

  @Post(':ticketId/quotes/:quoteId/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:read_own')
  @ApiOperation({ summary: 'Approve the engineer’s quote for extra work' })
  async approveQuote(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('quoteId', ParseUUIDPipe) quoteId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.close.approveQuote(user.userId, ticketId, quoteId, meta);
    return this.tickets.getForCustomer(user.userId, ticketId);
  }

  @Post(':ticketId/quotes/:quoteId/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:read_own')
  @ApiOperation({ summary: 'Decline the engineer’s quote (reason required)' })
  async rejectQuote(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('quoteId', ParseUUIDPipe) quoteId: string,
    @Body(new ZodValidationPipe(rejectQuoteSchema)) body: z.output<typeof rejectQuoteSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.close.rejectQuote(user.userId, ticketId, quoteId, body, meta);
    return this.tickets.getForCustomer(user.userId, ticketId);
  }

  @Post(':ticketId/rate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:read_own')
  @ApiOperation({ summary: 'Rate the service 1–5 (COMPLETED -> CLOSED)' })
  async rate(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(rateTicketSchema)) body: z.output<typeof rateTicketSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.close.rate(user.userId, ticketId, body, meta);
    return this.tickets.getForCustomer(user.userId, ticketId);
  }

  @Post(':ticketId/confirm-completion')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:read_own')
  @ApiOperation({ summary: 'Confirm the work is done with the completion OTP (PENDING_CONFIRMATION -> COMPLETED)' })
  async confirmCompletion(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(completionOtpSchema)) body: z.output<typeof completionOtpSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    const customerId = await this.customers.requireCustomerId(user.userId);
    await this.fieldVisit.confirmOtpByCustomer(customerId, user.userId, ticketId, body.otp, meta);
    return this.tickets.getForCustomer(user.userId, ticketId);
  }

  @Post()
  @RequirePermissions('ticket:create')
  @ApiHeader({ name: 'Idempotency-Key', required: false, description: '8–128 chars; a retry returns the first result' })
  @ApiOperation({ summary: 'Raise a request; it goes straight to the AnexSECURE review queue' })
  create(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createTicketSchema)) body: z.output<typeof createTicketSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    if (idempotencyKey !== undefined && !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      throw new AppException(
        'INVALID_IDEMPOTENCY_KEY',
        'Idempotency-Key must be 8–128 letters, digits, - or _',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.tickets.create(user.userId, body, idempotencyKey, meta);
  }

  @Get('my')
  @RequirePermissions('ticket:read_own')
  @ApiOperation({ summary: 'Own requests, newest first' })
  listMine(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query(new ZodValidationPipe(ticketListQuerySchema)) query: z.output<typeof ticketListQuerySchema>,
  ) {
    return this.tickets.listForCustomer(user.userId, query);
  }

  @Get(':ticketId')
  @RequirePermissions('ticket:read_own')
  @ApiOperation({ summary: 'Own request with timeline (white-label: never partner details)' })
  getMine(@CurrentUser() user: AuthenticatedPrincipal, @Param('ticketId', ParseUUIDPipe) ticketId: string) {
    return this.tickets.getForCustomer(user.userId, ticketId);
  }

  @Post(':ticketId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:read_own')
  @ApiOperation({ summary: 'Cancel own request while it is still being reviewed' })
  cancel(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(cancelTicketSchema)) body: z.output<typeof cancelTicketSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.tickets.cancelByCustomer(user.userId, ticketId, body.reason, meta);
  }

  @Post(':ticketId/photos/presign')
  @RequirePermissions('ticket:create')
  @ApiOperation({ summary: 'Get a one-time upload URL for an issue photo (JPEG/PNG/WebP, 10 MB, max 5)' })
  presignPhoto(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(presignTicketPhotoSchema)) body: z.output<typeof presignTicketPhotoSchema>,
  ) {
    return this.tickets.presignPhoto(user.userId, ticketId, body);
  }

  @Post(':ticketId/photos/:photoId/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:create')
  @ApiOperation({ summary: 'Confirm an uploaded photo (file type check + malware scan)' })
  confirmPhoto(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.tickets.confirmPhoto(user.userId, ticketId, photoId, meta);
  }

  @Get(':ticketId/photos/:photoId/url')
  @RequirePermissions('ticket:read_own')
  photoUrl(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.tickets.photoUrlForCustomer(user.userId, ticketId, photoId);
  }
}

@ApiTags('Admin Requests')
@ApiBearerAuth()
@Controller('admin/tickets')
export class AdminTicketsController {
  constructor(
    private readonly tickets: TicketsService,
    private readonly allocation: TicketAllocationService,
    private readonly fieldVisit: FieldVisitService,
  ) {}

  @Post(':ticketId/complete-override')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:complete_override')
  @ApiOperation({ summary: 'Complete a request awaiting the customer OTP without it (reason audited)' })
  async completeOverride(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(adminCompletionOverrideSchema)) body: z.output<typeof adminCompletionOverrideSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.fieldVisit.overrideCompletion(user.userId, ticketId, body.reason, meta);
    return this.tickets.getForAdmin(ticketId);
  }

  @Get()
  @RequirePermissions('ticket:read_all')
  @ApiOperation({ summary: 'Request queue; most urgent first, then oldest first' })
  list(@Query(new ZodValidationPipe(adminTicketListQuerySchema)) query: z.output<typeof adminTicketListQuerySchema>) {
    return this.tickets.listForAdmin(query);
  }

  @Get(':ticketId')
  @RequirePermissions('ticket:read_all')
  get(@Param('ticketId', ParseUUIDPipe) ticketId: string) {
    return this.tickets.getForAdmin(ticketId);
  }

  @Get(':ticketId/photos/:photoId/url')
  @RequirePermissions('ticket:read_all')
  photoUrl(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.tickets.photoUrlForAdmin(ticketId, photoId);
  }

  @Post(':ticketId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:cancel')
  @ApiOperation({ summary: 'Cancel a request (reason shown to the customer, audited)' })
  cancel(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(cancelTicketSchema)) body: z.output<typeof cancelTicketSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.tickets.cancelByAdmin(user.userId, ticketId, body.reason, meta);
  }

  @Get(':ticketId/partner-candidates')
  @RequirePermissions('ticket:allocate_partner')
  @ApiOperation({
    summary: 'Verified partners near the site (10 / 25 / 50 km rings), eligible first',
  })
  partnerCandidates(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Query(new ZodValidationPipe(partnerCandidatesQuerySchema)) query: z.output<typeof partnerCandidatesQuerySchema>,
  ) {
    return this.allocation.searchCandidates(ticketId, query.includeIneligible);
  }

  @Post(':ticketId/allocate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:allocate_partner')
  @ApiOperation({ summary: 'Allocate a request in triage to an eligible partner (ADMIN_TRIAGE -> ALLOCATED)' })
  async allocate(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(allocateTicketSchema)) body: z.output<typeof allocateTicketSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.allocation.allocate(user.userId, ticketId, body, meta);
    return this.tickets.getForAdmin(ticketId);
  }

  @Post(':ticketId/reallocate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:allocate_partner')
  @ApiOperation({ summary: 'Move an allocated request to another eligible partner (reason required; not while on site)' })
  async reallocate(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(reallocateTicketSchema)) body: z.output<typeof reallocateTicketSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.allocation.reallocate(user.userId, ticketId, body, meta);
    return this.tickets.getForAdmin(ticketId);
  }
}

@ApiTags('Partner Desk')
@ApiBearerAuth()
@Controller('partner/me/tickets')
export class PartnerTicketsController {
  constructor(
    private readonly partnerTickets: PartnerTicketsService,
    private readonly tickets: TicketsService,
  ) {}

  private requirePartnerId(user: AuthenticatedPrincipal): string {
    if (user.userType !== 'PARTNER_USER' || !user.partnerId) {
      throw new AppException('FORBIDDEN', 'Partner account context required', HttpStatus.FORBIDDEN);
    }
    return user.partnerId;
  }

  @Get()
  @RequirePermissions('ticket:assign_engineer')
  @ApiOperation({ summary: 'Requests AnexSECURE allocated to your company; most urgent first' })
  list(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query(new ZodValidationPipe(partnerTicketListQuerySchema)) query: z.output<typeof partnerTicketListQuerySchema>,
  ) {
    return this.partnerTickets.list(this.requirePartnerId(user), query);
  }

  @Get(':ticketId')
  @RequirePermissions('ticket:assign_engineer')
  @ApiOperation({ summary: 'One allocated request with customer contact, site and assignable engineers' })
  get(@CurrentUser() user: AuthenticatedPrincipal, @Param('ticketId', ParseUUIDPipe) ticketId: string) {
    return this.partnerTickets.get(this.requirePartnerId(user), ticketId);
  }

  @Get(':ticketId/photos/:photoId/url')
  @RequirePermissions('ticket:assign_engineer')
  photoUrl(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.tickets.photoUrlForPartner(this.requirePartnerId(user), ticketId, photoId);
  }

  @Post(':ticketId/assign-engineer')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:assign_engineer')
  @ApiOperation({ summary: 'Assign a verified, skilled engineer (ALLOCATED -> ENGINEER_ASSIGNED)' })
  async assignEngineer(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(assignEngineerSchema)) body: z.output<typeof assignEngineerSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    const partnerId = this.requirePartnerId(user);
    await this.partnerTickets.assignEngineer(partnerId, user.userId, ticketId, body, meta);
    return this.partnerTickets.get(partnerId, ticketId);
  }

  @Post(':ticketId/change-engineer')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:assign_engineer')
  @ApiOperation({ summary: 'Hand the job to another engineer (before on-site work, or while on hold; reason required)' })
  async changeEngineer(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(changeEngineerSchema)) body: z.output<typeof changeEngineerSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    const partnerId = this.requirePartnerId(user);
    await this.partnerTickets.changeEngineer(partnerId, user.userId, ticketId, body, meta);
    return this.partnerTickets.get(partnerId, ticketId);
  }

  @Post(':ticketId/return')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:assign_engineer')
  @ApiOperation({ summary: 'Return a request to AnexSECURE before the visit begins (reason required)' })
  async returnToAdmin(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(returnToAdminSchema)) body: z.output<typeof returnToAdminSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    const partnerId = this.requirePartnerId(user);
    await this.partnerTickets.returnToAdmin(partnerId, user.userId, ticketId, body, meta);
    // The request is no longer this partner's to read
    return { ticketId, returned: true };
  }
}

@ApiTags('Engineer Jobs')
@ApiBearerAuth()
@Controller('engineer/me/jobs')
export class EngineerJobsController {
  constructor(
    private readonly fieldVisit: FieldVisitService,
    private readonly tickets: TicketsService,
    private readonly close: ServiceCloseService,
  ) {}

  private async engineerId(user: AuthenticatedPrincipal): Promise<string> {
    if (user.userType !== 'ENGINEER') {
      throw new AppException('FORBIDDEN', 'Engineer account context required', HttpStatus.FORBIDDEN);
    }
    return (await this.fieldVisit.requireEngineer(user.userId)).id;
  }

  @Get()
  @RequirePermissions('ticket:read_assigned')
  @ApiOperation({ summary: 'Your jobs; active ones most urgent first' })
  async list(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query(new ZodValidationPipe(engineerJobListQuerySchema)) query: z.output<typeof engineerJobListQuerySchema>,
  ) {
    return this.fieldVisit.list(await this.engineerId(user), query);
  }

  @Get(':ticketId')
  @RequirePermissions('ticket:read_assigned')
  @ApiOperation({ summary: 'One job with site, customer contact, photos and the next allowed actions' })
  async get(@CurrentUser() user: AuthenticatedPrincipal, @Param('ticketId', ParseUUIDPipe) ticketId: string) {
    return this.fieldVisit.get(await this.engineerId(user), ticketId);
  }

  @Get(':ticketId/photos/:photoId/url')
  @RequirePermissions('ticket:read_assigned')
  async photoUrl(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.tickets.photoUrlForEngineer(await this.engineerId(user), ticketId, photoId);
  }

  @Post(':ticketId/start-travel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:execute_field')
  @ApiHeader(IDEMPOTENCY_HEADER_DOC)
  @ApiOperation({ summary: 'ENGINEER_ASSIGNED -> ON_THE_WAY' })
  async startTravel(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(engineerStepSchema)) body: z.output<typeof engineerStepSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    const idem = idemKey(user.userId, idempotencyKey, `${ticketId}:start-travel`, body);
    return this.fieldVisit.startTravel(await this.engineerId(user), user.userId, ticketId, body, meta, idem);
  }

  @Post(':ticketId/reached')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:execute_field')
  @ApiHeader(IDEMPOTENCY_HEADER_DOC)
  @ApiOperation({ summary: 'ON_THE_WAY -> REACHED; GPS must be within 300 m of the site (else 422)' })
  async reached(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(markReachedSchema)) body: z.output<typeof markReachedSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    const idem = idemKey(user.userId, idempotencyKey, `${ticketId}:reached`, body);
    return this.fieldVisit.markReached(await this.engineerId(user), user.userId, ticketId, body, meta, idem);
  }

  @Post(':ticketId/start-work')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:execute_field')
  @ApiHeader(IDEMPOTENCY_HEADER_DOC)
  @ApiOperation({ summary: 'REACHED -> IN_PROGRESS; needs at least one BEFORE photo' })
  async startWork(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(engineerStepSchema)) body: z.output<typeof engineerStepSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    const idem = idemKey(user.userId, idempotencyKey, `${ticketId}:start-work`, body);
    return this.fieldVisit.startWork(await this.engineerId(user), user.userId, ticketId, body, meta, idem);
  }

  @Post(':ticketId/hold')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:execute_field')
  @ApiHeader(IDEMPOTENCY_HEADER_DOC)
  @ApiOperation({ summary: 'REACHED / IN_PROGRESS -> ON_HOLD with a reason' })
  async hold(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(holdJobSchema)) body: z.output<typeof holdJobSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    const idem = idemKey(user.userId, idempotencyKey, `${ticketId}:hold`, body);
    return this.fieldVisit.hold(await this.engineerId(user), user.userId, ticketId, body, meta, idem);
  }

  @Post(':ticketId/resume')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:execute_field')
  @ApiHeader(IDEMPOTENCY_HEADER_DOC)
  @ApiOperation({ summary: 'ON_HOLD -> ON_THE_WAY (the next visit is GPS checked in again)' })
  async resume(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(engineerStepSchema)) body: z.output<typeof engineerStepSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    const idem = idemKey(user.userId, idempotencyKey, `${ticketId}:resume`, body);
    return this.fieldVisit.resume(await this.engineerId(user), user.userId, ticketId, body, meta, idem);
  }

  @Post(':ticketId/submit-completion')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:execute_field')
  @ApiHeader(IDEMPOTENCY_HEADER_DOC)
  @ApiOperation({ summary: 'IN_PROGRESS -> PENDING_CONFIRMATION; needs an AFTER photo + notes; sends the customer an OTP' })
  async submitCompletion(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(submitCompletionSchema)) body: z.output<typeof submitCompletionSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    const idem = idemKey(user.userId, idempotencyKey, `${ticketId}:submit-completion`, body);
    return this.fieldVisit.submitCompletion(await this.engineerId(user), user.userId, ticketId, body, meta, idem);
  }

  @Post(':ticketId/notes')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:execute_field')
  @ApiHeader(IDEMPOTENCY_HEADER_DOC)
  @ApiOperation({ summary: 'Add a work note (any status; never shown to the customer)' })
  async addNote(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(addJobNoteSchema)) body: z.output<typeof addJobNoteSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @ReqMeta() meta: RequestMeta,
  ) {
    const idem = idemKey(user.userId, idempotencyKey, `${ticketId}:notes`, body);
    return this.fieldVisit.addNote(await this.engineerId(user), user.userId, ticketId, body, meta, idem);
  }

  @Post(':ticketId/quotes')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:execute_field')
  @ApiOperation({ summary: 'Send the customer a quote for extra work (IN_PROGRESS; one pending at a time)' })
  async createQuote(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(createQuoteSchema)) body: z.output<typeof createQuoteSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    const engineerId = await this.engineerId(user);
    await this.close.createQuote(engineerId, user.userId, ticketId, body, meta);
    return this.fieldVisit.get(engineerId, ticketId);
  }

  @Post(':ticketId/quotes/:quoteId/withdraw')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:execute_field')
  @ApiOperation({ summary: 'Withdraw a quote the customer has not answered yet' })
  async withdrawQuote(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('quoteId', ParseUUIDPipe) quoteId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    const engineerId = await this.engineerId(user);
    await this.close.withdrawQuote(engineerId, user.userId, ticketId, quoteId, meta);
    return this.fieldVisit.get(engineerId, ticketId);
  }

  @Post(':ticketId/resend-otp')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:execute_field')
  @ApiOperation({ summary: 'Send the customer a new completion OTP (60 s apart; attempts are not reset)' })
  async resendOtp(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fieldVisit.resendOtp(await this.engineerId(user), user.userId, ticketId, meta);
  }

  @Post(':ticketId/confirm-otp')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:execute_field')
  @ApiOperation({ summary: 'Enter the OTP the customer gives on site (PENDING_CONFIRMATION -> COMPLETED)' })
  async confirmOtp(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(completionOtpSchema)) body: z.output<typeof completionOtpSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fieldVisit.confirmOtpByEngineer(await this.engineerId(user), user.userId, ticketId, body.otp, meta);
  }

  @Post(':ticketId/photos/presign')
  @RequirePermissions('ticket:execute_field')
  @ApiOperation({ summary: 'One-time upload URL for a BEFORE / AFTER work photo (JPEG/PNG/WebP, 10 MB, 10 per stage)' })
  async presignPhoto(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body(new ZodValidationPipe(presignWorkPhotoSchema)) body: z.output<typeof presignWorkPhotoSchema>,
  ) {
    return this.fieldVisit.presignWorkPhoto(await this.engineerId(user), user.userId, ticketId, body);
  }

  @Post(':ticketId/photos/:photoId/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('ticket:execute_field')
  @ApiOperation({ summary: 'Confirm an uploaded work photo (file type check + malware scan)' })
  async confirmPhoto(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fieldVisit.confirmWorkPhoto(await this.engineerId(user), user.userId, ticketId, photoId, meta);
  }
}

@ApiTags('Admin Complaints')
@ApiBearerAuth()
@Controller('admin/complaints')
export class AdminComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  @Get()
  @RequirePermissions('complaint:read_all')
  @ApiOperation({ summary: 'Complaint queue; unresolved ones by nearest resolve due time' })
  list(
    @Query(new ZodValidationPipe(adminComplaintListQuerySchema)) query: z.output<typeof adminComplaintListQuerySchema>,
  ) {
    return this.complaints.list(query);
  }

  @Get('summary')
  @RequirePermissions('complaint:read_all')
  @ApiOperation({ summary: 'Complaint counts by status, overdue and category (+ a 7/30/90-day window with ?days)' })
  summary(@Query(new ZodValidationPipe(complaintSummaryQuerySchema)) q: z.output<typeof complaintSummaryQuerySchema>) {
    return this.complaints.summary(q.days);
  }

  @Post(':complaintId/acknowledge')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('complaint:resolve')
  @ApiOperation({ summary: 'Take ownership of a new complaint (due within 48 h); optional note to the customer' })
  acknowledge(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('complaintId', ParseUUIDPipe) complaintId: string,
    @Body(new ZodValidationPipe(acknowledgeComplaintSchema)) body: z.output<typeof acknowledgeComplaintSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.complaints.acknowledge(user.userId, complaintId, body, meta);
  }

  @Post(':complaintId/resolve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('complaint:resolve')
  @ApiOperation({ summary: 'Resolve a complaint (due within 7 days); the resolution is shown to the customer' })
  resolve(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('complaintId', ParseUUIDPipe) complaintId: string,
    @Body(new ZodValidationPipe(resolveComplaintSchema)) body: z.output<typeof resolveComplaintSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.complaints.resolve(user.userId, complaintId, body, meta);
  }
}
