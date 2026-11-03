import type { Readable } from 'node:stream';

export const VIDEO_OBJECT_STORE = Symbol('VIDEO_OBJECT_STORE');

export interface UploadedPart {
  partNumber: number;
  size: number;
  etag: string;
}

export interface ObjectHead {
  contentLength: number;
  contentType: string | null;
}

export interface PutOptions {
  contentType: string;
  cacheControl?: string;
  contentLength?: number;
}

export interface MultipartListing {
  key: string;
  uploadId: string;
  initiated: Date | null;
}

/**
 * حاوية المقاطع الخاصة (CranL Storage / S3).
 *
 * عقدٌ لا تنفيذ: الـAPI والعامل يتكلّمان معه، و`CranlS3VideoStore` ينفّذه
 * بـAWS SDK، واختبارات الترميز تنفّذه على القرص. لا شيء فيه يعيد رابطاً
 * دائماً — كل رابط للمتصفّح موقّع بمهلة.
 */
export interface VideoObjectStore {
  readonly isConfigured: boolean;
  /** يرمي حين لا تصل الحاوية — لفحص الجاهزية من لوحة الأدمن. */
  ping(): Promise<void>;

  createMultipart(key: string, contentType: string): Promise<string>;
  /** رابط رفع جزء واحد، مربوط بحجمه الدقيق وبمهلة. */
  presignPart(
    key: string,
    uploadId: string,
    partNumber: number,
    contentLength: number,
    ttlSeconds: number,
  ): Promise<string>;
  listParts(key: string, uploadId: string): Promise<UploadedPart[]>;
  completeMultipart(key: string, uploadId: string, parts: UploadedPart[]): Promise<void>;
  abortMultipart(key: string, uploadId: string): Promise<void>;
  listMultipartUploads(prefix: string): Promise<MultipartListing[]>;

  head(key: string): Promise<ObjectHead | null>;
  /** بايتات من `start` إلى `end` شاملةً — لفحص توقيع الحاوية لا للتشغيل. */
  readRange(key: string, start: number, end: number): Promise<Buffer>;
  readText(key: string): Promise<string>;
  readStream(key: string, signal?: AbortSignal): Promise<Readable>;
  put(key: string, body: Buffer | Readable, options: PutOptions, signal?: AbortSignal): Promise<void>;
  /** رابط قراءة مؤقت على واجهة S3 نفسها — لا على نطاق CDN. */
  presignGet(
    key: string,
    ttlSeconds: number,
    response?: { contentType?: string; contentDisposition?: string },
  ): Promise<string>;
  /** رابط رفع ملف صغير (ترجمة) مربوط بنوعه وطوله الدقيق. */
  presignPut(
    key: string,
    contentType: string,
    contentLength: number,
    ttlSeconds: number,
  ): Promise<string>;
  /** البادئات الفرعية المباشرة (`videos/<id>/`) — لكنس ما لا سجلّ له. */
  listChildPrefixes(prefix: string): Promise<string[]>;
  /** يحذف كل ما تحت البادئة؛ يعيد عدد الكائنات المحذوفة. */
  deletePrefix(prefix: string): Promise<number>;
  /** مجموع أحجام ما تحت البادئة بالبايت. */
  prefixSize(prefix: string): Promise<number>;
}
