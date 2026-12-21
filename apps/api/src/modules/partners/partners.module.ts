import { Module } from '@nestjs/common';
import { PartnerOnboardingModule } from '../partner-onboarding/partner-onboarding.module';
import { DocumentExpiryJob } from './document-expiry.job';
import { PartnerSelfController } from './partner-self.controller';
import { PartnersController } from './partners.controller';
import { PartnersService } from './partners.service';

@Module({
  imports: [PartnerOnboardingModule],
  controllers: [PartnersController, PartnerSelfController],
  providers: [PartnersService, DocumentExpiryJob],
  exports: [PartnersService, DocumentExpiryJob],
})
export class PartnersModule {}
