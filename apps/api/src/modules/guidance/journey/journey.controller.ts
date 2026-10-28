import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@etra/types';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import {
  CreateGuidancePlanDto,
  GuidancePlanRevisionDto,
  RequestGuidancePlanChangesDto,
  ReviewGuidanceBaselineDto,
  SubmitGuidanceBaselineDto,
  UpdateGuidancePlanDto,
} from './dto/journey.dto';
import { GuidanceJourneyService } from './journey.service';

/** الطالب: رحلته في اشتراكه وحده — التحدي الأساسي واعتماد الخطة. */
@GuidanceFeature()
@ApiTags('guidance')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance')
export class GuidanceStudentJourneyController {
  constructor(private readonly journey: GuidanceJourneyService) {}

  @Get('enrollments/:id/journey')
  view(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.journey.studentJourney(userId, id);
  }

  @Post('enrollments/:id/baseline')
  submitBaseline(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SubmitGuidanceBaselineDto) {
    return this.journey.submitBaseline(userId, id, dto);
  }

  @Post('plans/:id/approve')
  @HttpCode(HttpStatus.OK)
  approve(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GuidancePlanRevisionDto) {
    return this.journey.approvePlan(userId, id, dto.expectedRevision);
  }

  @Post('plans/:id/request-changes')
  @HttpCode(HttpStatus.OK)
  requestChanges(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestGuidancePlanChangesDto,
  ) {
    return this.journey.requestChanges(userId, id, dto);
  }
}

/** المرشد المعيَّن: مراجعة التحدي الأساسي وبناء الخطة. الأدمن يقرأ الرحلة. */
@GuidanceFeature()
@ApiTags('guidance-mentor')
@ApiBearerAuth()
@Roles(ROLES.MENTOR, ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller('guidance/mentor')
export class GuidanceMentorJourneyController {
  constructor(private readonly journey: GuidanceJourneyService) {}

  @Get('enrollments/:id/journey')
  view(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.journey.mentorJourney(user, id);
  }

  @Roles(ROLES.MENTOR)
  @Post('submissions/:id/baseline-review')
  @HttpCode(HttpStatus.OK)
  review(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewGuidanceBaselineDto) {
    return this.journey.reviewBaseline(userId, id, dto);
  }

  @Roles(ROLES.MENTOR)
  @Post('enrollments/:id/plans')
  createPlan(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateGuidancePlanDto) {
    return this.journey.createPlan(userId, id, dto);
  }

  @Roles(ROLES.MENTOR)
  @Put('plans/:id')
  updatePlan(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateGuidancePlanDto) {
    return this.journey.updatePlan(userId, id, dto);
  }

  @Roles(ROLES.MENTOR)
  @Post('plans/:id/propose')
  @HttpCode(HttpStatus.OK)
  propose(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GuidancePlanRevisionDto) {
    return this.journey.proposePlan(userId, id, dto.expectedRevision);
  }
}
