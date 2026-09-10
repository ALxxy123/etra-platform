import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { SessionsService } from './sessions.service';
import {
  ActionItemDto,
  BatchSessionsDto,
  BookSessionDto,
  CompleteSessionDto,
  CreateScheduleDto,
  CreateSessionDto,
  JoinSessionDto,
  RecordingDto,
  UpdateActionItemDto,
  UpdateSessionDto,
} from './dto/session.dto';

type Scope = 'upcoming' | 'past' | 'all';

/** يقصر النطاق على القيم المعروفة — قيمة غريبة تعني «القادمة» لا انهياراً. */
function toScope(value?: string): Scope {
  return value === 'past' || value === 'all' ? value : 'upcoming';
}

@ApiTags('sessions')
@ApiBearerAuth()
@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  // ───────── مسارات ثابتة قبل `:id` كي لا تبتلعها المطابقة العامة ─────────

  @Roles(ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT)
  @Get('mine')
  mine(@CurrentUser() user: AuthUser, @Query('scope') scope?: string) {
    return this.sessions.listMine(user, toScope(scope));
  }

  /** جلسات المستخدم كمشارك — يستعملها المرشد لعرض ما حجزه كمتعلّم. */
  @Roles(ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT)
  @Get('attending')
  attending(@CurrentUser('id') userId: string, @Query('scope') scope?: string) {
    return this.sessions.listAsParticipant(userId, toScope(scope));
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT)
  @Get('slots')
  slots(@Query('mentorId') mentorId?: string) {
    return this.sessions.listAvailableSlots(mentorId);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT)
  @Get('group-open')
  openGroups() {
    return this.sessions.listOpenGroupSessions();
  }

  @Roles(ROLES.STUDENT)
  @Post('book')
  book(@CurrentUser('id') userId: string, @Body() dto: BookSessionDto) {
    return this.sessions.book(userId, dto);
  }

  // ───────────────────────── تقويم توفّر المرشد ─────────────────────────

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get('schedule')
  listSchedule(@CurrentUser('id') mentorId: string) {
    return this.sessions.listSchedules(mentorId);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post('schedule')
  createSchedule(@CurrentUser() user: AuthUser, @Body() dto: CreateScheduleDto) {
    return this.sessions.createSchedule(user, dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Delete('schedule/:id')
  deleteSchedule(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.sessions.deleteSchedule(user, id);
  }

  // ───────────────────────── مهام الجلسة وأهدافها ─────────────────────────

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Patch('action-items/:id')
  updateActionItem(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateActionItemDto,
  ) {
    return this.sessions.updateActionItem(user, id, dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Delete('action-items/:id')
  deleteActionItem(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.sessions.deleteActionItem(user, id);
  }

  // ─────────────────────────── الجلسة الواحدة ───────────────────────────

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateSessionDto) {
    return this.sessions.create(user, dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT)
  @Get(':id')
  getOne(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.getOne(user, id);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSessionDto,
  ) {
    return this.sessions.update(user, id, dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Delete(':id')
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.cancel(user, id);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post(':id/complete')
  complete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteSessionDto,
  ) {
    return this.sessions.complete(user, id, dto);
  }

  /** جدول معسكر كامل دفعةً واحدة — من «منشئ الجدول» عند المرشد. */
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post('course/:courseId/batch')
  createBatch(
    @CurrentUser() user: AuthUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: BatchSessionsDto,
  ) {
    return this.sessions.createBatch(user, courseId, dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get('course/:courseId')
  listForCourse(
    @CurrentUser() user: AuthUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return this.sessions.listForCourse(user, courseId);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Put(':id/recording')
  setRecording(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordingDto,
  ) {
    return this.sessions.setRecording(user, id, dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post(':id/action-items')
  addActionItem(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ActionItemDto,
  ) {
    return this.sessions.addActionItem(user, id, dto);
  }

  @Roles(ROLES.STUDENT)
  @Post(':id/join')
  join(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: JoinSessionDto,
  ) {
    return this.sessions.join(userId, id, dto);
  }

  /**
   * يسجّل الطالب حضوره عند ضغط زرّ الدخول. إحصاءٌ لا بوّابة: فشلُه لا يمنع
   * الطالب من فتح رابط الجلسة، ولذلك تتجاهل الواجهة خطأه.
   */
  @Roles(ROLES.STUDENT)
  @Post(':id/attendance')
  markAttendance(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.sessions.markSelfAttendance(userId, id);
  }

  @Roles(ROLES.STUDENT)
  @Delete(':id/leave')
  leave(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.leave(userId, id);
  }
}
