import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@etra/types';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { AskGuidanceInquiryDto, GuidanceInquiryMessageDto } from './dto/inquiries.dto';
import { GuidanceInquiriesService } from './inquiries.service';

/** الطالب: أسئلته لمرشده في اشتراكه وحده. */
@GuidanceFeature()
@ApiTags('guidance')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance')
export class GuidanceStudentInquiriesController {
  constructor(private readonly inquiries: GuidanceInquiriesService) {}

  @Get('enrollments/:id/inquiries')
  overview(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.inquiries.studentOverview(userId, id);
  }

  @Post('enrollments/:id/inquiries')
  ask(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AskGuidanceInquiryDto) {
    return this.inquiries.ask(userId, id, dto);
  }

  @Get('inquiries/:id')
  thread(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.inquiries.studentThread(userId, id);
  }

  @Post('inquiries/:id/messages')
  message(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GuidanceInquiryMessageDto) {
    return this.inquiries.studentMessage(userId, id, dto.body);
  }

  @Post('inquiries/:id/close')
  @HttpCode(HttpStatus.OK)
  close(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.inquiries.close(userId, id);
  }
}

/** المرشد المعيَّن: يجيب أو يطلب معلومة لازمة (فيتوقف العدّاد). الأدمن يقرأ السؤال. */
@GuidanceFeature()
@ApiTags('guidance-mentor')
@ApiBearerAuth()
@Roles(ROLES.MENTOR, ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller('guidance/mentor')
export class GuidanceMentorInquiriesController {
  constructor(private readonly inquiries: GuidanceInquiriesService) {}

  @Roles(ROLES.MENTOR)
  @Get('inquiries')
  list(@CurrentUser('id') userId: string) {
    return this.inquiries.mentorList(userId);
  }

  @Get('inquiries/:id')
  thread(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.inquiries.staffThread(user, id);
  }

  @Roles(ROLES.MENTOR)
  @Post('inquiries/:id/reply')
  reply(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GuidanceInquiryMessageDto) {
    return this.inquiries.mentorMessage(userId, id, 'REPLY', dto.body);
  }

  @Roles(ROLES.MENTOR)
  @Post('inquiries/:id/request-info')
  requestInfo(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GuidanceInquiryMessageDto) {
    return this.inquiries.mentorMessage(userId, id, 'INFO_REQUEST', dto.body);
  }
}

/** الأدمن (المشرف): كل الأسئلة بحال مهلتها — ليتدخّل قبل تجاوزها. */
@GuidanceFeature()
@ApiTags('guidance-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller('guidance/admin/inquiries')
export class GuidanceAdminInquiriesController {
  constructor(private readonly inquiries: GuidanceInquiriesService) {}

  @Get()
  list() {
    return this.inquiries.adminList();
  }
}
