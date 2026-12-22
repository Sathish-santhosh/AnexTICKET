import { Module } from '@nestjs/common';
import { ServiceCloseService } from './service-close.service';
import { SlaService, SlaSweeper } from './sla.service';
import { CustomersModule } from '../customers/customers.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { FieldVisitService } from './field-visit.service';
import { PartnerTicketsService } from './partner-tickets.service';
import { TicketAllocationService } from './ticket-allocation.service';
import { ComplaintsService } from './complaints.service';
import {
  AdminComplaintsController,
  AdminTicketsController,
  EngineerJobsController,
  PartnerTicketsController,
  TicketsController,
} from './tickets.controller';
import { TicketsService } from './tickets.service';

@Module({
  imports: [CustomersModule, NotificationsModule],
  controllers: [
    TicketsController,
    AdminTicketsController,
    PartnerTicketsController,
    EngineerJobsController,
    AdminComplaintsController,
  ],
  providers: [
    TicketsService,
    TicketAllocationService,
    PartnerTicketsService,
    FieldVisitService,
    SlaService,
    SlaSweeper,
    ServiceCloseService,
    ComplaintsService,
  ],
  exports: [TicketsService],
})
export class TicketsModule {}
