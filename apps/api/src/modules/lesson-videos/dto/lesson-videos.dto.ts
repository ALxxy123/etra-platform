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
});

export const reviewUploadSchema = z.object({
  note: z.string().trim().min(3).max(500),
});

export class RequestUploadDto extends createZodDto(requestUploadSchema) {}
export class ReviewUploadDto extends createZodDto(reviewUploadSchema) {}
