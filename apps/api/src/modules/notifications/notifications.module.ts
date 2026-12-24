import { Module } from '@nestjs/common';
import { BrevoEmailService } from './brevo-email.service';
import { NotificationsService } from './notifications.service';
import { OutboxDispatcher } from './outbox-dispatcher';

@Module({
  providers: [NotificationsService, OutboxDispatcher, BrevoEmailService],
  exports: [NotificationsService, OutboxDispatcher, BrevoEmailService],
})
export class NotificationsModule {}
