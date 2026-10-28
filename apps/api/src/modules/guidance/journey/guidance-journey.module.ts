import { Module } from '@nestjs/common';
import { GuidanceMentorJourneyController, GuidanceStudentJourneyController } from './journey.controller';
import { GUIDANCE_JOURNEY_REPOSITORY } from './journey.repository';
import { GuidanceJourneyPrismaRepository } from './journey.prisma.repository';
import { GuidanceJourneyService } from './journey.service';

/** التحدي الأساسي ومراجعته، وخطة الطالب واعتمادها (بدء مدة الباقة). */
@Module({
  controllers: [GuidanceStudentJourneyController, GuidanceMentorJourneyController],
  providers: [
    GuidanceJourneyService,
    { provide: GUIDANCE_JOURNEY_REPOSITORY, useClass: GuidanceJourneyPrismaRepository },
  ],
})
export class GuidanceJourneyModule {}
