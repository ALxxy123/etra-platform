import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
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

  @Roles(ROLES.ADMIN)
  @Get('admin')
  listForAdmin() {
    return this.invoices.listForAdmin();
  }

  @Get(':id')
  getOne(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: string,
  ) {
    return this.invoices.getForUser(id, userId, role === ROLES.ADMIN);
  }
}
