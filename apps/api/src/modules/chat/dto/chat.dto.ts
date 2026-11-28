import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CHAT_MAX_ATTACHMENTS, CHAT_VIDEO_MAX_BYTES } from '@etra/validators';

export const startConversationSchema = z.object({
  /// الطرف الآخر — مرشد أو طالب أو موظف دعم
  userId: z.string().uuid(),
  subject: z.string().max(200).optional(),
  /// رسالة أولى اختيارية تُرسَل فور إنشاء المحادثة
  message: z.string().min(1).max(5_000).optional(),
});

/**
 * رسالة = نصّ أو وسائط أو كلاهما (النص حينها تعليق على الوسائط).
 * رسالة فارغة من الاثنين تُرفض هنا قبل أي استعلام.
 */
export const sendMessageSchema = z
  .object({
    body: z.string().max(5_000).default(''),
    attachmentIds: z
      .array(z.string().uuid())
      .max(CHAT_MAX_ATTACHMENTS)
      .default([])
      .refine((ids) => new Set(ids).size === ids.length, 'مرفق مكرّر في الرسالة'),
  })
  .refine((value) => value.body.trim().length > 0 || value.attachmentIds.length > 0, {
    message: 'اكتب رسالة أو أرفق صورة أو مقطعاً',
    path: ['body'],
  });

/** طلب تذكرة رفع صورة أو مقطع — الأنواع والحدود الدقيقة في `ChatMediaService`. */
export const requestChatUploadSchema = z.object({
  fileName: z.string().min(1).max(255),
  contentType: z.string().min(1).max(120),
  fileSize: z.number().int().positive().max(CHAT_VIDEO_MAX_BYTES),
  width: z.number().int().positive().max(20_000).optional(),
  height: z.number().int().positive().max(20_000).optional(),
  /// مدّة المقطع بالملّي ثانية — للعرض فقط، لا يُبنى عليها قرار.
  durationMs: z.number().int().nonnegative().max(24 * 60 * 60 * 1000).optional(),
});

export class StartConversationDto extends createZodDto(startConversationSchema) {}
export class SendMessageDto extends createZodDto(sendMessageSchema) {}
export class RequestChatUploadDto extends createZodDto(requestChatUploadSchema) {}
