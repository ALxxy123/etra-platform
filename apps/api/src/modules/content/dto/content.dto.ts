import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { lessonVideoUrlProblem, partialPatch } from '@etra/validators';

export const createModuleSchema = z.object({
  courseId: z.string().uuid(),
  title: z.string().min(2).max(200),
  description: z.string().optional(),
  order: z.number().int().nonnegative().default(0),
});

export const updateModuleSchema = partialPatch(createModuleSchema.omit({ courseId: true }));

export const createLessonSchema = z.object({
  moduleId: z.string().uuid(),
  title: z.string().min(2).max(200),
  description: z.string().optional(),
  type: z.enum(['VIDEO', 'PDF', 'FILE', 'TEXT']).default('VIDEO'),
  order: z.number().int().nonnegative().default(0),
  isPreview: z.boolean().default(false),
  // `bunnyVideoId` **ليس هنا عمداً**: يُكتب من
  // `POST /lesson-videos/admin/:id/approve` وحده. قبولُه هنا يجعل موافقة
  // الأدمن على المقاطع المرفوعة عبر المنصة قابلة للتجاوز بطلب واحد.
  // ما لا يشغّله مشغّل الطالب لا يُحفظ: رابط Google Drive كان يُقبل ويُعرض
  // شاشةً سوداء. `null` يُفرّغ الحقل حين ينتقل المرشد إلى الرفع عبر المنصة.
  videoUrl: z
    .string()
    .trim()
    .url('رابط الفيديو غير صالح')
    .superRefine((value, ctx) => {
      const problem = lessonVideoUrlProblem(value);
      if (problem) ctx.addIssue({ code: 'custom', message: problem });
    })
    .nullable()
    .optional(),
  durationSeconds: z.number().int().nonnegative().default(0),
  content: z.string().optional(),
});

export const updateLessonSchema = partialPatch(createLessonSchema.omit({ moduleId: true }));

export const createResourceSchema = z.object({
  lessonId: z.string().uuid(),
  title: z.string().min(1).max(200),
  fileUrl: z.string().url(),
  fileType: z.string().optional(),
  fileSize: z.number().int().nonnegative().optional(),
});

export class CreateModuleDto extends createZodDto(createModuleSchema) {}
export class UpdateModuleDto extends createZodDto(updateModuleSchema) {}
export class CreateLessonDto extends createZodDto(createLessonSchema) {}
export class UpdateLessonDto extends createZodDto(updateLessonSchema) {}
export class CreateResourceDto extends createZodDto(createResourceSchema) {}
