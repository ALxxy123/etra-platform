import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceSubscriptionActionsService } from './subscription-actions.service';

const reason = z.string().trim().min(5).max(2000);
class RequestDto extends createZodDto(z.object({ kind: z.enum(['FREEZE', 'REFUND']), reason, requestKey: z.uuid() }).strict()) {}
class DecisionDto extends createZodDto(z.object({ decision: z.enum(['APPROVE', 'REJECT']), reason }).strict()) {}
class ResumeDto extends createZodDto(z.object({ reason }).strict()) {}

@GuidanceFeature()
@ApiTags('guidance')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance/enrollments/:id/subscription-requests')
export class GuidanceStudentSubscriptionRequestsController {
  constructor(private readonly actions: GuidanceSubscriptionActionsService) {}
  @Get()
  mine(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) { return this.actions.mine(userId, id); }
  @Post()
  request(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RequestDto) { return this.actions.request(userId, id, dto); }
}

@GuidanceFeature()
@ApiTags('guidance-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller('guidance/admin/subscription-requests')
export class GuidanceAdminSubscriptionRequestsController {
  constructor(private readonly actions: GuidanceSubscriptionActionsService) {}
  @Get()
  list() { return this.actions.listAdmin(); }
  @Post(':id/decision')
  decision(@CurrentUser('id') actorId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto) { return this.actions.decide(actorId, id, dto); }
  @Post(':id/resume')
  resume(@CurrentUser('id') actorId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ResumeDto) { return this.actions.resume(actorId, id, dto.reason); }
}
