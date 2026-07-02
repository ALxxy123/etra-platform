import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IFileStorage } from './file-storage.interface';

/**
 * تخزين Cloudflare R2 (متوافق مع S3).
 * ملاحظة: توليد presigned URL الحقيقي يتطلب @aws-sdk/client-s3؛
 * هنا نبني الرابط العام، وتُضاف توقيعات الرفع عند تركيب الـ SDK.
 */
@Injectable()
export class R2Storage implements IFileStorage {
  readonly name = 'R2';

  constructor(private readonly config: ConfigService) {}

  // eslint-disable-next-line @typescript-eslint/require-await
  async getUploadUrl(key: string, _contentType: string): Promise<string> {
    const account = this.config.get<string>('R2_ACCOUNT_ID');
    const bucket = this.config.get<string>('R2_BUCKET') ?? 'etra-files';
    // عنوان نقطة R2 S3 — يُوقّع لاحقاً عبر SDK
    return `https://${account ?? 'ACCOUNT'}.r2.cloudflarestorage.com/${bucket}/${key}`;
  }

  getPublicUrl(key: string): string {
    const bucket = this.config.get<string>('R2_BUCKET') ?? 'etra-files';
    return `https://files.etra.sa/${bucket}/${key}`;
  }
}
