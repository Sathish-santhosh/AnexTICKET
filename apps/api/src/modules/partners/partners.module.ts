import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PartnerOnboardingModule } from '../partner-onboarding/partner-onboarding.module';
import { DocumentExpiryJob } from './document-expiry.job';
import { PartnerSelfController } from './partner-self.controller';
import { PartnersController } from './partners.controller';
import { PartnersService } from './partners.service';

@Module({
  imports: [PartnerOnboardingModule, NotificationsModule],
  controllers: [PartnersController, PartnerSelfController],
  providers: [PartnersService, DocumentExpiryJob],
  exports: [PartnersService, DocumentExpiryJob],
})
export class PartnersModule {}
