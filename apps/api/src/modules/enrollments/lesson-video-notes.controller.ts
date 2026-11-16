import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { LessonVideoNotesService } from './lesson-video-notes.service';

class SaveVideoNoteDto extends createZodDto(z.strictObject({
  atSecond: z.number().int().min(0).max(86_400),
  body: z.string().trim().max(500),
})) {}

@ApiTags('lesson-video-notes')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Controller('enrollments/lessons/:lessonId/video-notes')
export class LessonVideoNotesController {
  constructor(private readonly notes: LessonVideoNotesService) {}

  @Get()
  list(@CurrentUser('id') studentId: string, @Param('lessonId', ParseUUIDPipe) lessonId: string) {
    return this.notes.list(studentId, lessonId);
  }

  @Put()
  save(
    @CurrentUser('id') studentId: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() dto: SaveVideoNoteDto,
  ) {
    return this.notes.save(studentId, lessonId, dto);
  }

  @Delete(':noteId')
  remove(
    @CurrentUser('id') studentId: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
  ) {
    return this.notes.remove(studentId, lessonId, noteId);
  }
}
