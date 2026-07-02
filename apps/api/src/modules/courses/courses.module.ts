import { Module } from '@nestjs/common';
import { CoursesController } from './courses.controller';
import { CoursesService } from './courses.service';
import { COURSES_REPOSITORY } from './courses.repository';
import { PrismaCoursesRepository } from './courses.prisma.repository';

@Module({
  controllers: [CoursesController],
  providers: [
    CoursesService,
    { provide: COURSES_REPOSITORY, useClass: PrismaCoursesRepository },
  ],
  exports: [CoursesService, COURSES_REPOSITORY],
})
export class CoursesModule {}
