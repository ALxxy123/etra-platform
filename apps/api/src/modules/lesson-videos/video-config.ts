import { hkdfSync } from 'node:crypto';

/**
 * إعدادات منظومة المقاطع كما تُقرأ من البيئة — مصدر واحد للـAPI والعامل.
 *
 * تُقرأ من كائن بيئة لا من `ConfigService` مباشرة: العامل يقلع بلا وحدة
 * الإعدادات الكاملة (لا يحتاج مفاتيح الدفع ولا البريد)، والاختبارات تمرّر
 * بيئةً مصطنعة بلا تعديل `process.env`.
 */
export type VideoEnv = Record<string, string | undefined>;

export type UploadProvider = 'BUNNY' | 'CRANL';

export interface VideoS3Config {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

function value(env: VideoEnv, key: string): string | undefined {
  const raw = env[key]?.trim();
  return raw ? raw : undefined;
}

/**
 * مزوّد **الرفعات الجديدة**. كل رفعة تحفظ مزوّدها، فهذا لا يغيّر شيئاً
 * فيما رُفع قبل ذلك.
 */
export function uploadProvider(env: VideoEnv): UploadProvider {
  return value(env, 'VIDEO_STORAGE_PROVIDER') === 'cranl_s3' ? 'CRANL' : 'BUNNY';
}

/** إعدادات S3، أو `null` حين ينقص شيء — النقص يعطّل CranL لا الإقلاع. */
export function videoS3Config(env: VideoEnv): VideoS3Config | null {
  const endpoint = value(env, 'VIDEO_S3_ENDPOINT');
  const bucket = value(env, 'VIDEO_S3_BUCKET');
  const accessKeyId = value(env, 'VIDEO_S3_ACCESS_KEY_ID');
  const secretAccessKey = value(env, 'VIDEO_S3_SECRET_ACCESS_KEY');
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    endpoint: endpoint.replace(/\/+$/, ''),
    bucket,
    region: value(env, 'VIDEO_S3_REGION') ?? 'auto',
    accessKeyId,
    secretAccessKey,
    forcePathStyle: value(env, 'VIDEO_S3_FORCE_PATH_STYLE') !== 'false',
  };
}

export type ProcessingMode = 'hls' | 'direct';

export function processingMode(env: VideoEnv): ProcessingMode {
  return value(env, 'VIDEO_PROCESSING_MODE') === 'direct' ? 'direct' : 'hls';
}

/**
 * مفتاح توقيع جلسات المشاهدة.
 *
 * مشتقّ بـHKDF من سرّ JWT حين لا يُضبط مفتاح خاص: لا متغيّر جديد إلزامي،
 * والمفتاح المشتقّ لا يصلح لتوقيع رمز دخول ولا العكس (`info` مختلف).
 */
export function playbackSecret(env: VideoEnv): Buffer {
  const explicit = value(env, 'VIDEO_PLAYBACK_SECRET');
  if (explicit) return Buffer.from(explicit, 'utf8');
  const base = value(env, 'JWT_ACCESS_SECRET');
  if (!base) throw new Error('VIDEO_PLAYBACK_SECRET أو JWT_ACCESS_SECRET مطلوب لتوقيع جلسات المشاهدة');
  return Buffer.from(
    hkdfSync('sha256', base, 'etra-video', 'etra-video-playback-v1', 32),
  );
}

/** بادئة كل ملفات المقطع. معرّف الرفعة UUID، والاسم الأصلي لا يدخل المفتاح. */
export function videoPrefix(uploadId: string): string {
  return `videos/${uploadId}/`;
}

export function originalKeyFor(uploadId: string): string {
  return `${videoPrefix(uploadId)}original`;
}
