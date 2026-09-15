import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { DiscordAdminService } from './discord-admin.service';
import { BootcampDiscordConfigDto, DiscordDiagnosticsDto } from './dto/discord.dto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** إعداد Discord وفحصه وحالات فشل المزامنة — للأدمن وحده. */
@ApiTags('integrations/discord (admin)')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Controller('integrations/discord/admin')
export class DiscordAdminController {
  constructor(private readonly admin: DiscordAdminService) {}

  @Get('bootcamps/:courseId/config')
  getConfig(@Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.admin.getConfig(courseId);
  }

  @Put('bootcamps/:courseId/config')
  saveConfig(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: BootcampDiscordConfigDto,
    @CurrentUser('id') actorId: string,
  ) {
    return this.admin.saveConfig(courseId, dto, actorId);
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  @Post('bootcamps/:courseId/diagnostics')
  diagnose(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: DiscordDiagnosticsDto,
  ) {
    return this.admin.diagnose(courseId, dto);
  }

  @Get('sync-failures')
  failures(@Query('courseId') courseId?: string) {
    return this.admin.failures(courseId && UUID.test(courseId) ? courseId : null);
  }

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @HttpCode(HttpStatus.OK)
  @Post('sync-failures/retry')
  retry(@Query('courseId') courseId?: string) {
    return this.admin.retryFailures(courseId && UUID.test(courseId) ? courseId : null);
  }
}
