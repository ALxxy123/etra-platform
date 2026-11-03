import { Readable } from 'node:stream';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Logger } from '@nestjs/common';
import { videoS3Config, type VideoEnv, type VideoS3Config } from '../video-config';
import type {
  MultipartListing,
  ObjectHead,
  PutOptions,
  UploadedPart,
  VideoObjectStore,
} from './video-object-store';

/** حدّ S3 لعمر الرابط الموقّع (٧ أيام). */
const MAX_PRESIGN_SECONDS = 7 * 24 * 60 * 60;

/**
 * حاوية المقاطع على CranL Storage (واجهة S3، مستضافة على R2).
 *
 * منفصلة عن `R2Storage` عمداً: تلك حاوية مرفقات **عامة** القراءة عبر
 * `files.etra.sa`، وهذه **خاصة** لا يُقرأ منها شيء إلا برابط موقّع. خلط
 * المفاتيح أو العميلين يعني أن خطأ إعداد واحداً ينشر المقاطع المدفوعة.
 *
 * العميل يُنشأ عند أول استعمال: بلا مفاتيح يقلع الخادم ويعلن الرفع معطّلاً.
 */
export class CranlS3VideoStore implements VideoObjectStore {
  private readonly logger = new Logger(CranlS3VideoStore.name);
  private client: S3Client | null = null;
  private readonly config: VideoS3Config | null;

  constructor(env: VideoEnv) {
    this.config = videoS3Config(env);
  }

  get isConfigured(): boolean {
    return this.config !== null;
  }

  private get bucket(): string {
    return this.requireConfig().bucket;
  }

  private requireConfig(): VideoS3Config {
    if (!this.config) {
      throw new Error(
        'CranL Storage غير مهيّأ — اضبط VIDEO_S3_ENDPOINT وVIDEO_S3_BUCKET وVIDEO_S3_ACCESS_KEY_ID وVIDEO_S3_SECRET_ACCESS_KEY',
      );
    }
    return this.config;
  }

  private s3(): S3Client {
    if (this.client) return this.client;
    const config = this.requireConfig();
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      // نفس فخّ `R2Storage`: الافتراضي يحقن بصمة CRC32 لجسمٍ فارغ في الرابط
      // الموقّع، فيرفض R2 كل جزء يرفعه المتصفّح. `WHEN_REQUIRED` يُسقطها.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      maxAttempts: 3,
    });
    // لا يُسجَّل المفتاح ولا العنوان الكامل — اسم الحاوية يكفي للتشخيص.
    this.logger.log(`CranL Storage مهيّأ على الحاوية ${config.bucket}`);
    return this.client;
  }

  async ping(): Promise<void> {
    await this.s3().send(new HeadBucketCommand({ Bucket: this.bucket }));
  }

  async createMultipart(key: string, contentType: string): Promise<string> {
    const result = await this.s3().send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
      }),
    );
    if (!result.UploadId) throw new Error('CreateMultipartUpload بلا UploadId');
    return result.UploadId;
  }

  presignPart(
    key: string,
    uploadId: string,
    partNumber: number,
    contentLength: number,
    ttlSeconds: number,
  ): Promise<string> {
    return getSignedUrl(
      this.s3(),
      new UploadPartCommand({
        Bucket: this.bucket,
        Key: key,
        UploadId: uploadId,
        PartNumber: partNumber,
        ContentLength: contentLength,
      }),
      {
        expiresIn: Math.min(ttlSeconds, MAX_PRESIGN_SECONDS),
        // الطول جزء من التوقيع: رابط جزء ٨ م.ب لا يحمل جزءاً أكبر.
        signableHeaders: new Set(['content-length']),
      },
    );
  }

  async listParts(key: string, uploadId: string): Promise<UploadedPart[]> {
    const parts: UploadedPart[] = [];
    let marker: string | undefined;
    for (;;) {
      const page = await this.s3().send(
        new ListPartsCommand({
          Bucket: this.bucket,
          Key: key,
          UploadId: uploadId,
          PartNumberMarker: marker,
          MaxParts: 1000,
        }),
      );
      for (const part of page.Parts ?? []) {
        if (part.PartNumber && part.ETag) {
          parts.push({
            partNumber: part.PartNumber,
            size: part.Size ?? 0,
            etag: part.ETag,
          });
        }
      }
      if (!page.IsTruncated || !page.NextPartNumberMarker) break;
      marker = page.NextPartNumberMarker;
    }
    return parts.sort((a, b) => a.partNumber - b.partNumber);
  }

  async completeMultipart(
    key: string,
    uploadId: string,
    parts: UploadedPart[],
  ): Promise<void> {
    await this.s3().send(
      new CompleteMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: {
          Parts: parts.map((part) => ({
            PartNumber: part.partNumber,
            ETag: part.etag,
          })),
        },
      }),
    );
  }

  async abortMultipart(key: string, uploadId: string): Promise<void> {
    try {
      await this.s3().send(
        new AbortMultipartUploadCommand({
          Bucket: this.bucket,
          Key: key,
          UploadId: uploadId,
        }),
      );
    } catch (error) {
      // أُلغي أو اكتمل من قبل: النتيجة المطلوبة حاصلة.
      if (errorName(error) === 'NoSuchUpload') return;
      throw error;
    }
  }

  async listMultipartUploads(prefix: string): Promise<MultipartListing[]> {
    const out: MultipartListing[] = [];
    let keyMarker: string | undefined;
    let uploadIdMarker: string | undefined;
    for (;;) {
      const page = await this.s3().send(
        new ListMultipartUploadsCommand({
          Bucket: this.bucket,
          Prefix: prefix,
          KeyMarker: keyMarker,
          UploadIdMarker: uploadIdMarker,
        }),
      );
      for (const upload of page.Uploads ?? []) {
        if (upload.Key && upload.UploadId) {
          out.push({
            key: upload.Key,
            uploadId: upload.UploadId,
            initiated: upload.Initiated ?? null,
          });
        }
      }
      if (!page.IsTruncated) break;
      keyMarker = page.NextKeyMarker;
      uploadIdMarker = page.NextUploadIdMarker;
    }
    return out;
  }

  async head(key: string): Promise<ObjectHead | null> {
    try {
      const result = await this.s3().send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return {
        contentLength: result.ContentLength ?? 0,
        contentType: result.ContentType ?? null,
      };
    } catch (error) {
      if (errorName(error) === 'NotFound' || errorName(error) === 'NoSuchKey') return null;
      throw error;
    }
  }

  async readRange(key: string, start: number, end: number): Promise<Buffer> {
    const result = await this.s3().send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Range: `bytes=${start}-${end}`,
      }),
    );
    if (!result.Body) return Buffer.alloc(0);
    return Buffer.from(await result.Body.transformToByteArray());
  }

  async readText(key: string): Promise<string> {
    const result = await this.s3().send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    if (!result.Body) return '';
    return result.Body.transformToString('utf-8');
  }

  async readStream(key: string, signal?: AbortSignal): Promise<Readable> {
    const result = await this.s3().send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { abortSignal: signal },
    );
    if (!(result.Body instanceof Readable)) {
      throw new Error('GetObject لم يُعِد تدفّقاً قابلاً للقراءة');
    }
    return result.Body;
  }

  async put(key: string, body: Buffer | Readable, options: PutOptions, signal?: AbortSignal): Promise<void> {
    await this.s3().send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: options.contentType,
        CacheControl: options.cacheControl,
        ContentLength:
          options.contentLength ?? (Buffer.isBuffer(body) ? body.length : undefined),
      }),
      { abortSignal: signal },
    );
  }

  presignGet(
    key: string,
    ttlSeconds: number,
    response?: { contentType?: string; contentDisposition?: string },
  ): Promise<string> {
    return getSignedUrl(
      this.s3(),
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentType: response?.contentType,
        ResponseContentDisposition: response?.contentDisposition,
      }),
      { expiresIn: Math.max(1, Math.min(ttlSeconds, MAX_PRESIGN_SECONDS)) },
    );
  }

  presignPut(
    key: string,
    contentType: string,
    contentLength: number,
    ttlSeconds: number,
  ): Promise<string> {
    return getSignedUrl(
      this.s3(),
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
        ContentLength: contentLength,
      }),
      {
        expiresIn: Math.min(ttlSeconds, MAX_PRESIGN_SECONDS),
        signableHeaders: new Set(['content-type', 'content-length']),
      },
    );
  }

  async listChildPrefixes(prefix: string): Promise<string[]> {
    const out: string[] = [];
    let token: string | undefined;
    for (;;) {
      const page = await this.s3().send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          Delimiter: '/',
          ContinuationToken: token,
        }),
      );
      for (const common of page.CommonPrefixes ?? []) {
        if (common.Prefix) out.push(common.Prefix);
      }
      if (!page.IsTruncated) break;
      token = page.NextContinuationToken;
    }
    return out;
  }

  async deletePrefix(prefix: string): Promise<number> {
    if (!prefix.startsWith('videos/') || prefix === 'videos/') {
      // حارس: خطأ في بناء البادئة لا يجوز أن يمسح الحاوية كلها.
      throw new Error(`بادئة حذف غير مسموحة: ${prefix}`);
    }
    let deleted = 0;
    for await (const keys of this.keyPages(prefix)) {
      if (keys.length === 0) continue;
      const result = await this.s3().send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
        }),
      );
      if (result.Errors?.length) {
        throw new Error(`تعذّر حذف ${result.Errors.length} كائناً تحت ${prefix}`);
      }
      deleted += keys.length;
    }
    return deleted;
  }

  async prefixSize(prefix: string): Promise<number> {
    let total = 0;
    let token: string | undefined;
    for (;;) {
      const page = await this.s3().send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: token,
        }),
      );
      for (const object of page.Contents ?? []) total += object.Size ?? 0;
      if (!page.IsTruncated) break;
      token = page.NextContinuationToken;
    }
    return total;
  }

  private async *keyPages(prefix: string): AsyncGenerator<string[]> {
    let token: string | undefined;
    for (;;) {
      const page = await this.s3().send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: token,
          MaxKeys: 1000,
        }),
      );
      yield (page.Contents ?? []).flatMap((object) => (object.Key ? [object.Key] : []));
      if (!page.IsTruncated) break;
      token = page.NextContinuationToken;
    }
  }
}

function errorName(error: unknown): string | undefined {
  return (error as { name?: string; Code?: string })?.name ??
    (error as { Code?: string })?.Code;
}
