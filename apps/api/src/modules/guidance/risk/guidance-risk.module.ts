import { Module } from '@nestjs/common';
import { GuidanceAdminRiskController, GuidanceMentorRiskController } from './risk.controller';
import { GUIDANCE_RISK_REPOSITORY } from './risk.repository';
import { GuidanceRiskPrismaRepository } from './risk.prisma.repository';
import { GuidanceRiskScheduler } from './risk.scheduler';
import { GuidanceRiskService } from './risk.service';

/** اكتشاف التعثّر والتدخّل: كاشف دوري بلا تنبيه مكرر، وتوثيق ما فعله الفريق. */
@Module({
  controllers: [GuidanceMentorRiskController, GuidanceAdminRiskController],
  providers: [GuidanceRiskService, GuidanceRiskScheduler, { provide: GUIDANCE_RISK_REPOSITORY, useClass: GuidanceRiskPrismaRepository }],
  exports: [GuidanceRiskScheduler],
})
export class GuidanceRiskModule {}
