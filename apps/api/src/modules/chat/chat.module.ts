import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { StorageModule } from '../storage/storage.module';
import { ChatMediaService } from './chat-media.service';
import { AdminChatController } from './admin-chat.controller';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { ChatAccessService } from './chat-access.service';
import { CHAT_REPOSITORY } from './chat.repository';
import { PrismaChatRepository } from './chat.prisma.repository';

@Module({
  imports: [RealtimeModule, StorageModule],
  controllers: [ChatController, AdminChatController],
  providers: [
    ChatService,
    ChatAccessService,
    ChatMediaService,
    { provide: CHAT_REPOSITORY, useClass: PrismaChatRepository },
  ],
  exports: [ChatService],
})
export class ChatModule {}
