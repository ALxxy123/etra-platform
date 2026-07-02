import { Injectable, ServiceUnavailableException } from '@nestjs/common';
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

  async getUploadUrl(_key: string, _contentType: string): Promise<string> {
    throw new ServiceUnavailableException(
      'رفع الملفات غير مفعّل حتى يتم توفير روابط موقعة آمنة',
    );
  }

  getPublicUrl(key: string): string {
    const bucket = this.config.get<string>('R2_BUCKET') ?? 'etra-files';
    return `https://files.etra.sa/${bucket}/${key}`;
  }
}
