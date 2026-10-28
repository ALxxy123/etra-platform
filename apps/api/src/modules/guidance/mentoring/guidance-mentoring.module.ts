import { Module } from '@nestjs/common';
import { GuidancePackagesModule } from '../packages/guidance-packages.module';
import { GuidanceMentorController, GuidanceMentoringAdminController } from './mentoring.controller';
import { GUIDANCE_MENTORING_REPOSITORY } from './mentoring.repository';
import { GuidanceMentoringPrismaRepository } from './mentoring.prisma.repository';
import { GuidanceMentoringService } from './mentoring.service';

@Module({
  // دفتر الاستحقاقات: تغيير المرشد يحرّر رصيد الجلسات المحجوزة مع السابق.
  imports: [GuidancePackagesModule],
  controllers: [GuidanceMentoringAdminController, GuidanceMentorController],
  providers: [
    GuidanceMentoringService,
    { provide: GUIDANCE_MENTORING_REPOSITORY, useClass: GuidanceMentoringPrismaRepository },
  ],
  exports: [GuidanceMentoringService],
})
export class GuidanceMentoringModule {}
