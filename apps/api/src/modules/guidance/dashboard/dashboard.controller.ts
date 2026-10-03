import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceDashboardService } from './dashboard.service';
import { GuidanceOverviewService } from './overview.service';

/** الطالب: إجراؤه التالي وما حوله في اشتراكه وحده. */
@GuidanceFeature()
@ApiTags('guidance')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance')
export class GuidanceStudentDashboardController {
  constructor(private readonly dashboard: GuidanceDashboardService) {}

  @Get('enrollments/:id/dashboard')
  view(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.dashboard.student(userId, id);
  }
}

/** المرشد: طابور ما ينتظره عند طلابه المعيَّنين له وحدهم. */
@GuidanceFeature()
@ApiTags('guidance-mentor')
@ApiBearerAuth()
@Roles(ROLES.MENTOR)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller('guidance/mentor')
export class GuidanceMentorDashboardController {
  constructor(private readonly dashboard: GuidanceDashboardService) {}

  @Get('dashboard')
  view(@CurrentUser('id') userId: string) {
    return this.dashboard.mentor(userId);
  }
}

/** الأدمن: السعة وما ينتظر قراراً والتعثّر ومستوى الخدمة وما قُدّم — قراءة فقط. */
@GuidanceFeature()
@ApiTags('guidance-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller('guidance/admin/overview')
export class GuidanceAdminOverviewController {
  constructor(private readonly overview: GuidanceOverviewService) {}

  @Get()
  view() {
    return this.overview.overview();
  }
}
