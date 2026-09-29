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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from 'nestjs-zod';
import {
  GUIDANCE_QUESTION_KINDS,
  guidanceQuestionSchema,
  type GuidanceQuestionInput,
  type GuidanceQuestionKind,
} from '@etra/validators';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceReasonDto } from '../catalog/dto/catalog.dto';
import { GuidanceAssessmentService } from './assessment.service';

/**
 * السؤال اتحاد مميَّز بالنوع — لا يصلح صنفاً (DTO)، فيُتحقَّق منه بمخططه صراحةً
 * بالأنبوب نفسه الذي يستعمله التحقق العام، فشكل الخطأ واحد.
 */
const QuestionBody = () => new ZodValidationPipe(guidanceQuestionSchema);

/** بنك أسئلة التقييم — للأدمن بصلاحية `guidance:manage`. */
@GuidanceFeature()
@ApiTags('guidance-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller('guidance/admin/questions')
export class GuidanceQuestionsAdminController {
  constructor(private readonly assessment: GuidanceAssessmentService) {}

  @Get()
  list(
    @Query('skillId') skillId?: string,
    @Query('kind') kind?: string,
    @Query('includeArchived') includeArchived?: string,
  ) {
    return this.assessment.listQuestions({
      skillId: skillId && /^[0-9a-f-]{36}$/i.test(skillId) ? skillId : undefined,
      kind: (GUIDANCE_QUESTION_KINDS as readonly string[]).includes(kind ?? '')
        ? (kind as GuidanceQuestionKind)
        : undefined,
      includeArchived: includeArchived === 'true',
    });
  }

  @Post()
  create(@Body(QuestionBody()) dto: GuidanceQuestionInput, @CurrentUser('id') actorId: string) {
    return this.assessment.createQuestion(dto, actorId);
  }

  @Put(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(QuestionBody()) dto: GuidanceQuestionInput,
    @CurrentUser('id') actorId: string,
  ) {
    return this.assessment.updateQuestion(id, dto, actorId);
  }

  @Post(':id/archive')
  @HttpCode(HttpStatus.NO_CONTENT)
  archive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GuidanceReasonDto,
    @CurrentUser('id') actorId: string,
  ) {
    return this.assessment.archiveQuestion(id, dto.reason, actorId);
  }
}
