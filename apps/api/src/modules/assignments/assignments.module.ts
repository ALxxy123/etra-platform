import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { CertificatesModule } from '../certificates/certificates.module';
import { AssignmentsController } from './assignments.controller';
import { AssignmentsService } from './assignments.service';
import { SubmissionReviewService } from './submission-review.service';
import { AlumniProjectsController } from './alumni-projects.controller';
import { AlumniProjectsService } from './alumni-projects.service';

@Module({
  imports: [CoursesModule, CertificatesModule],
  controllers: [AssignmentsController, AlumniProjectsController],
  providers: [AssignmentsService, SubmissionReviewService, AlumniProjectsService],
  exports: [AssignmentsService],
})
export class AssignmentsModule {}
