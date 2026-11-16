import { Controller, Delete, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { BootcampWaitlistService } from './bootcamp-waitlist.service';

@ApiTags('bootcamp-waitlist')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Controller('courses/bootcamps/:courseId/waitlist')
export class BootcampWaitlistController {
  constructor(private readonly waitlist: BootcampWaitlistService) {}

  @Get()
  status(@CurrentUser('id') id: string, @Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.waitlist.status(id, courseId);
  }

  @Put()
  subscribe(@CurrentUser('id') id: string, @Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.waitlist.subscribe(id, courseId);
  }

  @Delete()
  unsubscribe(@CurrentUser('id') id: string, @Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.waitlist.unsubscribe(id, courseId);
  }
}
