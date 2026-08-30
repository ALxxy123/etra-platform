import { Module } from '@nestjs/common';
import { CertificatesModule } from '../certificates/certificates.module';
import { BootcampRosterModule } from '../courses/bootcamp-roster.module';
import { EnrollmentsController } from './enrollments.controller';
import { EnrollmentsService } from './enrollments.service';

@Module({
  imports: [CertificatesModule, BootcampRosterModule],
  controllers: [EnrollmentsController],
  providers: [EnrollmentsService],
  exports: [EnrollmentsService],
})
export class EnrollmentsModule {}
