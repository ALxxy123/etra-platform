import { Module } from '@nestjs/common';
import { GuidanceMentorController, GuidanceMentoringAdminController } from './mentoring.controller';
import { GUIDANCE_MENTORING_REPOSITORY } from './mentoring.repository';
import { GuidanceMentoringPrismaRepository } from './mentoring.prisma.repository';
import { GuidanceMentoringService } from './mentoring.service';

@Module({
  controllers: [GuidanceMentoringAdminController, GuidanceMentorController],
  providers: [
    GuidanceMentoringService,
    { provide: GUIDANCE_MENTORING_REPOSITORY, useClass: GuidanceMentoringPrismaRepository },
  ],
  exports: [GuidanceMentoringService],
})
export class GuidanceMentoringModule {}
