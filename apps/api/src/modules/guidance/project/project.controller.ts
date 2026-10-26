import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@etra/types';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import {
  AssignGuidanceProjectDto,
  GrantGuidanceProjectCycleDto,
  RecordGuidanceDefenseDto,
  ReviewGuidanceProjectDto,
  SubmitGuidanceProjectDto,
} from './dto/project.dto';
import { GuidanceProjectService } from './project.service';

/** الطالب: مشروعه النهائي في اشتراكه وحده — التصميم (إن شملته باقته) ثم التنفيذ. */
@GuidanceFeature()
@ApiTags('guidance')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance')
export class GuidanceStudentProjectController {
  constructor(private readonly project: GuidanceProjectService) {}

  @Get('enrollments/:id/project')
  view(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.project.studentProject(userId, id);
  }

  @Post('enrollments/:id/project/design')
  submitDesign(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SubmitGuidanceProjectDto) {
    return this.project.submit(userId, id, 'DESIGN', dto);
  }

  @Post('enrollments/:id/project/submissions')
  submitBuild(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SubmitGuidanceProjectDto) {
    return this.project.submit(userId, id, 'BUILD', dto);
  }
}

/** المرشد المعيَّن: إسناد المشروع ومراجعته وتسجيل الدفاع. الأدمن يقرأ. */
@GuidanceFeature()
@ApiTags('guidance-mentor')
@ApiBearerAuth()
@Roles(ROLES.MENTOR, ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller('guidance/mentor')
export class GuidanceMentorProjectController {
  constructor(private readonly project: GuidanceProjectService) {}

  @Get('enrollments/:id/project')
  view(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.project.mentorProject(user, id);
  }

  @Roles(ROLES.MENTOR)
  @Put('enrollments/:id/project')
  assign(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignGuidanceProjectDto) {
    return this.project.assign(userId, id, dto);
  }

  @Roles(ROLES.MENTOR)
  @Post('project-submissions/:id/review')
  @HttpCode(HttpStatus.OK)
  review(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewGuidanceProjectDto) {
    return this.project.review(userId, id, dto);
  }

  @Roles(ROLES.MENTOR)
  @Post('projects/:id/defense')
  @HttpCode(HttpStatus.OK)
  defense(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RecordGuidanceDefenseDto) {
    return this.project.defense(userId, id, dto);
  }
}

/** الأدمن: منح دورة إعادة تسليم إضافية — رصيد مدفوع يتغيّر بسبب وسجل. */
@GuidanceFeature()
@ApiTags('guidance-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller('guidance/admin/projects')
export class GuidanceAdminProjectController {
  constructor(private readonly project: GuidanceProjectService) {}

  @Post(':id/grant-cycle')
  @HttpCode(HttpStatus.OK)
  grantCycle(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GrantGuidanceProjectCycleDto) {
    return this.project.grantCycle(userId, id, dto);
  }
}
