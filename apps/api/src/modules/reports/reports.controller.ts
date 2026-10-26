import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { LearningReportsService } from './learning-reports.service';
import { ReportsService } from './reports.service';
import {
  LearningReportQueryDto,
  MentorEarningsQueryDto,
  MentorPayoutsQueryDto,
  MentorSalesQueryDto,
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

  /** مستحقات المرشدين لشهر واحد (بتوقيت الرياض) مع إجمالي كل مرشد منذ البداية. */
  @Get('mentors/payouts')
  mentorPayouts(@Query() query: MentorPayoutsQueryDto) {
    return this.reports.mentorPayouts(query);
  }

  /** سجلّ مستحقات مرشد واحد شهراً بشهر منذ أول بيعة. */
  @Get('mentors/:mentorId/monthly')
  mentorMonthly(@Param('mentorId', ParseUUIDPipe) mentorId: string) {
    return this.reports.mentorMonthlyHistory(mentorId);
  }

  /** مبيعات مرشد واحد سطراً سطراً: من اشترى، ومتى، وأي معسكر، والحصة. */
  @Get('mentors/:mentorId/sales')
  mentorSales(
    @Param('mentorId', ParseUUIDPipe) mentorId: string,
    @Query() query: MentorSalesQueryDto,
  ) {
    return this.reports.mentorSales(mentorId, query);
  }
}

/**
 * تقارير التعلّم إدارية لا مالية، فحارسها الدور لا `FINANCE_READ`: المحاسب لا
 * شأن له بنسب الإكمال والحضور، ومنحه إياها توسيعٌ صامت لما يراه. والمرشد يرى
 * دفعته من `bootcamps/:id/admin/overview` لا من لوحة المنصّة كلها.
 */
@ApiTags('reports')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Controller('reports/admin')
export class LearningReportsController {
  constructor(private readonly learning: LearningReportsService) {}

  @Get('learning')
  learningReport(@Query() query: LearningReportQueryDto) {
    return this.learning.learning(query);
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
