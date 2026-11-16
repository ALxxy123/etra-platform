import { Module } from '@nestjs/common';
import { CertificatesModule } from '../certificates/certificates.module';
import { BootcampRosterModule } from '../courses/bootcamp-roster.module';
import { EnrollmentsController } from './enrollments.controller';
import { EnrollmentsService } from './enrollments.service';
import { LessonVideoNotesController } from './lesson-video-notes.controller';
import { LessonVideoNotesService } from './lesson-video-notes.service';
import { LearningActivityController } from './learning-activity.controller';
import { LearningActivityService } from './learning-activity.service';

@Module({
  imports: [CertificatesModule, BootcampRosterModule],
  controllers: [EnrollmentsController, LessonVideoNotesController, LearningActivityController],
  providers: [EnrollmentsService, LessonVideoNotesService, LearningActivityService],
  exports: [EnrollmentsService],
})
export class EnrollmentsModule {}
