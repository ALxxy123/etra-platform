import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '@etra/types';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { allowedPushEndpoint, BrowserPushService } from './browser-push.service';

const endpoint = z.string().max(1800).refine(allowedPushEndpoint);
class CheckDeviceDto extends createZodDto(z.strictObject({ endpoint })) {}
class TestDeviceDto extends createZodDto(z.strictObject({ endpoint: endpoint.optional() })) {}
class DeviceDto extends createZodDto(z.strictObject({
  endpoint,
  keys: z.strictObject({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
})) {}

/**
 * إشعارات الجوال لكل حساب مسجَّل — طالب، مرشد، أدمن، سفير، مالية. كلٌّ يفعّلها
 * على أجهزته هو، والاشتراك مقيَّد بصاحبه في الخدمة.
 */
@ApiTags('browser-push')
@ApiBearerAuth()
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

  /** «أرسل إشعاراً تجريبياً» — لأجهزة صاحب الحساب فقط، ومقيَّد العدد. */
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  @Post('test')
  test(@CurrentUser() user: AuthUser, @Body() body: TestDeviceDto) {
    return this.browserPush.sendTest(user, body.endpoint);
  }
}
