import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { partialPatch } from '@etra/validators';

export const createAssignmentSchema = z.object({
  courseId: z.string().uuid(),
  lessonId: z.string().uuid().nullable().optional(),
  title: z.string().min(2).max(200),
  description: z.string().max(10_000).nullable().optional(),
  maxScore: z.number().int().min(1).max(1000).default(100),
  dueAt: z.string().datetime().nullable().optional(),
  kind: z.enum(['HOMEWORK', 'PROJECT']).default('HOMEWORK'),
  isRequired: z.boolean().default(false),
  requirements: z.string().max(10_000).nullable().optional(),
  deliverables: z.string().max(10_000).nullable().optional(),
  rubric: z.string().max(10_000).nullable().optional(),
});

export const updateAssignmentSchema = partialPatch(createAssignmentSchema.omit({ courseId: true }));

export const submitAssignmentSchema = z
  .object({
    content: z.string().trim().max(10_000).optional(),
    fileUrl: z
      .string()
      .url()
      .refine((value) => /^https?:\/\//i.test(value), {
        message: 'يجب أن يكون رابط الملف HTTP أو HTTPS',
      })
      .optional(),
  })
  .refine((value) => Boolean(value.content || value.fileUrl), {
    message: 'أدخل محتوى التسليم أو رابط ملف',
  });

export const reviewSubmissionSchema = z.object({
  certificatePassed: z.boolean().optional(),
  score: z.number().int().min(0).max(1000),
  feedback: z.string().max(5_000).optional(),
  status: z.enum(['REVIEWED', 'GRADED', 'RETURNED']).default('GRADED'),
});

/**
 * ترقيم طابور مراجعة المرشد. الحدود على نمط `listTicketsQuerySchema`:
 * صفحة تبدأ من ١، وحجم افتراضي ٢٠ بسقف ١٠٠ — السقف هو ما يمنع
 * `?pageSize=100000` من إعادة القائمة كلها والتفاف الترقيم كلّه.
 */
export const listPendingSubmissionsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});
export type ListPendingSubmissionsQuery = z.infer<
  typeof listPendingSubmissionsQuerySchema
>;

export class CreateAssignmentDto extends createZodDto(createAssignmentSchema) {}
export class UpdateAssignmentDto extends createZodDto(updateAssignmentSchema) {}
export class SubmitAssignmentDto extends createZodDto(submitAssignmentSchema) {}
export class ReviewSubmissionDto extends createZodDto(reviewSubmissionSchema) {}
export class ListPendingSubmissionsDto extends createZodDto(
  listPendingSubmissionsQuerySchema,
) {}
