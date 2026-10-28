import { Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { AuthUser } from '@etra/types';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { GUIDANCE_EVIDENCE_FILE_MAX_BYTES } from '@etra/validators';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { contentDisposition } from './evidence-file-rules';
import { GuidanceEvidenceFilesService, type EvidenceUpload } from './evidence-files.service';

/**
 * الملف يُسلَّم تنزيلاً لا عرضاً: بنوعه المستنتج من محتواه، ومع منع الاستنتاج وصندوق رمل —
 * فلا يُنفَّذ شيء منه في متصفح المراجع، ولا يُخزَّن في وسيط.
 */
function send(res: Response, file: { fileName: string; contentType: string; data: Uint8Array }) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  res.setHeader('Content-Disposition', contentDisposition(file.fileName));
  res.type(file.contentType).send(Buffer.from(file.data));
}

/** الطالب: يرفع ملف دليله في اشتراكه، وينزّله، ويزيل ما لم يسلّمه. */
@GuidanceFeature()
@ApiTags('guidance')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance')
export class GuidanceStudentEvidenceFilesController {
  constructor(private readonly files: GuidanceEvidenceFilesService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('enrollments/:id/evidence-files')
  @UseInterceptors(
    // السقف هنا ضعف الحدّ: ما بين الحدّين يُرفض برسالة عربية من الخدمة، وما فوقه يقطعه multer.
    FileInterceptor('file', { limits: { fileSize: GUIDANCE_EVIDENCE_FILE_MAX_BYTES * 2, files: 1, fields: 0 } }),
  )
  upload(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: EvidenceUpload) {
    return this.files.upload(userId, id, file);
  }

  @Get('evidence-files/:id')
  async download(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    send(res, await this.files.download(user, id));
  }

  @Delete('evidence-files/:id')
  @HttpCode(HttpStatus.OK)
  remove(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.files.removeDraft(userId, id);
  }
}

/** المرشد المعيَّن والأدمن: ملف دخل تسليماً — لا مسودة لم تُسلَّم. */
@GuidanceFeature()
@ApiTags('guidance-mentor')
@ApiBearerAuth()
@Roles(ROLES.MENTOR, ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller('guidance/mentor/evidence-files')
export class GuidanceStaffEvidenceFilesController {
  constructor(private readonly files: GuidanceEvidenceFilesService) {}

  @Get(':id')
  async download(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    send(res, await this.files.download(user, id));
  }
}
