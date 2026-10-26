import { Module } from '@nestjs/common';
import { GuidanceStaffEvidenceFilesController, GuidanceStudentEvidenceFilesController } from './evidence-files.controller';
import { GUIDANCE_EVIDENCE_FILES_REPOSITORY } from './evidence-files.repository';
import { GuidanceEvidenceFilesPrismaRepository } from './evidence-files.prisma.repository';
import { GuidanceEvidenceFilesService } from './evidence-files.service';

/** ملفات الأدلة المرفوعة: خاصّة بالاشتراك، مسودة حتى تدخل تسليماً ثابتاً. */
@Module({
  controllers: [GuidanceStudentEvidenceFilesController, GuidanceStaffEvidenceFilesController],
  providers: [GuidanceEvidenceFilesService, { provide: GUIDANCE_EVIDENCE_FILES_REPOSITORY, useClass: GuidanceEvidenceFilesPrismaRepository }],
  exports: [GuidanceEvidenceFilesService],
})
export class GuidanceEvidenceModule {}
