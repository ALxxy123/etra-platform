import { Controller, Delete, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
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

  @Roles(ROLES.ADMIN)
  @Get('admin/summary')
  adminSummary() {
    return this.subscriptions.adminSummary();
  }

  @Roles(ROLES.ADMIN)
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

  @Roles(ROLES.ADMIN)
  @Delete('admin/:id')
  adminCancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.subscriptions.cancelByAdmin(id);
  }
}
