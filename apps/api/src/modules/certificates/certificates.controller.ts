import { Controller, Get, Param, ParseUUIDPipe, Patch, Res } from '@nestjs/common';
import type { Response } from 'express';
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

  /** مستند الشهادة للطباعة أو الحفظ كـPDF (عام برمز التحقق) */
  @Public()
  @Get('document/:code')
  async document(@Param('code') code: string, @Res() res: Response) {
    res.type('html').send(await this.certificates.renderDocument(code));
  }

  /** الشهادة ملفَّ PDF (عام برمز التحقق) — للإرفاق والمشاركة */
  @Public()
  @Get('document/:code/pdf')
  async pdf(@Param('code') code: string, @Res() res: Response) {
    const file = await this.certificates.renderPdf(code);
    res
      .type('application/pdf')
      // inline: يفتح في المتصفح، والمستخدم يحفظه إن أراد — أفضل من تنزيل
      // إجباري لملف لم يره بعد.
      .set('Content-Disposition', `inline; filename="etra-${code}.pdf"`)
      .send(Buffer.from(file));
  }

  /** تحقق عام من صحة الشهادة برمز التحقق */
  @Public()
  @Get('verify/:code')
  verify(@Param('code') code: string) {
    return this.certificates.verify(code);
  }
}
