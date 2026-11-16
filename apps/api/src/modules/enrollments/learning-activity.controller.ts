import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { LearningActivityService } from './learning-activity.service';

class LeaderboardDto extends createZodDto(z.strictObject({ optedIn: z.boolean() })) {}

@ApiTags('learning-activity')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Controller('learning-activity')
export class LearningActivityController {
  constructor(private readonly activity: LearningActivityService) {}

  @Get()
  summary(@CurrentUser('id') studentId: string) {
    return this.activity.summary(studentId);
  }

  @Put('leaderboard')
  setOptIn(@CurrentUser('id') studentId: string, @Body() body: LeaderboardDto) {
    return this.activity.setOptIn(studentId, body.optedIn);
  }
}
