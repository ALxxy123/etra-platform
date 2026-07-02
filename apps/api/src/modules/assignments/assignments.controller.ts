import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AssignmentsService } from './assignments.service';
import {
  CreateAssignmentDto,
  ReviewSubmissionDto,
  SubmitAssignmentDto,
  UpdateAssignmentDto,
} from './dto/assignment.dto';

@ApiTags('assignments')
@ApiBearerAuth()
@Controller('assignments')
export class AssignmentsController {
  constructor(private readonly assignments: AssignmentsService) {}

  @Get()
  listForCourse(@Query('courseId', ParseUUIDPipe) courseId: string) {
    return this.assignments.listForCourse(courseId);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post()
  create(@Body() dto: CreateAssignmentDto) {
    return this.assignments.create(dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAssignmentDto,
  ) {
    return this.assignments.update(id, dto);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Delete(':id')
  delete(@Param('id', ParseUUIDPipe) id: string) {
    return this.assignments.delete(id);
  }

  @Roles(ROLES.STUDENT)
  @Get('mine')
  mine(@CurrentUser('id') userId: string) {
    return this.assignments.listMySubmissions(userId);
  }

  @Roles(ROLES.STUDENT)
  @Post(':id/submit')
  submit(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitAssignmentDto,
  ) {
    return this.assignments.submit(userId, id, dto);
  }

  @Roles(ROLES.MENTOR, ROLES.ADMIN)
  @Get('submissions/pending')
  pending(@CurrentUser('id') mentorId: string) {
    return this.assignments.listPendingForMentor(mentorId);
  }

  @Roles(ROLES.MENTOR, ROLES.ADMIN)
  @Patch('submissions/:id/review')
  review(
    @CurrentUser('id') reviewerId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewSubmissionDto,
  ) {
    return this.assignments.review(reviewerId, id, dto);
  }
}
