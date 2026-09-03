import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  CreateVideoUploadResult,
  IVideoProvider,
} from './video-provider.interface';

interface BunnyCreateVideoResponse {
  guid: string;
}

/**
 * عمر الرابط الموقّع. أربع ساعات تكفي أطول درس مع توقّفات المشاهد، وتُبقي
 * الرابط المسرَّب ميتاً قبل أن ينتشر. والواجهة تطلب رابطاً جديداً كل مرة
 * يُفتح فيها الدرس، فلا يشعر الطالب بانتهائه.
 */
const PLAYBACK_TTL_SECONDS = 4 * 60 * 60;

/** مزوّد فيديو Bunny.net Stream */
@Injectable()
export class BunnyVideoProvider implements IVideoProvider {
  readonly name = 'BUNNY';
  private readonly logger = new Logger(BunnyVideoProvider.name);

  constructor(private readonly config: ConfigService) {}

  /**
   * رابط تشغيل الدرس — موقّعاً حين يكون مفتاح التوقيع مهيّأً.
   *
   * الحارس `ensureCanAccessVideo` يقرّر **من** يستلم الرابط، ولا يقول شيئاً عمّا
   * يحدث بعد الاستلام: الرابط الخام `iframe.mediadelivery.net/embed/…` يعمل
   * لأي شخص وإلى الأبد، فمشترٍ واحد يكفي لتوزيع كل فيديوهات المعسكر. التوقيع
   * هو ما يجعل الرابط مرتبطاً بلحظته: `SHA256(key + videoId + expires)`
   * حسب Token Authentication في Bunny Stream.
   *
   * والمفتاح **اختياري عمداً**: بدونه يعود السلوك إلى الرابط الخام كما كان.
   * لولا ذلك لانقطع تشغيل الفيديو في الإنتاج لحظة النشر — قبل أن يُفعَّل
   * Token Authentication من لوحة Bunny وتُضبط `BUNNY_STREAM_TOKEN_KEY`.
   * فالتفعيل خطوة تشغيلية، والكود جاهز لها لا مشترط بها.
   */
  getPlaybackUrl(videoId: string): string {
    const libraryId = this.config.get<string>('BUNNY_STREAM_LIBRARY_ID');
    const embedUrl = `https://iframe.mediadelivery.net/embed/${libraryId ?? 'LIBRARY'}/${videoId}`;

    const tokenKey = this.config.get<string>('BUNNY_STREAM_TOKEN_KEY');
    if (!tokenKey) return embedUrl;

    const expires = Math.floor(Date.now() / 1000) + PLAYBACK_TTL_SECONDS;
    const token = createHash('sha256')
      .update(`${tokenKey}${videoId}${expires}`)
      .digest('hex');
    return `${embedUrl}?token=${token}&expires=${expires}`;
  }

  async createUpload(title: string): Promise<CreateVideoUploadResult> {
    const libraryId = this.config.get<string>('BUNNY_STREAM_LIBRARY_ID');
    const apiKey = this.config.get<string>('BUNNY_STREAM_API_KEY');
    if (!libraryId || !apiKey) {
      throw new Error('Bunny.net غير مهيّأ (LIBRARY_ID/API_KEY)');
    }

    const res = await fetch(
      `https://video.bunnycdn.com/library/${libraryId}/videos`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', AccessKey: apiKey },
        body: JSON.stringify({ title }),
      },
    );
    if (!res.ok) {
      this.logger.error(`Bunny createUpload failed: ${res.status}`);
      throw new Error('فشل تهيئة رفع الفيديو');
    }
    const video = (await res.json()) as BunnyCreateVideoResponse;
    return {
      videoId: video.guid,
      uploadUrl: `https://video.bunnycdn.com/library/${libraryId}/videos/${video.guid}`,
      headers: {},
    };
  }
}
