import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import { createZodDto } from 'nestjs-zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminNotificationsService, sendDirectNotificationSchema } from './admin-notifications.service';

class SendDirectNotificationDto extends createZodDto(sendDirectNotificationSchema) {}

@ApiTags('notifications')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Controller('notifications/admin')
export class AdminNotificationsController {
  constructor(private readonly adminNotifications: AdminNotificationsService) {}

  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('send')
  send(@CurrentUser('id') adminId: string, @Body() body: SendDirectNotificationDto) {
    return this.adminNotifications.send(adminId, body);
  }
}
