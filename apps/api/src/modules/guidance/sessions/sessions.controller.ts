import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from 'nestjs-zod';
import type { AuthUser } from '@etra/types';
import {
  GUIDANCE_SESSION_STATUSES,
  recordGuidanceSessionOutcomeSchema,
  type GuidanceSessionStatus,
  type RecordGuidanceSessionOutcomeInput,
} from '@etra/validators';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceReasonDto } from '../catalog/dto/catalog.dto';
import { BookGuidanceSessionDto, CreateGuidanceMentorSlotsDto, RescheduleGuidanceSessionDto } from './dto/sessions.dto';
import { GuidanceSessionsService } from './sessions.service';

/** الطالب: جلسات اشتراكه وحده — اشتراك غيره وجلسة غيره 404. */
@GuidanceFeature()
@ApiTags('guidance')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance')
export class GuidanceStudentSessionsController {
  constructor(private readonly sessions: GuidanceSessionsService) {}

  @Get('enrollments/:id/sessions')
  view(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.studentView(userId, id);
  }

  @Post('enrollments/:id/sessions')
  book(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: BookGuidanceSessionDto) {
    return this.sessions.book(userId, id, dto);
  }

  @Post('sessions/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.cancel(userId, id);
  }

  @Post('sessions/:id/reschedule')
  @HttpCode(HttpStatus.OK)
  reschedule(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RescheduleGuidanceSessionDto,
  ) {
    return this.sessions.reschedule(userId, id, dto.slotId);
  }
}

/** المرشد: مواعيده وجلسات طلابه ونتائجها. الأدمن يلغي أي موعد ويقرأ أي جلسة. */
@GuidanceFeature()
@ApiTags('guidance-mentor')
@ApiBearerAuth()
@Roles(ROLES.MENTOR, ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller('guidance/mentor')
export class GuidanceMentorSessionsController {
  constructor(private readonly sessions: GuidanceSessionsService) {}

  @Roles(ROLES.MENTOR)
  @Get('slots')
  slots(@CurrentUser() user: AuthUser) {
    return this.sessions.mentorSlots(user);
  }

  @Roles(ROLES.MENTOR)
  @Post('slots')
  createSlots(@CurrentUser() user: AuthUser, @Body() dto: CreateGuidanceMentorSlotsDto) {
    return this.sessions.createSlots(user, dto);
  }

  @Post('slots/:id/cancel')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelSlot(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GuidanceReasonDto) {
    return this.sessions.cancelSlot(user, id, dto.reason);
  }

  @Get('sessions/:id')
  session(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.sessionDetail(user, id);
  }

  /** النتيجة بمخططها صراحةً: اتحاد مميَّز لا يصلح صنفاً. */
  @Roles(ROLES.MENTOR)
  @Post('sessions/:id/outcome')
  @HttpCode(HttpStatus.OK)
  outcome(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(recordGuidanceSessionOutcomeSchema)) dto: RecordGuidanceSessionOutcomeInput,
  ) {
    return this.sessions.recordOutcome(userId, id, dto);
  }
}

/** الأدمن: كل الجلسات، وتسجيل غياب المرشد بسبب (يعيد الرصيد للطالب). */
@GuidanceFeature()
@ApiTags('guidance-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller('guidance/admin/sessions')
export class GuidanceAdminSessionsController {
  constructor(private readonly sessions: GuidanceSessionsService) {}

  @Get()
  list(
    @Query('status', new ParseEnumPipe(GUIDANCE_SESSION_STATUSES, { optional: true }))
    status?: GuidanceSessionStatus,
  ) {
    return this.sessions.adminSessions(status);
  }

  @Post(':id/mentor-no-show')
  @HttpCode(HttpStatus.OK)
  mentorNoShow(@CurrentUser('id') actorId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GuidanceReasonDto) {
    return this.sessions.mentorNoShow(actorId, id, dto.reason);
  }
}
