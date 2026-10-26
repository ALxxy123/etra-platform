import { Module } from '@nestjs/common';
import { GuidancePackagesModule } from '../packages/guidance-packages.module';
import {
  GuidanceAdminSessionsController,
  GuidanceMentorSessionsController,
  GuidanceStudentSessionsController,
} from './sessions.controller';
import { GUIDANCE_SESSIONS_REPOSITORY } from './sessions.repository';
import { GuidanceSessionsPrismaRepository } from './sessions.prisma.repository';
import { GuidanceSessionsService } from './sessions.service';
import { GuidanceSessionRemindersScheduler } from './session-reminders.scheduler';

/** جلسات الباقة — تستعمل دفتر الاستحقاقات من وحدة الباقات. */
@Module({
  imports: [GuidancePackagesModule],
  controllers: [GuidanceStudentSessionsController, GuidanceMentorSessionsController, GuidanceAdminSessionsController],
  providers: [
    GuidanceSessionsService,
    GuidanceSessionRemindersScheduler,
    { provide: GUIDANCE_SESSIONS_REPOSITORY, useClass: GuidanceSessionsPrismaRepository },
  ],
  exports: [GuidanceSessionRemindersScheduler],
})
export class GuidanceSessionsModule {}
