import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import { ROLES } from '@etra/constants';
import { issueCertificateSchema } from '@etra/validators';
import { upsertCertificateTemplateSchema } from '@etra/validators';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { resolveCspHosts } from '../../config/security-headers';
import { certificateDocumentCsp } from './certificate-document';
import { CertificatesService } from './certificates.service';

class IssueCertificateDto extends createZodDto(issueCertificateSchema) {}
class CertificateTemplateDto extends createZodDto(upsertCertificateTemplateSchema) {}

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
  @Get('admin/templates/:courseId')
  template(@Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.certificates.getTemplate(courseId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Put('admin/templates/:courseId')
  saveTemplate(@Param('courseId', ParseUUIDPipe) courseId: string, @Body() dto: CertificateTemplateDto, @CurrentUser('id') adminId: string) {
    return this.certificates.upsertTemplate(courseId, dto, adminId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Delete('admin/templates/:courseId')
  removeTemplate(@Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.certificates.deleteTemplate(courseId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post('admin/templates/:courseId/preview')
  async previewTemplate(@Param('courseId', ParseUUIDPipe) courseId: string, @Body() dto: CertificateTemplateDto, @Res() res: Response) {
    const file = await this.certificates.previewTemplate(courseId, dto);
    res.type('application/pdf').send(Buffer.from(file));
  }

  /**
   * إصدار شهادة يدوياً لتسجيل بعينه — لمعسكر البثّ المباشر خصوصاً، إذ لا دروس
   * له فلا يبلغ تقدّمه 100% ولا تصدر شهادته تلقائياً مهما حضر صاحبه.
   * الأدمن يقرأ `GET /courses/bootcamps/:id/participants` (وفيه نسبة الحضور)
   * ثم يُصدر.
   */
  @ApiBearerAuth()
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post('admin/issue')
  issue(@Body() dto: IssueCertificateDto, @CurrentUser() user: AuthUser) {
    return this.certificates.issueForEnrollment(dto.enrollmentId, user);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post('admin/:id/resend')
  resend(@Param('id', ParseUUIDPipe) id: string) {
    return this.certificates.resendEmail(id);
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
    const html = await this.certificates.renderDocument(code);
    res.setHeader(
      'Content-Security-Policy',
      certificateDocumentCsp(html, resolveCspHosts(process.env).img),
    );
    res.type('html').send(html);
  }

  /** الشهادة ملفَّ PDF (عام برمز التحقق) — للإرفاق والمشاركة */
  @Public()
  @Get('document/:code/pdf')
  async pdf(@Param('code') code: string, @Res() res: Response) {
    const file = await this.certificates.renderPdf(code);
    // صفحة الشهادة (`document/:code`) تضمّن هذا الملف في إطار من الأصل نفسه؛
    // سياسة الـAPI العامة (`frame-ancestors 'none'`) كانت تحجبه.
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'self'",
    );
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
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
