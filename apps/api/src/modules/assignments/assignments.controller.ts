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
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AssignmentsService } from './assignments.service';
import {
  CreateAssignmentDto,
  ListPendingSubmissionsDto,
  ReviewSubmissionDto,
  SubmitAssignmentDto,
  UpdateAssignmentDto,
} from './dto/assignment.dto';

@ApiTags('assignments')
@ApiBearerAuth()
@Controller('assignments')
export class AssignmentsController {
  constructor(private readonly assignments: AssignmentsService) {}

  @Roles(ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT)
  @Get()
  listForCourse(
    @Query('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assignments.listForCourse(courseId, user);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post()
  create(@Body() dto: CreateAssignmentDto, @CurrentUser() user: AuthUser) {
    return this.assignments.create(dto, user);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAssignmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assignments.update(id, dto, user);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Delete(':id')
  delete(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.assignments.delete(id, user);
  }

  @Roles(ROLES.STUDENT)
  @Get('mine')
  mine(@CurrentUser('id') userId: string) {
    return this.assignments.listMySubmissions(userId);
  }

  /** مهام كل معسكرات الطالب بتسليماته — يشمل ما لم يبدأه بعد. */
  @Roles(ROLES.STUDENT)
  @Get('my-work')
  myWork(@CurrentUser('id') userId: string) {
    return this.assignments.listEnrolledWork(userId);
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

  /** طابور المراجعة — مُرقَّم (`{items,total,page,pageSize,totalPages}`). */
  @Roles(ROLES.MENTOR, ROLES.ADMIN)
  @Get('submissions/pending')
  pending(
    @CurrentUser('id') mentorId: string,
    @Query() query: ListPendingSubmissionsDto,
  ) {
    return this.assignments.listPendingForMentor(mentorId, query);
  }

  @Roles(ROLES.MENTOR, ROLES.ADMIN)
  @Patch('submissions/:id/review')
  review(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewSubmissionDto,
  ) {
    return this.assignments.review(user, id, dto);
  }
}
