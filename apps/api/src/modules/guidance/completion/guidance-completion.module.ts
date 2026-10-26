import { Module } from '@nestjs/common';
import {
  GuidanceAdminCertificatesController,
  GuidanceCertificateVerifyController,
  GuidanceMentorCompletionController,
  GuidanceStudentCompletionController,
} from './completion.controller';
import { GUIDANCE_COMPLETION_REPOSITORY } from './completion.repository';
import { GuidanceCompletionPrismaRepository } from './completion.prisma.repository';
import { GuidanceCompletionService } from './completion.service';

/** التخرج: التقييم الختامي، وشهادة الإتمام والتحقق منها، وتقرير المهارات قبل وبعد. */
@Module({
  controllers: [
    GuidanceStudentCompletionController,
    GuidanceMentorCompletionController,
    GuidanceCertificateVerifyController,
    GuidanceAdminCertificatesController,
  ],
  providers: [
    GuidanceCompletionService,
    { provide: GUIDANCE_COMPLETION_REPOSITORY, useClass: GuidanceCompletionPrismaRepository },
  ],
})
export class GuidanceCompletionModule {}
