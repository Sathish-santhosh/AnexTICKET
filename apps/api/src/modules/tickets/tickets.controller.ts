import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  adminTicketListQuerySchema,
  allocateTicketSchema,
  assignEngineerSchema,
  cancelTicketSchema,
  createTicketSchema,
  partnerCandidatesQuerySchema,
  partnerTicketListQuerySchema,
  presignTicketPhotoSchema,
  ticketListQuerySchema,
} from '@anexticket/shared';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../../common/decorators/auth.decorators';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AppException } from '../../common/exceptions/app-exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthenticatedPrincipal, RequestMeta } from '../../common/types/auth-principal';
import { PartnerTicketsService } from './partner-tickets.service';
import { TicketAllocationService } from './ticket-allocation.service';
import { TicketsService } from './tickets.service';

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

@ApiTags('Customer Requests')
@ApiBearerAuth()
@Controller('tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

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
  ) {}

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
}
