import { Controller, Delete, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { SubscriptionsService } from './subscriptions.service';

@ApiTags('subscriptions')
@ApiBearerAuth()
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @Get('mine')
  mine(@CurrentUser('id') userId: string) {
    return this.subscriptions.getMine(userId);
  }

  @Get('active')
  active(@CurrentUser('id') userId: string) {
    return this.subscriptions.getActive(userId);
  }

  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin/summary')
  adminSummary() {
    return this.subscriptions.adminSummary();
  }

  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin')
  adminList() {
    return this.subscriptions.listAllForAdmin();
  }

  @Delete(':id')
  cancel(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.subscriptions.cancel(userId, id);
  }

  /**
   * يبقى على الدور لا الصلاحية المالية: إلغاء اشتراك **إجراء** يغيّر حالة
   * العميل، لا قراءةٌ مالية. المالية ترى الاشتراكات ولا تُلغيها.
   */
  @Roles(ROLES.ADMIN)
  @Delete('admin/:id')
  adminCancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.subscriptions.cancelByAdmin(id);
  }
}
