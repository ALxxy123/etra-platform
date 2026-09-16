import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { StudentProofStatus } from '@prisma/client';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { StudentVerificationService } from './student-verification.service';
import {
  STUDENT_PROOF_MAX_BYTES,
  type StudentProofUpload,
} from './student-proof-file';
import {
  CreateUniversityDto,
  RequestStudentOtpDto,
  ReviewStudentProofDto,
  SubmitStudentProofDto,
  UpdateUniversityDto,
  VerifyStudentOtpDto,
  VerifiedStudentsQueryDto,
} from './dto/student-verification.dto';

/**
 * مسارات التوثيق الطلابي.
 *
 * ⚠️ **الخصم لا يُمنح من هنا ولا يُقرأ منه.** هذه المسارات تُثبت أن المستخدم
 * طالب فحسب؛ ومقدار الخصم وتطبيقه يجريان في `PricingService` على الخادم عند
 * كل عملية شراء. فلا يوجد نداء تستطيع الواجهة به منح نفسها خصماً.
 *
 * ### ترتيب التصريح
 *
 * `admin/*` قبل أي مسار بمعامل، وإلا ابتلعه المسار العام.
 */
@ApiTags('student-verification')
@Controller('student-verification')
export class StudentVerificationController {
  constructor(private readonly service: StudentVerificationService) {}

  // ──────────────────────────────── الإدارة ────────────────────────────────

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/verified')
  listVerified(@Query() query: VerifiedStudentsQueryDto) {
    return this.service.listVerifiedStudents(query);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/requests')
  listRequests(@Query('status') status?: StudentProofStatus) {
    return this.service.listProofRequests(status);
  }

  /**
   * وثيقة الإثبات — خاصة: لا تُخزَّن مؤقتاً، ولا تُفسَّر بغير نوعها المستنتج
   * من محتواها، وتُفتح في صندوق معزول بلا سكربت (PDF قد يحمل روابط وسكربتاً).
   */
  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/requests/:id/proof')
  async proof(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const file = await this.service.proofFile(id);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('Content-Disposition', 'inline; filename="proof"');
    res.type(file.contentType).send(file.data);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/audits')
  listAudits(@Query('userId') userId?: string) {
    return this.service.listAudits(userId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Patch('admin/requests/:id')
  review(
    @CurrentUser('id') adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewStudentProofDto,
  ) {
    return this.service.reviewProof(adminId, id, dto);
  }

  /**
   * سحب التوثيق — ويُفرّغ البريد الجامعي فيعود قابلاً للاستعمال.
   *
   * هذا مخرج الطوارئ الوحيد لمن وثّق ببريد صحيح لكنه ليس بريده: بدونه يبقى
   * العنوان محجوزاً بقيد التفرّد إلى الأبد.
   */
  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post('admin/revoke/:userId')
  @HttpCode(HttpStatus.OK)
  revoke(
    @CurrentUser('id') adminId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body('reason') reason?: string,
  ) {
    return this.service.revoke(adminId, userId, reason);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/universities')
  listUniversitiesForAdmin() {
    return this.service.listUniversitiesForAdmin();
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post('admin/universities')
  createUniversity(@Body() dto: CreateUniversityDto) {
    return this.service.createUniversity(dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Patch('admin/universities/:id')
  updateUniversity(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUniversityDto,
  ) {
    return this.service.updateUniversity(id, dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Delete('admin/universities/:id')
  removeUniversity(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.removeUniversity(id);
  }

  // ───────────────────────────── مسارات المستخدم ─────────────────────────────

  /**
   * الجامعات المدعومة — عامّة ليراها الزائر قبل التسجيل.
   * تُرجع الأسماء وحدها **بلا نطاقاتها**: تلك سطح استكشاف لا داعي لكشفه.
   */
  @Public()
  @Get('universities')
  listUniversities() {
    return this.service.listUniversities();
  }

  /**
   * تفاصيل البرنامج للعرض — عامّة ليراها الزائر قبل التسجيل، وهو مقصود:
   * الغرض أن يعرف المشتري أن له خصماً **قبل** أن يدفع، لا بعده.
   *
   * ⚠️ لا يمنح شيئاً: أرقامٌ تُعرض نصّاً، والسعر يُحسب في `PricingService`.
   */
  @Public()
  @Get('program')
  programDetails() {
    return this.service.programDetails();
  }

  @ApiBearerAuth()
  @Get('me')
  myStatus(@CurrentUser('id') userId: string) {
    return this.service.myStatus(userId);
  }

  /** كل نداء يرسل بريداً حقيقياً — الحدّ أضيق من المعتاد لهذا السبب. */
  @ApiBearerAuth()
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  @Post('request-otp')
  @HttpCode(HttpStatus.OK)
  requestOtp(
    @CurrentUser('id') userId: string,
    @Body() dto: RequestStudentOtpDto,
  ) {
    return this.service.requestOtp(userId, dto.universityEmail);
  }

  @ApiBearerAuth()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('verify-otp')
  @HttpCode(HttpStatus.OK)
  verifyOtp(
    @CurrentUser('id') userId: string,
    @Body() dto: VerifyStudentOtpDto,
  ) {
    return this.service.verifyOtp(userId, dto.code);
  }

  @ApiBearerAuth()
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  @Post('proof')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('proof', {
      limits: {
        fileSize: STUDENT_PROOF_MAX_BYTES,
        files: 1,
        fields: 4,
        fieldSize: 1000,
      },
    }),
  )
  submitProof(
    @CurrentUser('id') userId: string,
    @Body() dto: SubmitStudentProofDto,
    @UploadedFile() file?: StudentProofUpload,
  ) {
    return this.service.submitProof(userId, dto, file);
  }
}
