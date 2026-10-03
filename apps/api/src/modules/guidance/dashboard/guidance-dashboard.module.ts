import { Module } from '@nestjs/common';
import { GuidanceAdminOverviewController, GuidanceMentorDashboardController, GuidanceStudentDashboardController } from './dashboard.controller';
import { GUIDANCE_DASHBOARD_REPOSITORY } from './dashboard.repository';
import { GuidanceDashboardPrismaRepository } from './dashboard.prisma.repository';
import { GuidanceDashboardService } from './dashboard.service';
import { GUIDANCE_OVERVIEW_REPOSITORY } from './overview.repository';
import { GuidanceOverviewPrismaRepository } from './overview.prisma.repository';
import { GuidanceOverviewService } from './overview.service';

/** لوحة الطالب (الإجراء التالي) وطابور إجراءات المرشد ولوحة الإدارة — قراءة من جداول الرحلة القائمة. */
@Module({
  controllers: [GuidanceStudentDashboardController, GuidanceMentorDashboardController, GuidanceAdminOverviewController],
  providers: [
    GuidanceDashboardService,
    { provide: GUIDANCE_DASHBOARD_REPOSITORY, useClass: GuidanceDashboardPrismaRepository },
    GuidanceOverviewService,
    { provide: GUIDANCE_OVERVIEW_REPOSITORY, useClass: GuidanceOverviewPrismaRepository },
  ],
})
export class GuidanceDashboardModule {}
