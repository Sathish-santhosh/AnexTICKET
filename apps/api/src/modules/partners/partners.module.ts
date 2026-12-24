import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PartnerOnboardingModule } from '../partner-onboarding/partner-onboarding.module';
import {
  AdminPartnerCertificatesController,
  PartnerSelfCertificatesController,
  PublicCertificateVerifyController,
} from './certificate/partner-certificates.controller';
import { PartnerCertificateService } from './certificate/partner-certificate.service';
import { DocumentExpiryJob } from './document-expiry.job';
import { PartnerSelfController } from './partner-self.controller';
import { PartnersController } from './partners.controller';
import { PartnersService } from './partners.service';

@Module({
  imports: [PartnerOnboardingModule, NotificationsModule],
  controllers: [
    PartnersController,
    PartnerSelfController,
    AdminPartnerCertificatesController,
    PartnerSelfCertificatesController,
    PublicCertificateVerifyController,
  ],
  providers: [PartnersService, PartnerCertificateService, DocumentExpiryJob],
  exports: [PartnersService, PartnerCertificateService, DocumentExpiryJob],
})
export class PartnersModule {}
