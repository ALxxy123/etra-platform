import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { MentorMessageContentDto } from './dto/mentor-message.dto';
import { MentorMessagesService } from './mentor-messages.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** مراسلة المرشد لمشتركي معسكره بالبريد — للمرشد وحده. */
@ApiTags('mentor-messages')
@ApiBearerAuth()
@Roles(ROLES.MENTOR)
@Controller('mentor/messages')
export class MentorMessagesController {
  constructor(private readonly messages: MentorMessagesService) {}

  @Get('bootcamps')
  bootcamps(@CurrentUser('id') mentorId: string) {
    return this.messages.bootcamps(mentorId);
  }

  @Get('bootcamps/:courseId/audience')
  audience(
    @CurrentUser('id') mentorId: string,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return this.messages.audience(mentorId, courseId);
  }

  @Get()
  history(
    @CurrentUser('id') mentorId: string,
    @Query('courseId') courseId?: string,
  ) {
    return this.messages.history(
      mentorId,
      courseId && UUID.test(courseId) ? courseId : undefined,
    );
  }

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('bootcamps/:courseId/test')
  test(
    @CurrentUser('id') mentorId: string,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: MentorMessageContentDto,
  ) {
    return this.messages.sendTest(mentorId, courseId, dto);
  }

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('bootcamps/:courseId')
  send(
    @CurrentUser('id') mentorId: string,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: MentorMessageContentDto,
  ) {
    return this.messages.send(mentorId, courseId, dto);
  }
}
