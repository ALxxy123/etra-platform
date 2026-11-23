import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MESSAGE_CHANNEL } from './channels/message-channel.interface';
import { NoopMessageChannel } from './channels/noop.channel';
import { WhatsAppCloudChannel } from './channels/whatsapp.channel';
import { MessagingService } from './messaging.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { BrowserPushController } from './browser-push.controller';
import { BrowserPushService } from './browser-push.service';
import { AdminNotificationsController } from './admin-notifications.controller';
import { AdminNotificationsService } from './admin-notifications.service';

@Global()
@Module({
  controllers: [NotificationsController, BrowserPushController, AdminNotificationsController],
  providers: [
    NotificationsService,
    BrowserPushService,
    AdminNotificationsService,
    MessagingService,
    NoopMessageChannel,
    WhatsAppCloudChannel,
    {
      // القناة تُختار بمتغيّر واحد. الافتراضي `none` مقصود: قناة رسائل نشطة
      // بلا قصد ترسل إلى أرقام حقيقية وتكلّف مالاً.
      provide: MESSAGE_CHANNEL,
      inject: [ConfigService, WhatsAppCloudChannel, NoopMessageChannel],
      useFactory: (
        config: ConfigService,
        whatsapp: WhatsAppCloudChannel,
        noop: NoopMessageChannel,
      ) =>
        config.get<string>('MESSAGE_CHANNEL_PROVIDER') === 'whatsapp'
          ? whatsapp
          : noop,
    },
  ],
  exports: [NotificationsService, MessagingService],
})
export class NotificationsModule {}
