import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from 'nestjs-zod';
import type { AuthUser } from '@etra/types';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { guidanceScopedQuestionSchema, type GuidanceScopedQuestionInput } from '@etra/validators';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceReasonDto } from '../catalog/dto/catalog.dto';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceQuestionsAuthoringService } from './questions-authoring.service';

@GuidanceFeature()
@ApiTags('guidance-authoring')
@ApiBearerAuth()
@Roles(ROLES.ADMIN, ROLES.MENTOR)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller('guidance/content-versions/:versionId/questions')
export class GuidanceQuestionsAuthoringController {
  constructor(private readonly questions: GuidanceQuestionsAuthoringService) {}

  @Get()
  list(@CurrentUser() actor: AuthUser, @Param('versionId', ParseUUIDPipe) versionId: string) { return this.questions.list(actor, versionId); }

  @Post()
  create(@CurrentUser() actor: AuthUser, @Param('versionId', ParseUUIDPipe) versionId: string, @Body(new ZodValidationPipe(guidanceScopedQuestionSchema)) body: GuidanceScopedQuestionInput) { return this.questions.save(actor, versionId, body); }

  @Put(':id')
  update(@CurrentUser() actor: AuthUser, @Param('versionId', ParseUUIDPipe) versionId: string, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(guidanceScopedQuestionSchema)) body: GuidanceScopedQuestionInput) { return this.questions.save(actor, versionId, body, id); }

  @Post(':id/archive')
  archive(@CurrentUser() actor: AuthUser, @Param('versionId', ParseUUIDPipe) versionId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: GuidanceReasonDto) { return this.questions.archive(actor, versionId, id, body.reason); }
}
