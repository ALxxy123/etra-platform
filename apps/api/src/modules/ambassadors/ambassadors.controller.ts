import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AmbassadorsService } from './ambassadors.service';
import { CreatePayoutDto } from './dto/ambassador.dto';

@ApiTags('ambassadors')
@ApiBearerAuth()
@Roles(ROLES.AMBASSADOR)
@Controller('ambassadors')
export class AmbassadorsController {
  constructor(private readonly ambassadors: AmbassadorsService) {}

  @Get('dashboard')
  dashboard(@CurrentUser('id') userId: string) {
    return this.ambassadors.getDashboard(userId);
  }

  @Get('referrals')
  referrals(@CurrentUser('id') userId: string) {
    return this.ambassadors.listReferrals(userId);
  }

  @Get('earnings')
  earnings(@CurrentUser('id') userId: string) {
    return this.ambassadors.listPayouts(userId);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin')
  adminList() {
    return this.ambassadors.listProfilesForAdmin();
  }

  /**
   * إحالات كل السفراء للأدمن.
   *
   * بلا هذه النقطة كان `approve`/`cancel` أدناه **غير قابلين للوصول**: لا
   * شاشة تعرض معرّف إحالة، و`listReferrals` تطلب معرّف السفير نفسه. فوُجد
   * إجراءان لا سبيل لاستدعائهما.
   */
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
  markPayoutPaid(@Param('id', ParseUUIDPipe) id: string) {
    return this.ambassadors.updatePayoutStatus(id, 'PAID');
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/payouts/:id/reject')
  rejectPayout(@Param('id', ParseUUIDPipe) id: string) {
    return this.ambassadors.updatePayoutStatus(id, 'FAILED');
  }
}
