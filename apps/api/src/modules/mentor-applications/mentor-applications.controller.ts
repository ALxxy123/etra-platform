import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  CreateMentorApplicationDto,
  ReviewMentorApplicationDto,
} from './dto/mentor-application.dto';
import { MentorApplicationsService } from './mentor-applications.service';

@ApiTags('mentor-applications')
@ApiBearerAuth()
@Controller('mentor-applications')
export class MentorApplicationsController {
  constructor(private readonly applications: MentorApplicationsService) {}

  /**
   * عام: يملؤه زائر بلا حساب — فالمرشد لا يسجّل نفسه في إترا.
   *
   * ومُقيَّد بشدّة: مسار كتابة عام بلا مصادقة، فبلا حدّ يُغرق جدول الطلبات
   * ويُغرق الأدمن بإشعارات. والحدّ على غرار بقية المسارات الحسّاسة في المشروع.
   */
  @Public()
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  @Post()
  apply(@Body() dto: CreateMentorApplicationDto) {
    return this.applications.apply(dto);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin')
  list(@Query('status') status?: string) {
    return this.applications.list(status);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/:id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.applications.getOrThrow(id);
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/:id')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewMentorApplicationDto,
    @CurrentUser('id') adminId: string,
  ) {
    return this.applications.review(id, dto, adminId);
  }
}
