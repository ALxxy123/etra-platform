import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { LessonTutorService } from './lesson-tutor.service';

class TutorQuestionDto extends createZodDto(z.strictObject({ question: z.string().trim().min(3).max(800) })) {}

@ApiTags('lesson-tutor')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Controller('lessons/:lessonId/tutor')
export class LessonTutorController {
  constructor(private readonly tutor: LessonTutorService) {}

  @Get()
  availability(@CurrentUser('id') id: string, @Param('lessonId', ParseUUIDPipe) lessonId: string) {
    return this.tutor.availability(id, lessonId);
  }

  @Post()
  @Throttle({ default: { ttl: 60_000, limit: 4 } })
  ask(@CurrentUser('id') id: string, @Param('lessonId', ParseUUIDPipe) lessonId: string, @Body() input: TutorQuestionDto) {
    return this.tutor.ask(id, lessonId, input.question);
  }
}
