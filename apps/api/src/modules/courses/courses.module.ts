import { Module } from '@nestjs/common';
import { CoursesController } from './courses.controller';
import { CoursesService } from './courses.service';
import { CourseAccessService } from './course-access.service';
import { BootcampsService } from './bootcamps.service';
import { COURSES_REPOSITORY } from './courses.repository';
import { PrismaCoursesRepository } from './courses.prisma.repository';

@Module({
  controllers: [CoursesController],
  providers: [
    CoursesService,
    CourseAccessService,
    BootcampsService,
    { provide: COURSES_REPOSITORY, useClass: PrismaCoursesRepository },
  ],
  exports: [CoursesService, CourseAccessService, BootcampsService, COURSES_REPOSITORY],
})
export class CoursesModule {}
