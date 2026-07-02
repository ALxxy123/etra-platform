import { Controller, Get, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CertificatesService } from './certificates.service';

@ApiTags('certificates')
@Controller('certificates')
export class CertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @ApiBearerAuth()
  @Roles(ROLES.STUDENT)
  @Get('mine')
  mine(@CurrentUser('id') userId: string) {
    return this.certificates.listMine(userId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin')
  adminList() {
    return this.certificates.listAllForAdmin();
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Patch('admin/:id/revoke')
  revoke(@Param('id', ParseUUIDPipe) id: string) {
    return this.certificates.revoke(id);
  }

  /** تحقق عام من صحة الشهادة برمز التحقق */
  @Public()
  @Get('verify/:code')
  verify(@Param('code') code: string) {
    return this.certificates.verify(code);
  }
}
