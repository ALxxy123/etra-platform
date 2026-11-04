import { Module } from '@nestjs/common';
import { CertificatesModule } from '../certificates/certificates.module';
import { BootcampRosterModule } from '../courses/bootcamp-roster.module';
import { CoursesModule } from '../courses/courses.module';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { SessionRemindersService } from './session-reminders.service';
import { SessionAccessService } from './session-access.service';
import { SESSIONS_REPOSITORY } from './sessions.repository';
import { PrismaSessionsRepository } from './sessions.prisma.repository';

@Module({
  imports: [CoursesModule, BootcampRosterModule, CertificatesModule],
  controllers: [SessionsController],
  providers: [
    SessionsService,
    SessionRemindersService,
    SessionAccessService,
    { provide: SESSIONS_REPOSITORY, useClass: PrismaSessionsRepository },
  ],
  exports: [SessionsService, SessionAccessService, SESSIONS_REPOSITORY],
})
export class SessionsModule {}
