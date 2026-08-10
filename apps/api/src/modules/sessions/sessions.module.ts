import { Module } from '@nestjs/common';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { SessionRemindersService } from './session-reminders.service';
import { SessionAccessService } from './session-access.service';
import { SESSIONS_REPOSITORY } from './sessions.repository';
import { PrismaSessionsRepository } from './sessions.prisma.repository';

@Module({
  controllers: [SessionsController],
  providers: [
    SessionsService,
    SessionRemindersService,
    SessionAccessService,
    { provide: SESSIONS_REPOSITORY, useClass: PrismaSessionsRepository },
  ],
  exports: [SessionsService, SESSIONS_REPOSITORY],
})
export class SessionsModule {}
