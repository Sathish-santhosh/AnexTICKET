import { Module } from '@nestjs/common';
import { GeoModule } from '../geo/geo.module';
import { OnboardingTokenService } from './onboarding-token.service';
import { PartnerOnboardingController } from './partner-onboarding.controller';
import { PartnerOnboardingService } from './partner-onboarding.service';

@Module({
  imports: [GeoModule],
  controllers: [PartnerOnboardingController],
  providers: [OnboardingTokenService, PartnerOnboardingService],
  exports: [PartnerOnboardingService],
})
export class PartnerOnboardingModule {}
