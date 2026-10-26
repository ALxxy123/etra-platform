import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseEnumPipe, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@etra/types';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { GUIDANCE_APPEAL_STATUSES, type GuidanceAppealStatus } from '@etra/validators';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import {
  AppealGuidanceReviewDto,
  GrantGuidanceAttemptDto,
  ResolveGuidanceAppealDto,
  ReviewGuidanceMilestoneDto,
  SubmitGuidanceMilestoneDto,
} from './dto/progress.dto';
import { GuidanceProgressService } from './progress.service';

/** الطالب: مراحل خطته — البدء والتسليم والاعتراض، في اشتراكه وحده. */
@GuidanceFeature()
@ApiTags('guidance')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance')
export class GuidanceStudentProgressController {
  constructor(private readonly progress: GuidanceProgressService) {}

  @Get('enrollments/:id/progress')
  overview(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.progress.studentOverview(userId, id);
  }

  @Get('enrollments/:id/milestones/:milestoneId')
  milestone(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
  ) {
    return this.progress.studentMilestone(userId, id, milestoneId);
  }

  @Post('enrollments/:id/milestones/:milestoneId/start')
  @HttpCode(HttpStatus.OK)
  start(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
  ) {
    return this.progress.start(userId, id, milestoneId);
  }

  @Post('enrollments/:id/milestones/:milestoneId/submissions')
  submit(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Body() dto: SubmitGuidanceMilestoneDto,
  ) {
    return this.progress.submit(userId, id, milestoneId, dto);
  }

  @Post('reviews/:id/appeal')
  appeal(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AppealGuidanceReviewDto) {
    return this.progress.appeal(userId, id, dto);
  }
}

/** المرشد المعيَّن: طابور المراجعة والتقييم بالـRubric والمحاولة الإضافية. الأدمن يقرأ. */
@GuidanceFeature()
@ApiTags('guidance-mentor')
@ApiBearerAuth()
@Roles(ROLES.MENTOR, ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller('guidance/mentor')
export class GuidanceMentorProgressController {
  constructor(private readonly progress: GuidanceProgressService) {}

  @Roles(ROLES.MENTOR)
  @Get('reviews')
  queue(@CurrentUser('id') userId: string) {
    return this.progress.reviewQueue(userId);
  }

  @Get('enrollments/:id/progress')
  overview(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.progress.mentorOverview(user, id);
  }

  @Get('submissions/:id')
  submission(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.progress.submissionForReview(user, id);
  }

  @Roles(ROLES.MENTOR)
  @Post('submissions/:id/start-review')
  @HttpCode(HttpStatus.OK)
  startReview(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.progress.startReview(userId, id);
  }

  @Roles(ROLES.MENTOR)
  @Post('submissions/:id/review')
  @HttpCode(HttpStatus.OK)
  review(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewGuidanceMilestoneDto) {
    return this.progress.review(userId, id, dto);
  }

  @Roles(ROLES.MENTOR)
  @Post('progress/:id/grant-attempt')
  @HttpCode(HttpStatus.OK)
  grantAttempt(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GrantGuidanceAttemptDto) {
    return this.progress.grantAttempt(userId, id, dto);
  }
}

/** الأدمن (مالك المسار): البتّ في اعتراضات المراجعة — طرف غير المرشد الذي راجع. */
@GuidanceFeature()
@ApiTags('guidance-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller('guidance/admin/appeals')
export class GuidanceAdminAppealsController {
  constructor(private readonly progress: GuidanceProgressService) {}

  @Get()
  list(@Query('status', new ParseEnumPipe(GUIDANCE_APPEAL_STATUSES, { optional: true })) status?: GuidanceAppealStatus) {
    return this.progress.adminAppeals(status);
  }

  @Post(':id/resolve')
  @HttpCode(HttpStatus.OK)
  resolve(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ResolveGuidanceAppealDto) {
    return this.progress.resolveAppeal(userId, id, dto);
  }
}
