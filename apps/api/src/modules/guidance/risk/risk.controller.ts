import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@etra/types';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { FollowUpGuidanceRiskDto, ResolveGuidanceRiskDto } from './dto/risk.dto';
import { GuidanceRiskScheduler } from './risk.scheduler';
import { GuidanceRiskService } from './risk.service';

/**
 * المرشد مالك الإجراء في تنبيهات طلابه المعيَّنين: يوثّق تدخّله ويغلق، أو يؤجّل المتابعة.
 * الأدمن ينفّذ الإجراءين على أي تنبيه. لا مسار للطالب: التنبيه شأن الفريق.
 */
@GuidanceFeature()
@ApiTags('guidance-mentor')
@ApiBearerAuth()
@Roles(ROLES.MENTOR, ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller('guidance/mentor/risk-flags')
export class GuidanceMentorRiskController {
  constructor(private readonly risk: GuidanceRiskService) {}

  @Roles(ROLES.MENTOR)
  @Get()
  list(@CurrentUser('id') userId: string) {
    return this.risk.mentorList(userId);
  }

  @Post(':id/resolve')
  @HttpCode(HttpStatus.OK)
  resolve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ResolveGuidanceRiskDto) {
    return this.risk.resolve(user, id, dto);
  }

  @Post(':id/follow-up')
  @HttpCode(HttpStatus.OK)
  followUp(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: FollowUpGuidanceRiskDto) {
    return this.risk.followUp(user, id, dto);
  }
}

/** الأدمن (المشرف): كل التنبيهات بمالكها وموعد متابعتها، وتشغيل الفحص بلا انتظار موعده. */
@GuidanceFeature()
@ApiTags('guidance-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller('guidance/admin/risk-flags')
export class GuidanceAdminRiskController {
  constructor(
    private readonly risk: GuidanceRiskService,
    private readonly scheduler: GuidanceRiskScheduler,
  ) {}

  @Get()
  list() {
    return this.risk.adminList();
  }

  /** الفحص نفسه الذي تشغّله المهمة كل ساعة — آمن الإعادة والتزامن. */
  @Post('scan')
  @HttpCode(HttpStatus.OK)
  scan() {
    return this.scheduler.run(new Date());
  }
}
