import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { PartnerTicketsService } from './partner-tickets.service';
import { TicketAllocationService } from './ticket-allocation.service';
import {
  AdminTicketsController,
  PartnerTicketsController,
  TicketsController,
} from './tickets.controller';
import { TicketsService } from './tickets.service';

@Module({
  imports: [CustomersModule],
  controllers: [TicketsController, AdminTicketsController, PartnerTicketsController],
  providers: [TicketsService, TicketAllocationService, PartnerTicketsService],
  exports: [TicketsService],
})
export class TicketsModule {}
