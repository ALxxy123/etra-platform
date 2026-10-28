import { Module } from '@nestjs/common';
import { GuidancePackagesModule } from '../packages/guidance-packages.module';
import {
  GuidanceAdminProjectController,
  GuidanceMentorProjectController,
  GuidanceStudentProjectController,
} from './project.controller';
import { GUIDANCE_PROJECT_REPOSITORY } from './project.repository';
import { GuidanceProjectPrismaRepository } from './project.prisma.repository';
import { GuidanceProjectService } from './project.service';

/** المشروع النهائي والدفاع — دورات إعادة التسليم من دفتر الاستحقاقات في وحدة الباقات. */
@Module({
  imports: [GuidancePackagesModule],
  controllers: [GuidanceStudentProjectController, GuidanceMentorProjectController, GuidanceAdminProjectController],
  providers: [
    GuidanceProjectService,
    { provide: GUIDANCE_PROJECT_REPOSITORY, useClass: GuidanceProjectPrismaRepository },
  ],
})
export class GuidanceProjectModule {}
