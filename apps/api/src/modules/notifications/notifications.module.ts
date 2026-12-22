import { Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { OutboxDispatcher } from './outbox-dispatcher';

@Module({
  providers: [NotificationsService, OutboxDispatcher],
  exports: [NotificationsService, OutboxDispatcher],
})
export class NotificationsModule {}
