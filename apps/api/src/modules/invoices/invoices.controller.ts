import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, type Permission } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { InvoicesService } from './invoices.service';

@ApiTags('invoices')
@ApiBearerAuth()
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get('mine')
  listMine(@CurrentUser('id') userId: string) {
    return this.invoices.listMine(userId);
  }

  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin')
  listForAdmin() {
    return this.invoices.listForAdmin();
  }

  /**
   * قراءة فاتورة بعينها. الوسيط الثالث «هل يرى فواتير غيره؟» يُشتق من
   * **الصلاحية** لا من الدور: ربطُه بـ`ADMIN` كان سيعني أن المالية تقرأ قائمة
   * الفواتير ولا تفتح واحدةً منها.
   */
  @Get(':id')
  getOne(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('permissions') permissions: Permission[] | undefined,
  ) {
    return this.invoices.getForUser(
      id,
      userId,
      (permissions ?? []).includes(PERMISSIONS.FINANCE_READ),
    );
  }
}
