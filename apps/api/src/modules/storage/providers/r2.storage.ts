import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IFileStorage } from './file-storage.interface';

/** ١٥ دقيقة: تكفي لرفع ملف كبير على اتصال متواضع، ولا تُبقي رابطاً موقّعاً حيّاً بلا داعٍ. */
const UPLOAD_URL_TTL_SECONDS = 15 * 60;

/**
 * تخزين Cloudflare R2 (متوافق مع S3).
 *
 * الرفع يمرّ **من المتصفح إلى R2 مباشرة** برابط موقّع، لا عبر الـAPI: ملف
 * بحجم غيغابايت يمرّ عبر الخادم يستهلك ذاكرته ونطاقه ويحجب عاملاً كاملاً طوال
 * الرفع. الخادم يوقّع فقط، والبايتات لا تلمسه.
 */
@Injectable()
export class R2Storage implements IFileStorage {
  readonly name = 'R2';
  private readonly logger = new Logger(R2Storage.name);
  private client: S3Client | null = null;

  constructor(private readonly config: ConfigService) {}

  private get bucket(): string {
    return this.config.get<string>('R2_BUCKET') ?? 'etra-files';
  }

  /**
   * العميل يُنشأ عند أول استعمال لا في الباني: بلا مفاتيح R2 يجب أن يقلع
   * الخادم طبيعياً وتفشل عمليات الرفع وحدها برسالة مفهومة.
   */
  private getClient(): S3Client {
    if (this.client) return this.client;

    const accountId = this.config.get<string>('R2_ACCOUNT_ID');
    const accessKeyId = this.config.get<string>('R2_ACCESS_KEY_ID');
    const secretAccessKey = this.config.get<string>('R2_SECRET_ACCESS_KEY');

    if (!accountId || !accessKeyId || !secretAccessKey) {
      throw new ServiceUnavailableException(
        'رفع الملفات غير مهيّأ — اضبط R2_ACCOUNT_ID و R2_ACCESS_KEY_ID و R2_SECRET_ACCESS_KEY.',
      );
    }

    this.client = new S3Client({
      // R2 لا مناطق له؛ `auto` هي القيمة التي يتوقّعها توقيع SigV4.
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    });
    this.logger.log(`R2 مهيّأ على الحاوية ${this.bucket}`);
    return this.client;
  }

  async getUploadUrl(key: string, contentType: string): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      // جزء من التوقيع: رفعٌ بنوع محتوى مختلف عمّا وُقِّع عليه يُرفض، فلا
      // يستطيع أحد تحويل رابط رفع صورة إلى رفع HTML قابل للتنفيذ من نطاقنا.
      ContentType: contentType,
    });

    return getSignedUrl(this.getClient(), command, {
      expiresIn: UPLOAD_URL_TTL_SECONDS,
    });
  }

  /**
   * الرابط العام. يُفضَّل نطاق مخصّص أو نطاق `r2.dev` للحاوية عبر
   * `R2_PUBLIC_BASE_URL`، ونقع على نطاق الحساب حين لا يُضبط.
   */
  getPublicUrl(key: string): string {
    const base = this.config.get<string>('R2_PUBLIC_BASE_URL')?.replace(/\/+$/, '');
    if (base) return `${base}/${key}`;

    const accountId = this.config.get<string>('R2_ACCOUNT_ID') ?? '';
    return `https://${accountId}.r2.cloudflarestorage.com/${this.bucket}/${key}`;
  }
}
