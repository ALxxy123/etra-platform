import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceAssessmentService } from './assessment.service';
import {
  AnswerGuidanceQuestionDto,
  ChooseGuidanceTrackDto,
  StartGuidanceAssessmentDto,
} from './dto/assessment.dto';

/**
 * التقييم الذكي للطالب — بحساب مسجَّل: حفظ التقدّم واستئنافه (AC-01) وحدّ
 * المحاولات يحتاجان هويّة. كل مسار يتحقق من ملكية المحاولة في الخدمة.
 */
@GuidanceFeature()
@ApiTags('guidance')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance/assessment-attempts')
export class GuidanceAssessmentController {
  constructor(private readonly assessment: GuidanceAssessmentService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  start(@CurrentUser('id') userId: string, @Body() dto: StartGuidanceAssessmentDto) {
    return this.assessment.start(userId, dto);
  }

  /** المحاولة الجارية للاستئناف — null إن لم توجد. */
  @Get('current')
  current(@CurrentUser('id') userId: string) {
    return this.assessment.current(userId);
  }

  @Get()
  history(@CurrentUser('id') userId: string) {
    return this.assessment.history(userId);
  }

  @Get(':id')
  get(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.assessment.get(userId, id);
  }

  @Put(':id/answers')
  answer(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AnswerGuidanceQuestionDto,
  ) {
    return this.assessment.answer(userId, id, dto);
  }

  @Post(':id/choose-track')
  @HttpCode(HttpStatus.OK)
  chooseTrack(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChooseGuidanceTrackDto,
  ) {
    return this.assessment.chooseTrack(userId, id, dto);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  complete(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.assessment.complete(userId, id);
  }

  @Post(':id/abandon')
  @HttpCode(HttpStatus.NO_CONTENT)
  abandon(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.assessment.abandon(userId, id);
  }

  /** التقرير المجاني (Guidance Brief) — لصاحبه وحده. */
  @Get(':id/result')
  result(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.assessment.result(userId, id);
  }
}
