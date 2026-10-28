import { Module } from '@nestjs/common';
import {
  GuidanceAdminAppealsController,
  GuidanceMentorProgressController,
  GuidanceStudentProgressController,
} from './progress.controller';
import { GUIDANCE_PROGRESS_REPOSITORY } from './progress.repository';
import { GuidanceProgressPrismaRepository } from './progress.prisma.repository';
import { GuidanceProgressService } from './progress.service';

/** مراحل الخطة: آلة الحالات، التسليم والمراجعة، المحاولات، الاعتراض، وأدلة المهارات. */
@Module({
  controllers: [GuidanceStudentProgressController, GuidanceMentorProgressController, GuidanceAdminAppealsController],
  providers: [
    GuidanceProgressService,
    { provide: GUIDANCE_PROGRESS_REPOSITORY, useClass: GuidanceProgressPrismaRepository },
  ],
})
export class GuidanceProgressModule {}
