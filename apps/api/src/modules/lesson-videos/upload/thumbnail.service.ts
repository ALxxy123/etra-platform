import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Readable } from 'node:stream';
import {
  BadRequestException, ConflictException, Inject, Injectable, Logger,
  NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import sharp from 'sharp';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { VIDEO_OBJECT_STORE, type VideoObjectStore } from '../storage/video-object-store';
import { playbackSecret, videoPrefix } from '../video-config';
import { videoEvent } from '../video-events';

export const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const TICKET_SECONDS = 10 * 60;
const THUMBNAIL_IO_TIMEOUT_MS = 15_000;
type ThumbnailInput = { contentType: string; sizeBytes: number };
type Ticket = ThumbnailInput & { uploadId: string; ownerId: string; nonce: string; expires: number };

/** Decode and re-encode pixels: headers or a browser MIME alone are insufficient. */
export async function normalizedThumbnail(bytes: Buffer, contentType: string): Promise<Buffer> {
  const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  const webp = bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  const format = jpeg ? 'jpeg' : png ? 'png' : webp ? 'webp' : null;
  if (!format || contentType !== `image/${format}`) {
    throw new BadRequestException('اختر صورة JPEG أو PNG أو WebP سليمة.');
  }
  try {
    const image = sharp(bytes, { limitInputPixels: 20_000_000, failOn: 'warning' }).timeout({ seconds: 5 });
    const meta = await image.metadata();
    if (meta.format !== format || !meta.width || !meta.height || meta.width < 64 || meta.height < 64 ||
        meta.width > 8192 || meta.height > 8192 || (meta.pages ?? 1) !== 1) {
      throw new Error('invalid_dimensions');
    }
    // Metadata is stripped by default. No SVG or untrusted original is served.
    return await image.rotate().resize(1280, 720, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#101827' }).jpeg({ quality: 85 }).toBuffer();
  } catch {
    throw new BadRequestException('الصورة غير سليمة أو أبعادها غير مناسبة. استخدم صورة ثابتة من 64 بكسل وحتى 20 مليون بكسل.');
  }
}

/** A stalled response body must release the HTTP handler and its memory too. */
export async function readThumbnailBytes(
  store: Pick<VideoObjectStore, 'readStream'>,
  key: string,
  expectedBytes: number,
  timeoutMs = THUMBNAIL_IO_TIMEOUT_MS,
): Promise<Buffer> {
  const controller = new AbortController();
  let stream: Readable | undefined;
  let onAbort!: () => void;
  const deadline = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      stream?.destroy();
      reject(new ServiceUnavailableException('انتهت مهلة قراءة الصورة. أعد المحاولة.'));
    };
    controller.signal.addEventListener('abort', onAbort, { once: true });
  });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const reading = (async () => {
    stream = await store.readStream(key, controller.signal);
    // A provider that resolves after its request was cancelled must not leak a body.
    if (controller.signal.aborted) {
      stream.destroy();
      throw new ServiceUnavailableException('انتهت مهلة قراءة الصورة. أعد المحاولة.');
    }
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of stream) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      length += bytes.length;
      if (length > expectedBytes || length > MAX_THUMBNAIL_BYTES) {
        throw new BadRequestException('الصورة تجاوزت الحجم المسموح.');
      }
      chunks.push(bytes);
    }
    if (length !== expectedBytes) throw new BadRequestException('لم تصل الصورة كاملة.');
    return Buffer.concat(chunks, length);
  })();
  try {
    return await Promise.race([reading, deadline]);
  } catch (error) {
    if (error instanceof BadRequestException || error instanceof ServiceUnavailableException) throw error;
    throw new ServiceUnavailableException('تعذّرت قراءة الصورة. أعد المحاولة.');
  } finally {
    clearTimeout(timer);
    controller.signal.removeEventListener('abort', onAbort);
    stream?.destroy();
  }
}

@Injectable()
export class LessonVideoThumbnailService {
  private readonly logger = new Logger(LessonVideoThumbnailService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(VIDEO_OBJECT_STORE) private readonly store: VideoObjectStore,
  ) {}

  private async manageable(user: AuthUser, uploadId: string) {
    const upload = await this.prisma.lessonVideoUpload.findFirst({
      where: { id: uploadId, provider: 'CRANL', status: { in: ['PENDING', 'APPROVED'] }, processingStatus: 'READY' },
    });
    if (!upload || (user.role !== ROLES.ADMIN && upload.uploadedById !== user.id)) {
      throw new NotFoundException('المقطع غير موجود أو لم يجهز بعد.');
    }
    if (!this.store.isConfigured) throw new ServiceUnavailableException('مزوّد تخزين المقاطع غير مهيّأ.');
    return upload;
  }

  private signature(payload: string): Buffer {
    return createHmac('sha256', playbackSecret(process.env)).update(`thumbnail-v1:${payload}`).digest();
  }

  private readTicket(token: string, user: AuthUser, uploadId: string): Ticket {
    try {
      const [payload, encodedSignature, extra] = token.split('.');
      if (!payload || !encodedSignature || extra) throw new Error('invalid');
      const provided = Buffer.from(encodedSignature, 'base64url');
      const expected = this.signature(payload);
      if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) throw new Error('invalid');
      const ticket = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Ticket;
      if (ticket.uploadId !== uploadId || ticket.ownerId !== user.id || ticket.expires <= Date.now() ||
          !/^[0-9a-f-]{36}$/.test(ticket.nonce) || !IMAGE_TYPES.has(ticket.contentType) ||
          !Number.isInteger(ticket.sizeBytes) || ticket.sizeBytes <= 0 || ticket.sizeBytes > MAX_THUMBNAIL_BYTES) throw new Error('invalid');
      return ticket;
    } catch {
      throw new BadRequestException('انتهت صلاحية رفع الصورة أو التذكرة غير صالحة. اختر الصورة مجددًا.');
    }
  }

  async uploadUrl(user: AuthUser, uploadId: string, dto: ThumbnailInput) {
    await this.manageable(user, uploadId);
    if (!IMAGE_TYPES.has(dto.contentType) || !Number.isInteger(dto.sizeBytes) || dto.sizeBytes <= 0 || dto.sizeBytes > MAX_THUMBNAIL_BYTES) {
      throw new BadRequestException('الصورة يجب أن تكون JPEG أو PNG أو WebP ولا تتجاوز 5 ميغابايت.');
    }
    const ticket: Ticket = { ...dto, uploadId, ownerId: user.id, nonce: randomUUID(), expires: Date.now() + TICKET_SECONDS * 1000 };
    const payload = Buffer.from(JSON.stringify(ticket)).toString('base64url');
    // One bounded staging slot per video, so abandoned selections cannot accumulate.
    const key = `${videoPrefix(uploadId)}thumbnail-pending`;
    const uploadUrl = await this.storage(() => this.store.presignPut(key, dto.contentType, dto.sizeBytes, TICKET_SECONDS));
    return { uploadUrl, contentType: dto.contentType, token: `${payload}.${this.signature(payload).toString('base64url')}` };
  }

  async finalize(user: AuthUser, uploadId: string, token: string) {
    const ticket = this.readTicket(token, user, uploadId);
    const upload = await this.manageable(user, uploadId);
    const key = `${videoPrefix(uploadId)}thumbnail-pending`;
    const finalKey = `${videoPrefix(uploadId)}thumbnails/custom-${ticket.nonce}.jpg`;
    if (upload.thumbnailKey === finalKey) return { ok: true as const };
    const head = await this.storage(() => this.store.head(key));
    if (!head || head.contentLength !== ticket.sizeBytes || head.contentLength > MAX_THUMBNAIL_BYTES) {
      throw new BadRequestException('لم تصل الصورة كاملة أو تجاوزت الحجم المسموح.');
    }
    const bytes = await readThumbnailBytes(this.store, key, ticket.sizeBytes);
    let normalized: Buffer;
    try {
      normalized = await normalizedThumbnail(bytes, ticket.contentType);
    } catch (error) {
      await this.store.deletePrefix(key).catch(() => undefined);
      throw error;
    }
    await this.storage(() => this.store.put(
      finalKey, normalized, { contentType: 'image/jpeg' }, AbortSignal.timeout(THUMBNAIL_IO_TIMEOUT_MS),
    ));
    let updated: { count: number };
    try {
      updated = await this.prisma.lessonVideoUpload.updateMany({
        where: { id: uploadId, thumbnailKey: upload.thumbnailKey, provider: 'CRANL', status: { in: ['PENDING', 'APPROVED'] }, processingStatus: 'READY' },
        data: { thumbnailKey: finalKey },
      });
    } catch {
      // A connection can fail after COMMIT. Read back before removing an object
      // that might already be the live poster. If readback also fails, retain it
      // for an idempotent retry rather than deleting a possibly committed image.
      let current: { thumbnailKey: string | null } | null;
      try {
        current = await this.prisma.lessonVideoUpload.findUnique({ where: { id: uploadId }, select: { thumbnailKey: true } });
      } catch {
        throw new ServiceUnavailableException('تعذّر تأكيد حفظ الصورة. أعد المحاولة.');
      }
      if (current?.thumbnailKey !== finalKey) {
        await this.store.deletePrefix(finalKey).catch(() => undefined);
        throw new ServiceUnavailableException('تعذّر حفظ الصورة. أعد المحاولة.');
      }
      updated = { count: 1 };
    }
    if (!updated.count) {
      // Same ticket may have completed concurrently. Do not delete its winning object.
      const current = await this.prisma.lessonVideoUpload.findUnique({ where: { id: uploadId }, select: { thumbnailKey: true } });
      if (current?.thumbnailKey !== finalKey) {
        await this.store.deletePrefix(finalKey).catch(() => undefined);
        throw new ConflictException('تغيّرت حالة المقطع. حدّث الصفحة وأعد المحاولة.');
      }
    }
    await this.store.deletePrefix(key).catch(() => undefined);
    if (upload.thumbnailKey?.startsWith(`${videoPrefix(uploadId)}thumbnails/custom-`) && upload.thumbnailKey !== finalKey) {
      await this.store.deletePrefix(upload.thumbnailKey).catch(() => undefined);
    }
    videoEvent(this.logger, 'thumbnail.updated', { uploadId });
    return { ok: true as const };
  }

  private async storage<T>(action: () => Promise<T>): Promise<T> {
    try { return await action(); } catch {
      videoEvent(this.logger, 'storage.error', { op: 'thumbnail' });
      throw new ServiceUnavailableException('تعذّر الاتصال بتخزين الصور. أعد المحاولة.');
    }
  }
}
