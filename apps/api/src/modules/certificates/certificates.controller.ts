import {
  BadRequestException,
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
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import { ROLES, BRAND } from '@etra/constants';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_CERTIFICATE_PDF_BYTES } from './certificate-attachment';
import {
  BOOTCAMP_REVIEW_STATUSES,
  bootcampFeedbackSchema,
  bootcampReviewDecisionSchema,
  bootcampReviewSchema,
  certificateClaimSchema,
  issueCertificateSchema,
} from '@etra/validators';
import { upsertCertificateTemplateSchema } from '@etra/validators';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { resolveCspHosts } from '../../config/security-headers';
import { certificateDocumentCsp } from './certificate-document';
import { CertificatesService } from './certificates.service';
import { CertificateReadinessService } from './certificate-readiness.service';

class ClaimCertificateDto extends createZodDto(certificateClaimSchema) {}
class BootcampFeedbackDto extends createZodDto(bootcampFeedbackSchema) {}
class BootcampReviewDto extends createZodDto(bootcampReviewSchema) {}
class BootcampReviewDecisionDto extends createZodDto(
  bootcampReviewDecisionSchema,
) {}
class IssueCertificateDto extends createZodDto(issueCertificateSchema) {}
class CertificateTemplateDto extends createZodDto(
  upsertCertificateTemplateSchema,
) {}

@ApiTags('certificates')
@Controller('certificates')
export class CertificatesController {
  constructor(
    private readonly certificates: CertificatesService,
    private readonly readiness: CertificateReadinessService,
  ) {}

  /** جاهزية شهادة كل مسجّلي معسكر — سطرٌ لكل طالب في جدول المسجّلين. */
  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/bootcamps/:courseId/readiness')
  courseReadiness(@Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.readiness.forCourse(courseId);
  }

  /** كل ما يخصّ طالباً واحداً في معسكره: ما سلّم، وما ينقصه، وعلى من الخطوة. */
  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/enrollments/:enrollmentId/readiness')
  enrollmentReadiness(
    @Param('enrollmentId', ParseUUIDPipe) enrollmentId: string,
  ) {
    return this.readiness.forEnrollment(enrollmentId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.STUDENT)
  @Get('mine')
  mine(@CurrentUser('id') userId: string) {
    return this.certificates.listMine(userId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.STUDENT)
  @Get('eligibility')
  eligibility(@CurrentUser('id') userId: string) {
    return this.certificates.eligibility(userId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.STUDENT)
  @Post('claim')
  claim(@CurrentUser('id') userId: string, @Body() dto: ClaimCertificateDto) {
    return this.certificates.claim(userId, dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.STUDENT)
  @Post('feedback')
  feedback(@CurrentUser('id') userId: string, @Body() dto: BootcampFeedbackDto) {
    return this.certificates.submitFeedback(userId, dto);
  }

  /** آراء الطالب المعدّة للنشر — صفّ لكل معسكر أجاب عن استبيانه. */
  @ApiBearerAuth()
  @Roles(ROLES.STUDENT)
  @Get('reviews/mine')
  myReviews(@CurrentUser('id') userId: string) {
    return this.certificates.listMyReviews(userId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.STUDENT)
  @Put('reviews/:enrollmentId')
  saveReview(
    @CurrentUser('id') userId: string,
    @Param('enrollmentId', ParseUUIDPipe) enrollmentId: string,
    @Body() dto: BootcampReviewDto,
  ) {
    return this.certificates.saveMyReview(userId, enrollmentId, dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.STUDENT)
  @Delete('reviews/:enrollmentId')
  withdrawReview(
    @CurrentUser('id') userId: string,
    @Param('enrollmentId', ParseUUIDPipe) enrollmentId: string,
  ) {
    return this.certificates.withdrawMyReview(userId, enrollmentId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/feedback')
  adminFeedback(
    @Query('courseId', new ParseUUIDPipe({ optional: true })) courseId?: string,
    @Query('review') review?: string,
  ) {
    const status = BOOTCAMP_REVIEW_STATUSES.find((value) => value === review);
    if (review && !status)
      throw new BadRequestException('حالة رأي النشر غير معروفة');
    return this.certificates.listFeedbackForAdmin(courseId, status);
  }

  /** اعتماد رأي للنشر في صفحة المعسكر أو رفضه. */
  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Patch('admin/feedback/:id/review')
  decideReview(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BootcampReviewDecisionDto,
    @CurrentUser('id') adminId: string,
  ) {
    return this.certificates.decideReview(id, dto, adminId);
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
  saveTemplate(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: CertificateTemplateDto,
    @CurrentUser('id') adminId: string,
  ) {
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
  async previewTemplate(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: CertificateTemplateDto,
    @Res() res: Response,
  ) {
    const file = await this.certificates.previewTemplate(courseId, dto);
    res.type('application/pdf').send(Buffer.from(file));
  }

  /**
   * قرار إتمام يدوي، مع شروط الدفع والتسجيل والمهام المطلوبة نفسها.
   */
  @ApiBearerAuth()
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post('admin/issue')
  issue(@Body() dto: IssueCertificateDto, @CurrentUser() user: AuthUser) {
    return this.certificates.issueForEnrollment(dto.enrollmentId, user);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post('admin/attach')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_CERTIFICATE_PDF_BYTES, files: 1, fields: 1 },
    }),
  )
  attach(
    @Body() dto: IssueCertificateDto,
    @UploadedFile() file: { buffer: Buffer; mimetype: string } | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.certificates.attachForEnrollment(dto.enrollmentId, file, user);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post('admin/templates/:courseId/default-preview')
  async defaultPreview(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Res() res: Response,
  ) {
    const file = await this.certificates.previewDefaultTemplate(courseId);
    res.setHeader('Cache-Control', 'no-store');
    res.type('application/pdf').send(Buffer.from(file));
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
  async document(
    @Param('code') code: string,
    @Query('embed') embed: string | undefined,
    @Res() res: Response,
  ) {
    const html = await this.certificates.renderDocument(code, embed === '1');
    res.setHeader(
      'Content-Security-Policy',
      certificateDocumentCsp(html, resolveCspHosts(process.env).img, [
        process.env.WEB_ORIGIN ?? BRAND.origin,
      ]),
    );
    res.removeHeader('X-Frame-Options');
    res.setHeader('Cache-Control', 'no-store');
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
      certificateDocumentCsp('', [], [process.env.WEB_ORIGIN ?? BRAND.origin]),
    );
    res.removeHeader('X-Frame-Options');
    res.setHeader('Cache-Control', 'no-store');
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
  verify(
    @Param('code') code: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return this.certificates.verify(code);
  }
}
