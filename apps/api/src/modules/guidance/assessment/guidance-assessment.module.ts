import { Module } from '@nestjs/common';
import { GuidanceAssessmentController } from './assessment.controller';
import { GUIDANCE_ASSESSMENT_REPOSITORY } from './assessment.repository';
import { GuidanceAssessmentPrismaRepository } from './assessment.prisma.repository';
import { GuidanceAssessmentService } from './assessment.service';
import { GuidanceQuestionsAdminController } from './questions-admin.controller';
import { GuidanceQuestionsAuthoringController } from './questions-authoring.controller';
import { GuidanceQuestionsAuthoringService } from './questions-authoring.service';

@Module({
  controllers: [GuidanceAssessmentController, GuidanceQuestionsAdminController, GuidanceQuestionsAuthoringController],
  providers: [
    GuidanceAssessmentService,
    GuidanceQuestionsAuthoringService,
    { provide: GUIDANCE_ASSESSMENT_REPOSITORY, useClass: GuidanceAssessmentPrismaRepository },
  ],
  exports: [GuidanceAssessmentService],
})
export class GuidanceAssessmentModule {}
