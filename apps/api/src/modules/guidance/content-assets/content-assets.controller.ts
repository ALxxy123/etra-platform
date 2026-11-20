import { Controller, Get, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors, Body } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { AuthUser } from '@etra/types';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { contentDisposition } from '../evidence/evidence-file-rules';
import { CONTENT_ASSET_MAX_BYTES } from './content-asset-rules';
import { GuidanceContentAssetsService } from './content-assets.service';

@GuidanceFeature()
@ApiTags('guidance-content-assets')
@ApiBearerAuth()
@Controller('guidance')
export class GuidanceContentAssetsController {
  constructor(private readonly assets: GuidanceContentAssetsService) {}

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get('content-versions/:versionId/assets')
  list(@CurrentUser() actor: AuthUser, @Param('versionId', ParseUUIDPipe) versionId: string) { return this.assets.staffList(actor, versionId); }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('content-versions/:versionId/assets')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: CONTENT_ASSET_MAX_BYTES, files: 1, fields: 2, fieldSize: 100 } }))
  upload(@CurrentUser() actor: AuthUser, @Param('versionId', ParseUUIDPipe) versionId: string, @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined, @Body('visibility') visibility?: string, @Body('milestoneKey') milestoneKey?: string) { return this.assets.upload(actor, versionId, file, visibility, milestoneKey || undefined); }

  @Roles(ROLES.STUDENT)
  @Get('enrollments/:enrollmentId/content-assets')
  studentList(@CurrentUser() actor: AuthUser, @Param('enrollmentId', ParseUUIDPipe) enrollmentId: string) { return this.assets.studentList(actor, enrollmentId); }

  @Roles(ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT)
  @Get('content-assets/:id')
  async download(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('enrollmentId', new ParseUUIDPipe({ optional: true })) enrollmentId: string | undefined, @Res() res: Response) {
    const asset = await this.assets.download(actor, id, enrollmentId);
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('Content-Disposition', contentDisposition(asset.fileName));
    res.setHeader('Content-Length', asset.sizeBytes);
    const downloadType = asset.contentType === 'text/html' ? 'application/octet-stream' : asset.contentType;
    res.type(downloadType).send(Buffer.from(asset.data));
  }
}
