import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AmbassadorPerformanceService } from './ambassador-performance.service';
import { AmbassadorsService } from './ambassadors.service';
import {
  ApplyAmbassadorDto,
  AmbassadorPerformanceQueryDto,
  BankDetailsDto,
  CreatePayoutDto,
  PayoutActionDto,
  ProfileActiveDto,
  PublicApplyAmbassadorDto,
  ReviewApplicationDto,
  TriageApplicationDto,
} from './dto/ambassador.dto';

/**
 * برنامج السفراء.
 *
 * السفير **ملف** لا دور فقط: الطالب أو المرشد المقبول يبقى بدوره ويملك ملف
 * سفير. فمسارات السفير مفتوحة لهذه الأدوار، والخدمة ترفض من لا ملف له.
 */
/**
 * شروط البرنامج والشرائح للزائر. متحكّم مستقل بلا `@Roles`: حارس الأدوار
 * يرفض طلباً بلا مستخدم، فلا يصلح مساراً عاماً داخل متحكّم مقيّد بالأدوار.
 */
@ApiTags('ambassadors')
@Controller('ambassador-program')
export class AmbassadorProgramController {
  constructor(private readonly ambassadors: AmbassadorsService) {}

  @Public()
  @Get()
  program() {
    return this.ambassadors.programConfig();
  }

  /**
   * النموذج العام: زائر بلا حساب يقدّم ببريده، كطلبات المرشدين. ومقيّد بشدّة:
   * مسار كتابة عام بلا مصادقة، فبلا حدّ يُغرق الجدول والأدمن بالإشعارات.
   */
  @Public()
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  @Post('applications')
  applyPublic(@Body() dto: PublicApplyAmbassadorDto) {
    return this.ambassadors.apply(dto);
  }
}

const MEMBER_ROLES = [ROLES.AMBASSADOR, ROLES.STUDENT, ROLES.MENTOR] as const;

@ApiTags('ambassadors')
@ApiBearerAuth()
@Roles(...MEMBER_ROLES)
@Controller('ambassadors')
export class AmbassadorsController {
  constructor(
    private readonly ambassadors: AmbassadorsService,
    private readonly performance: AmbassadorPerformanceService,
  ) {}

  @Get('me')
  me(@CurrentUser('id') userId: string) {
    return this.ambassadors.myStatus(userId);
  }

  /** طلب الانضمام — لحساب مسجّل، ومقيّد كي لا يُغرق الأدمن بالإشعارات. */
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  @Post('applications')
  apply(@CurrentUser('id') userId: string, @Body() dto: ApplyAmbassadorDto) {
    return this.ambassadors.apply(dto, userId);
  }

  @Get('dashboard')
  dashboard(@CurrentUser('id') userId: string) {
    return this.ambassadors.getDashboard(userId);
  }

  @Get('sales')
  sales(@CurrentUser('id') userId: string) {
    return this.ambassadors.listSales(userId);
  }

  @Get('monthly-earnings')
  monthlyEarnings(@CurrentUser('id') userId: string) {
    return this.ambassadors.listEarnings(userId);
  }

  @Get('referrals')
  referrals(@CurrentUser('id') userId: string) {
    return this.ambassadors.listReferrals(userId);
  }

  @Get('earnings')
  earnings(@CurrentUser('id') userId: string) {
    return this.ambassadors.listPayouts(userId);
  }

  @Put('bank-details')
  bankDetails(@CurrentUser('id') userId: string, @Body() dto: BankDetailsDto) {
    return this.ambassadors.updateBankDetails(userId, dto);
  }

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('payouts')
  requestPayout(@CurrentUser('id') userId: string) {
    return this.ambassadors.requestPayout(userId);
  }

  // ───────────────────────────── الأدمن ─────────────────────────────

  @Roles(ROLES.ADMIN)
  @Get('admin')
  adminList() {
    return this.ambassadors.listProfilesForAdmin();
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/overview')
  adminOverview() {
    return this.ambassadors.adminOverview();
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/performance')
  adminPerformance(@Query() query: AmbassadorPerformanceQueryDto) {
    return this.performance.report(query);
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/profiles/:id/active')
  setActive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ProfileActiveDto,
    @CurrentUser('id') adminId: string,
  ) {
    return this.ambassadors.setProfileActive(id, dto.isActive, adminId, dto.reason);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/applications')
  applications(@Query('status') status?: string) {
    return this.ambassadors.listApplications(status);
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/applications/:id/triage')
  triage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TriageApplicationDto,
    @CurrentUser('id') adminId: string,
  ) {
    return this.ambassadors.triageApplication(id, dto, adminId);
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/applications/:id')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewApplicationDto,
    @CurrentUser('id') adminId: string,
  ) {
    return this.ambassadors.reviewApplication(id, dto.decision, dto.note, adminId);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/sales')
  adminSales() {
    return this.ambassadors.listSalesForAdmin();
  }

  /** إحالات الاشتراكات القديمة — للتاريخ. */
  @Roles(ROLES.ADMIN)
  @Get('admin/referrals')
  adminReferrals() {
    return this.ambassadors.listReferralsForAdmin();
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/referrals/:id/approve')
  approveReferral(@Param('id', ParseUUIDPipe) id: string) {
    return this.ambassadors.updateReferralStatus(id, 'APPROVED');
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/referrals/:id/cancel')
  cancelReferral(@Param('id', ParseUUIDPipe) id: string) {
    return this.ambassadors.updateReferralStatus(id, 'CANCELLED');
  }

  @Roles(ROLES.ADMIN)
  @Post('admin/payouts')
  createPayout(@Body() dto: CreatePayoutDto) {
    return this.ambassadors.createPayout(dto);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/payouts')
  listPayouts() {
    return this.ambassadors.listPayoutsForAdmin();
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/payouts/:id/approve')
  approvePayout(@Param('id', ParseUUIDPipe) id: string) {
    return this.ambassadors.updatePayoutStatus(id, 'PROCESSING');
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/payouts/:id/paid')
  markPayoutPaid(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PayoutActionDto,
  ) {
    return this.ambassadors.updatePayoutStatus(id, 'PAID', dto);
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/payouts/:id/reject')
  rejectPayout(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PayoutActionDto,
  ) {
    return this.ambassadors.updatePayoutStatus(id, 'FAILED', dto);
  }
}
