import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { TicketAllocationService } from './ticket-allocation.service';
import { AdminTicketsController, TicketsController } from './tickets.controller';
import { TicketsService } from './tickets.service';

@Module({
  imports: [CustomersModule],
  controllers: [TicketsController, AdminTicketsController],
  providers: [TicketsService, TicketAllocationService],
  exports: [TicketsService],
})
export class TicketsModule {}
