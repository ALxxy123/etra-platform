import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  CreateVideoUploadResult,
  IVideoProvider,
  RemoteVideo,
  TusUploadTicket,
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

/** عمر تذكرة الرفع: أربعٌ وعشرون ساعة تكفي رفعاً بطيئاً يُستأنف بعد انقطاع. */
const UPLOAD_TTL_SECONDS = 24 * 60 * 60;

const TUS_ENDPOINT = 'https://video.bunnycdn.com/tusupload';

/**
 * حالات Bunny: 0 منتظر، 1 قيد المعالجة، 2 قيد الترميز، 3 انتهى،
 * 4 اكتملت الدقّات، 5 فشل. ما دون الثالثة لا يُشاهَد بعد.
 */
const ENCODED_STATUSES = new Set([3, 4]);

/** مزوّد فيديو Bunny.net Stream */
@Injectable()
export class BunnyVideoProvider implements IVideoProvider {
  readonly name = 'BUNNY';
  private readonly logger = new Logger(BunnyVideoProvider.name);

  constructor(private readonly config: ConfigService) {}

  get isConfigured(): boolean {
    return Boolean(
      this.config.get<string>('BUNNY_STREAM_LIBRARY_ID') &&
      this.config.get<string>('BUNNY_STREAM_API_KEY'),
    );
  }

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
  getPlaybackUrl(videoId: string, accessExpiresAt?: Date | null): string {
    const libraryId = this.config.get<string>('BUNNY_STREAM_LIBRARY_ID');
    const embedUrl = `https://iframe.mediadelivery.net/embed/${libraryId ?? 'LIBRARY'}/${videoId}`;

    const tokenKey = this.config.get<string>('BUNNY_STREAM_TOKEN_KEY');
    if (!tokenKey) return embedUrl;

    const expires = Math.min(
      Math.floor(Date.now() / 1000) + PLAYBACK_TTL_SECONDS,
      accessExpiresAt ? Math.floor(accessExpiresAt.getTime() / 1000) : Infinity,
    );
    const token = createHash('sha256')
      .update(`${tokenKey}${videoId}${expires}`)
      .digest('hex');
    return `${embedUrl}?token=${token}&expires=${expires}`;
  }

  async createUpload(title: string): Promise<CreateVideoUploadResult> {
    const { libraryId } = this.requireConfig();
    const { videoId } = await this.createVideoObject(title);
    return {
      videoId,
      uploadUrl: `https://video.bunnycdn.com/library/${libraryId}/videos/${videoId}`,
      headers: {},
    };
  }

  /**
   * تذكرة رفع مباشر من المتصفّح إلى Bunny.
   *
   * التوقيع `sha256(libraryId + apiKey + expirationTime + videoId)` حسب
   * TUS Resumable Uploads في Bunny Stream: مرتبطٌ بمقطعٍ واحد وبمهلة، فما
   * يصل المتصفّح لا يفتح شيئاً غيره ولا يبقى صالحاً بعدها.
   */
  async createTusUpload(title: string): Promise<TusUploadTicket> {
    const { libraryId, apiKey } = this.requireConfig();
    const { videoId } = await this.createVideoObject(title);
    const expirationTime = Math.floor(Date.now() / 1000) + UPLOAD_TTL_SECONDS;
    const signature = createHash('sha256')
      .update(`${libraryId}${apiKey}${expirationTime}${videoId}`)
      .digest('hex');
    return {
      videoId,
      libraryId,
      endpoint: TUS_ENDPOINT,
      signature,
      expirationTime,
    };
  }

  async getVideo(videoId: string): Promise<RemoteVideo> {
    const { libraryId, apiKey } = this.requireConfig();
    const res = await fetch(
      `https://video.bunnycdn.com/library/${libraryId}/videos/${videoId}`,
      { headers: { AccessKey: apiKey }, signal: AbortSignal.timeout(15_000) },
    );
    if (!res.ok) {
      this.logger.error(`Bunny getVideo failed: ${res.status}`);
      throw new Error('تعذّرت قراءة بيانات الفيديو');
    }
    const video = (await res.json()) as {
      length?: number;
      storageSize?: number;
      status?: number;
    };
    return {
      sizeBytes: video.storageSize ?? 0,
      durationSeconds: video.length ?? 0,
      encoded: ENCODED_STATUSES.has(video.status ?? -1),
    };
  }

  /**
   * حذف الملف من مكتبة Bunny. **يرمي عند الفشل عمداً**: الحذف هنا هو ما يوقف
   * عدّاد الفاتورة، وابتلاع فشله يترك ملفاً مدفوعاً لا يعلم به أحد. من ينادي
   * هذه الدالة هو من يقرّر ما يفعل بالفشل.
   */
  async deleteVideo(videoId: string): Promise<void> {
    const { libraryId, apiKey } = this.requireConfig();
    const res = await fetch(
      `https://video.bunnycdn.com/library/${libraryId}/videos/${videoId}`,
      {
        method: 'DELETE',
        headers: { AccessKey: apiKey },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (res.status === 404) return;
    if (!res.ok) {
      this.logger.error(`Bunny deleteVideo failed: ${res.status}`);
      throw new Error('فشل حذف الفيديو من المزوّد');
    }
  }

  async findVideosByTitle(title: string): Promise<string[]> {
    const { libraryId, apiKey } = this.requireConfig();
    const params = new URLSearchParams({
      search: title,
      itemsPerPage: '100',
      page: '1',
    });
    const res = await fetch(
      `https://video.bunnycdn.com/library/${libraryId}/videos?${params}`,
      {
        headers: { AccessKey: apiKey },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!res.ok) throw new Error('تعذّر البحث عن رفع متعثر');
    const data = (await res.json()) as {
      items: { guid: string; title: string }[];
      totalItems: number;
    };
    if (!Array.isArray(data.items) || data.totalItems > 100)
      throw new Error('Incomplete video lookup');
    return data.items
      .filter((item) => item.title === title)
      .map((item) => item.guid);
  }

  private requireConfig(): { libraryId: string; apiKey: string } {
    const libraryId = this.config.get<string>('BUNNY_STREAM_LIBRARY_ID');
    const apiKey = this.config.get<string>('BUNNY_STREAM_API_KEY');
    if (!libraryId || !apiKey) {
      throw new Error('Bunny.net غير مهيّأ (LIBRARY_ID/API_KEY)');
    }
    return { libraryId, apiKey };
  }

  private async createVideoObject(title: string): Promise<{ videoId: string }> {
    const { libraryId, apiKey } = this.requireConfig();
    const res = await fetch(
      `https://video.bunnycdn.com/library/${libraryId}/videos`,
      {
        method: 'POST',
        signal: AbortSignal.timeout(15_000),
        headers: { 'Content-Type': 'application/json', AccessKey: apiKey },
        body: JSON.stringify({ title }),
      },
    );
    if (!res.ok) {
      this.logger.error(`Bunny createUpload failed: ${res.status}`);
      throw new Error('فشل تهيئة رفع الفيديو');
    }
    const video = (await res.json()) as BunnyCreateVideoResponse;
    return { videoId: video.guid };
  }
}
