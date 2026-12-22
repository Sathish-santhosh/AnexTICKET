import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { FieldVisitService } from './field-visit.service';
import { PartnerTicketsService } from './partner-tickets.service';
import { TicketAllocationService } from './ticket-allocation.service';
import {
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
  ],
  providers: [TicketsService, TicketAllocationService, PartnerTicketsService, FieldVisitService],
  exports: [TicketsService],
})
export class TicketsModule {}
