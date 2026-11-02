import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { QuizzesService } from './quizzes.service';
import {
  CreateQuestionDto,
  CreateQuizDto,
  SubmitAttemptDto,
  UpdateQuestionDto,
  UpdateQuizDto,
} from './dto/quiz.dto';

@ApiTags('quizzes')
@ApiBearerAuth()
@Controller('quizzes')
export class QuizzesController {
  constructor(private readonly quizzes: QuizzesService) {}

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post()
  create(@Body() dto: CreateQuizDto, @CurrentUser() user: AuthUser) {
    return this.quizzes.create(dto, user);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateQuizDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quizzes.update(id, dto, user);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Delete(':id')
  delete(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.quizzes.delete(id, user);
  }

  // مسارات الإدارة تُعلَن قبل `:id` كي لا يبتلع الجزءَ الثابت أيُّ مطابقة عامة
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get('course/:courseId')
  listForCourse(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quizzes.listForCourse(courseId, user);
  }

  /** اختبارات المعسكر بأسئلتها وحلولها — لمعاينة الأدمن والمرشد. */
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get('course/:courseId/full')
  listFullForCourse(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quizzes.listForCourseWithQuestions(courseId, user);
  }

  /** اختبارات كل معسكرات الطالب بحاله فيها — قبل `:id` كي لا تُقرأ «mine» معرّفاً. */
  @Roles(ROLES.STUDENT)
  @Get('mine')
  mine(@CurrentUser('id') userId: string) {
    return this.quizzes.listMine(userId);
  }

  /** مراجعة محاولة مسلَّمة: الطالب لمحاولاته، والمرشد المالك والأدمن لأيّ محاولة. */
  @Roles(ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT)
  @Get('attempts/:attemptId/review')
  review(
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quizzes.reviewAttempt(attemptId, user);
  }

  /** نتائج الطلاب وتحليل الأسئلة — للمرشد المالك والأدمن. */
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get(':id/results')
  results(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.quizzes.resultsForManager(id, user);
  }

  /** نسخة المرشد: تكشف الإجابات الصحيحة، بخلاف `GET :id` الموجّهة للطالب */
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get(':id/manage')
  manage(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.quizzes.getForManagement(id, user);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post(':id/questions')
  createQuestion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quizzes.createQuestion(id, dto, user);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Patch('questions/:questionId')
  updateQuestion(
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() dto: UpdateQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quizzes.updateQuestion(questionId, dto, user);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Delete('questions/:questionId')
  deleteQuestion(
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quizzes.deleteQuestion(questionId, user);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT)
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.quizzes.getForStudent(id, user);
  }

  @Roles(ROLES.STUDENT)
  @Post(':id/attempts')
  start(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.quizzes.startAttempt(userId, id);
  }

  @Roles(ROLES.STUDENT)
  @Post('attempts/:attemptId/submit')
  submit(
    @CurrentUser('id') userId: string,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() dto: SubmitAttemptDto,
  ) {
    return this.quizzes.submitAttempt(userId, attemptId, dto);
  }

  @Roles(ROLES.STUDENT)
  @Get(':id/attempts')
  myAttempts(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.quizzes.listMyAttempts(userId, id);
  }
}
