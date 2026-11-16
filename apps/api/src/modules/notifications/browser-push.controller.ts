import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { allowedPushEndpoint, BrowserPushService } from './browser-push.service';

const endpoint = z.string().max(1800).refine(allowedPushEndpoint);
class CheckDeviceDto extends createZodDto(z.strictObject({ endpoint })) {}
class DeviceDto extends createZodDto(z.strictObject({
  endpoint,
  keys: z.strictObject({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
})) {}

@ApiTags('browser-push')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Controller('notifications/browser-push')
export class BrowserPushController {
  constructor(private readonly browserPush: BrowserPushService) {}

  @Get()
  settings(@CurrentUser('id') userId: string) {
    return this.browserPush.settingsFor(userId);
  }

  @Post('status')
  deviceStatus(@CurrentUser('id') userId: string, @Body() body: CheckDeviceDto) {
    return this.browserPush.settingsFor(userId, body.endpoint);
  }

  @Put()
  add(@CurrentUser('id') userId: string, @Body() body: DeviceDto) {
    return this.browserPush.add(userId, body);
  }

  @Post('remove')
  remove(@CurrentUser('id') userId: string, @Body() body: CheckDeviceDto) {
    return this.browserPush.remove(userId, body.endpoint);
  }
}
