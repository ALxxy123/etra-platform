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
import { CreateQuizDto, SubmitAttemptDto, UpdateQuizDto } from './dto/quiz.dto';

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
