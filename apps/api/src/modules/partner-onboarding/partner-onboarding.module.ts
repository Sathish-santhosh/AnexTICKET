import { Module } from '@nestjs/common';
import { GeoModule } from '../geo/geo.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { OnboardingTokenService } from './onboarding-token.service';
import { PartnerOnboardingController } from './partner-onboarding.controller';
import { PartnerOnboardingService } from './partner-onboarding.service';

@Module({
  imports: [GeoModule, NotificationsModule],
  controllers: [PartnerOnboardingController],
  providers: [OnboardingTokenService, PartnerOnboardingService],
  exports: [PartnerOnboardingService],
})
export class PartnerOnboardingModule {}
