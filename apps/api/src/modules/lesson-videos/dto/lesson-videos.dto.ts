import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const requestUploadSchema = z.object({
  lessonId: z.string().uuid(),
  fileName: z.string().min(1).max(200),
  /**
   * حجم الملف كما يراه المتصفّح — للرفض **المبكر** قبل إنشاء أي شيء في Bunny.
   * الحقيقة تُقرأ لاحقاً من المزوّد في `complete`، فالكذب هنا لا يمرّر شيئاً؛
   * إنما يوفّر على المرشد رحلة رفعٍ كاملة تنتهي بالرفض.
   */
  sizeBytes: z.number().int().positive(),
  /** إرشادي فقط — الحكم لبايتات الملف (`media-sniff.ts`) ثم ffprobe. */
  contentType: z.string().max(100).optional(),
  /**
   * معرّف يولّده المتصفّح لكل ملف يُختار. إعادة الطلب نفسه (شبكة متقطّعة،
   * نقرة مزدوجة) تعيد الرفعة نفسها بدل أن تحجز مقعداً ثانياً من السقف.
   */
  clientRequestId: z.string().uuid().optional(),
});

export const reviewUploadSchema = z.object({
  note: z.string().trim().min(3).max(500),
});

export const partUrlsSchema = z.object({
  partNumbers: z.array(z.number().int().min(1).max(10_000)).min(1).max(100),
});

export const subtitleUploadSchema = z.object({
  language: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'رمز لغة مثل ar أو en'),
  label: z.string().trim().min(1).max(40),
  sizeBytes: z.number().int().positive().max(2 * 1024 * 1024),
});

export const subtitleFinalizeSchema = subtitleUploadSchema.omit({ sizeBytes: true });

export const thumbnailUploadSchema = z.object({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  sizeBytes: z.number().int().positive().max(5 * 1024 * 1024),
});

export const thumbnailFinalizeSchema = z.object({ token: z.string().min(1).max(2048) });

export const playbackSessionSchema = z.object({
  lessonId: z.string().uuid(),
});

export const adminVideoListSchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'REPLACED']).optional(),
  provider: z.enum(['BUNNY', 'CRANL']).optional(),
  processing: z
    .enum(['UPLOADING', 'UPLOADED', 'QUEUED', 'PROCESSING', 'READY', 'FAILED'])
    .optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export class RequestUploadDto extends createZodDto(requestUploadSchema) {}
export class ReviewUploadDto extends createZodDto(reviewUploadSchema) {}
export class PartUrlsDto extends createZodDto(partUrlsSchema) {}
export class SubtitleUploadDto extends createZodDto(subtitleUploadSchema) {}
export class SubtitleFinalizeDto extends createZodDto(subtitleFinalizeSchema) {}
export class ThumbnailUploadDto extends createZodDto(thumbnailUploadSchema) {}
export class ThumbnailFinalizeDto extends createZodDto(thumbnailFinalizeSchema) {}
export class PlaybackSessionDto extends createZodDto(playbackSessionSchema) {}
export class AdminVideoListDto extends createZodDto(adminVideoListSchema) {}
