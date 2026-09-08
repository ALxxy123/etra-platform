import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ReportsService } from './reports.service';
import {
  MentorEarningsQueryDto,
  ReportRangeDto,
  TopCoursesQueryDto,
} from './dto/report.dto';

@ApiTags('reports')
@ApiBearerAuth()
@Permissions(PERMISSIONS.FINANCE_READ)
@Controller('reports/admin')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('overview')
  overview(@Query() query: ReportRangeDto) {
    return this.reports.overview(query);
  }

  @Get('revenue')
  revenue(@Query() query: ReportRangeDto) {
    return this.reports.revenueSeries(query);
  }

  @Get('top-courses')
  topCourses(@Query() query: TopCoursesQueryDto) {
    return this.reports.topCourses(query);
  }

  @Get('subscriptions')
  subscriptions(@Query() query: ReportRangeDto) {
    return this.reports.subscriptions(query);
  }

  @Get('coupons')
  coupons(@Query() query: ReportRangeDto) {
    return this.reports.coupons(query);
  }

  @Get('mentors')
  mentors(@Query() query: ReportRangeDto) {
    return this.reports.mentorRevenue(query);
  }
}

@ApiTags('reports')
@ApiBearerAuth()
@Roles(ROLES.MENTOR)
@Controller('reports/mentor')
export class MentorReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** الأرقام العلوية بنطاقها الثابت، و`rows` وحدها مُرقَّمة. */
  @Get('earnings')
  earnings(
    @CurrentUser('id') mentorId: string,
    @Query() query: MentorEarningsQueryDto,
  ) {
    return this.reports.mentorEarnings(mentorId, query);
  }
}
