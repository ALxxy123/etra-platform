import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MailModule } from '../mail/mail.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { MentorApplicationsController } from './mentor-applications.controller';
import { MentorApplicationsService } from './mentor-applications.service';
import { MENTOR_APPLICATIONS_REPOSITORY } from './mentor-applications.repository';
import { PrismaMentorApplicationsRepository } from './mentor-applications.prisma.repository';

@Module({
  imports: [AuthModule, MailModule, NotificationsModule],
  controllers: [MentorApplicationsController],
  providers: [
    MentorApplicationsService,
    {
      provide: MENTOR_APPLICATIONS_REPOSITORY,
      useClass: PrismaMentorApplicationsRepository,
    },
  ],
  exports: [MentorApplicationsService],
})
export class MentorApplicationsModule {}
