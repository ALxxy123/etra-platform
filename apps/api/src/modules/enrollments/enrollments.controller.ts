import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { EnrollmentsService } from './enrollments.service';
import { EnrollDto, UpdateProgressDto } from './dto/progress.dto';

@ApiTags('enrollments')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Controller('enrollments')
export class EnrollmentsController {
  constructor(private readonly enrollments: EnrollmentsService) {}

  /** تسجيل مباشر في دورة مجانية */
  @Post()
  enroll(@CurrentUser('id') userId: string, @Body() dto: EnrollDto) {
    return this.enrollments.enroll(userId, dto.courseId);
  }

  @Get('my-courses')
  myCourses(@CurrentUser('id') userId: string) {
    return this.enrollments.listMine(userId);
  }

  @Get(':courseId/progress')
  progress(
    @CurrentUser('id') userId: string,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return this.enrollments.getProgress(userId, courseId);
  }

  @Post('progress')
  updateProgress(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateProgressDto,
  ) {
    return this.enrollments.updateLessonProgress(userId, dto);
  }
}
