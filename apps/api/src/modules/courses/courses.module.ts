import { Module } from '@nestjs/common';
import { EnrollmentsModule } from '../enrollments/enrollments.module';
import { CoursesController } from './courses.controller';
import { CoursesService } from './courses.service';
import { CourseAccessService } from './course-access.service';
import { BootcampAdminService } from './bootcamp-admin.service';
import { BootcampsService } from './bootcamps.service';
import { BootcampEnrollmentsService } from './bootcamp-enrollments.service';
import { COURSES_REPOSITORY } from './courses.repository';
import { PrismaCoursesRepository } from './courses.prisma.repository';
import { BootcampWaitlistController } from './bootcamp-waitlist.controller';
import { BootcampWaitlistService } from './bootcamp-waitlist.service';
import { BootcampFunnelController } from './bootcamp-funnel.controller';
import { BootcampFunnelService } from './bootcamp-funnel.service';

/**
 * استيراد `EnrollmentsModule` هنا لا يصنع دورة: تلك تستورد
 * `BootcampRosterModule` (وحدة صغيرة بـPrisma وحدها، أُفردت لهذا الغرض
 * بالذات) و`CertificatesModule`، ولا تعود إلى هذه.
 */
@Module({
  imports: [EnrollmentsModule],
  controllers: [CoursesController, BootcampWaitlistController, BootcampFunnelController],
  providers: [
    CoursesService,
    CourseAccessService,
    BootcampsService,
    BootcampEnrollmentsService,
    BootcampAdminService,
    BootcampWaitlistService,
    BootcampFunnelService,
    { provide: COURSES_REPOSITORY, useClass: PrismaCoursesRepository },
  ],
  exports: [
    CoursesService,
    CourseAccessService,
    BootcampsService,
    BootcampAdminService,
    COURSES_REPOSITORY,
  ],
})
export class CoursesModule {}
