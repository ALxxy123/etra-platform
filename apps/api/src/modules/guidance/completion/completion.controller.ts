import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@etra/types';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Public } from '../../../common/decorators/public.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceCompletionService } from './completion.service';
import { RecordGuidanceFinalAssessmentDto, RevokeGuidanceCertificateDto } from './dto/completion.dto';

/** الطالب: تقريره وشهادته في اشتراكه وحده — متاحان اكتملت شروطه أم لا. */
@GuidanceFeature()
@ApiTags('guidance')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance')
export class GuidanceStudentCompletionController {
  constructor(private readonly completion: GuidanceCompletionService) {}

  @Get('enrollments/:id/report')
  report(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.completion.studentReport(userId, id);
  }
}

/** المرشد المعيَّن: التقييم الختامي الذي تصدر به الشهادة. الأدمن يقرأ التقرير. */
@GuidanceFeature()
@ApiTags('guidance-mentor')
@ApiBearerAuth()
@Roles(ROLES.MENTOR, ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller('guidance/mentor')
export class GuidanceMentorCompletionController {
  constructor(private readonly completion: GuidanceCompletionService) {}

  @Get('enrollments/:id/report')
  report(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.completion.mentorReport(user, id);
  }

  @Roles(ROLES.MENTOR)
  @Post('enrollments/:id/final-assessment')
  complete(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RecordGuidanceFinalAssessmentDto) {
    return this.completion.complete(userId, id, dto);
  }
}

/** التحقق العام من شهادة برمزها — بلا حساب، وببيانات محدودة. */
@GuidanceFeature()
@ApiTags('guidance')
@Controller('guidance/certificates')
export class GuidanceCertificateVerifyController {
  constructor(private readonly completion: GuidanceCompletionService) {}

  @Public()
  @Get('verify/:code')
  verify(@Param('code') code: string) {
    return this.completion.verify(code);
  }
}

/** الأدمن: الشهادات الصادرة وإلغاؤها بسبب — الإلغاء وسمٌ لا حذف. */
@GuidanceFeature()
@ApiTags('guidance-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller('guidance/admin/certificates')
export class GuidanceAdminCertificatesController {
  constructor(private readonly completion: GuidanceCompletionService) {}

  @Get()
  list() {
    return this.completion.adminCertificates();
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  revoke(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RevokeGuidanceCertificateDto) {
    return this.completion.revoke(userId, id, dto);
  }
}
