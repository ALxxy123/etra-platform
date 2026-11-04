import { Module } from '@nestjs/common';
import { MentorMessagesController } from './mentor-messages.controller';
import { MentorMessagesDispatcher } from './mentor-messages.dispatcher';
import { MentorMessagesService } from './mentor-messages.service';

/** يعتمد `PrismaService` و`MailService` العالميّين وحدهما — لا دورات استيراد. */
@Module({
  controllers: [MentorMessagesController],
  providers: [MentorMessagesService, MentorMessagesDispatcher],
})
export class MentorMessagesModule {}
