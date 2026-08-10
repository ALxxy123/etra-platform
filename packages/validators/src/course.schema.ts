import { z } from 'zod';
import { COURSE_LEVEL, COURSE_STATUS } from '@etra/constants';

export const createCourseSchema = z.object({
  title: z.string().min(3).max(200),
  slug: z
    .string()
    .min(3)
    .max(200)
    .regex(/^[a-z0-9-]+$/, 'slug يجب أن يكون أحرف صغيرة وأرقام وشرطات فقط'),
  shortDescription: z.string().max(300).optional(),
  description: z.string().optional(),
  thumbnailUrl: z.string().url().optional(),
  price: z.number().nonnegative().default(0),
  isFree: z.boolean().default(false),
  level: z
    .enum([
      COURSE_LEVEL.BEGINNER,
      COURSE_LEVEL.INTERMEDIATE,
      COURSE_LEVEL.ADVANCED,
    ])
    .default(COURSE_LEVEL.BEGINNER),
  status: z
    .enum([
      COURSE_STATUS.DRAFT,
      COURSE_STATUS.PUBLISHED,
      COURSE_STATUS.ARCHIVED,
    ])
    .default(COURSE_STATUS.DRAFT),
  language: z.string().default('ar'),
  categoryId: z.string().uuid().optional(),

  // ---- المعسكر ----
  kind: z.enum(['COURSE', 'BOOTCAMP']).default('COURSE'),
  /**
   * سعر الشطب. `null` صراحةً لإزالة عرض قائم — لو اكتفينا بـ`optional` لما
   * أمكن مسحه، إذ يُقرأ الحقل الغائب «لا تغيّره».
   */
  compareAtPrice: z.number().positive().nullable().optional(),
  mentorId: z.string().uuid().nullable().optional(),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
  seats: z.number().int().positive().nullable().optional(),
  enrollmentClosesAt: z.coerce.date().nullable().optional(),
  discordUrl: z.string().url().nullable().optional(),
});
export type CreateCourseInput = z.infer<typeof createCourseSchema>;

export const updateCourseSchema = createCourseSchema.partial();
export type UpdateCourseInput = z.infer<typeof updateCourseSchema>;

export const enrollSchema = z.object({
  courseId: z.string().uuid(),
});
export type EnrollInput = z.infer<typeof enrollSchema>;

export const updateProgressSchema = z.object({
  lessonId: z.string().uuid(),
  watchedSeconds: z.number().int().nonnegative(),
  completed: z.boolean().default(false),
});
export type UpdateProgressInput = z.infer<typeof updateProgressSchema>;
