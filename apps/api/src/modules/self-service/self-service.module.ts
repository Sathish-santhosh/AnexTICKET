import { Module } from '@nestjs/common';
import { AccountService } from './account.service';
import { EngineerInsightsService } from './engineer-insights.service';
import { PartnerInsightsService } from './partner-insights.service';
import { PartnerProfileService } from './partner-profile.service';
import { AccountController, EngineerSelfController, PartnerInsightsController } from './self-service.controller';

/** Self-service screens: partner dashboard and profile, engineer stats/profile, account settings. */
@Module({
  controllers: [PartnerInsightsController, EngineerSelfController, AccountController],
  providers: [PartnerInsightsService, PartnerProfileService, EngineerInsightsService, AccountService],
})
export class SelfServiceModule {}
