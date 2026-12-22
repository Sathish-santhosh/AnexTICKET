import { Module } from '@nestjs/common';
import { ControlCentreService } from './control-centre.service';
import { OpsDashboardService } from './dashboard.service';
import { AdminOpsController, PartnerScorecardController } from './ops.controller';
import { OpsSettingsService } from './ops-settings.service';
import { ReportWorker, ReportsService } from './reports.service';
import { ScorecardScheduler, ScorecardService } from './scorecard.service';

/** Phase 5: admin operations, dashboards, scorecards, reports and settings screens. */
@Module({
  controllers: [AdminOpsController, PartnerScorecardController],
  providers: [
    ControlCentreService,
    OpsDashboardService,
    ScorecardService,
    ScorecardScheduler,
    ReportsService,
    ReportWorker,
    OpsSettingsService,
  ],
})
export class OpsModule {}
