import { Module } from '@nestjs/common';
import { GuidanceMentorDashboardController, GuidanceStudentDashboardController } from './dashboard.controller';
import { GUIDANCE_DASHBOARD_REPOSITORY } from './dashboard.repository';
import { GuidanceDashboardPrismaRepository } from './dashboard.prisma.repository';
import { GuidanceDashboardService } from './dashboard.service';

/** لوحة الطالب (الإجراء التالي) وطابور إجراءات المرشد — قراءة من جداول الرحلة القائمة. */
@Module({
  controllers: [GuidanceStudentDashboardController, GuidanceMentorDashboardController],
  providers: [
    GuidanceDashboardService,
    { provide: GUIDANCE_DASHBOARD_REPOSITORY, useClass: GuidanceDashboardPrismaRepository },
  ],
})
export class GuidanceDashboardModule {}
