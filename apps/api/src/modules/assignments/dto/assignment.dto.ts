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

/** سببٌ مكتوب لتعديل تقييم أو إعادة فتح — يُحفظ في السجلّ (قيد CHECK يطابقه). */
const auditReason = z.string().trim().min(5, 'اكتب سبباً واضحاً (٥ أحرف على الأقل)').max(1_000);

export const reviewSubmissionSchema = z.object({
  certificatePassed: z.boolean().optional(),
  score: z.number().int().min(0).max(1000),
  feedback: z.string().max(5_000).optional(),
  status: z.enum(['REVIEWED', 'GRADED', 'RETURNED']).default('GRADED'),
  /**
   * نسخة الصفّ التي بُني عليها التقييم (`version`). اختيارية للتوافق مع
   * عملاء قدامى؛ الواجهة ترسلها دائماً، فتقييمٌ على نسخة تغيّرت يُرفض بـ409.
   */
  expectedVersion: z.number().int().min(0).optional(),
  /** إلزامي عند تعديل تقييمٍ قائم — يُفحص في الخدمة لأنه يتبع حالة الصفّ. */
  reason: auditReason.optional(),
  /** إقرار الأدمن بأن للطالب شهادة صادرة لن تُمسّ (المرشد لا يملكه). */
  acknowledgeIssuedCertificate: z.boolean().optional(),
});

/** «إعادة فتح التسليم» لطالبٍ واحد بعد تقييمه. */
export const reopenSubmissionSchema = z.object({
  reason: auditReason,
  instructions: z.string().trim().max(5_000).optional(),
  /** موعد استثنائي لهذا الطالب وحده — لا يمسّ موعد المهمة العام. */
  resubmitDueAt: z.string().datetime().nullable().optional(),
  expectedVersion: z.number().int().min(0),
  acknowledgeIssuedCertificate: z.boolean().optional(),
});

/** معاينة أثر عملية على الشهادة قبل تأكيدها — لا تكتب شيئاً. */
export const submissionImpactSchema = z.object({
  action: z.enum(['REVIEW', 'REOPEN']),
  /** للتقييم وحده: الحالة المقترحة وقرار الاجتياز. */
  status: z.enum(['REVIEWED', 'GRADED', 'RETURNED']).optional(),
  certificatePassed: z.boolean().optional(),
});

const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'التاريخ بصيغة YYYY-MM-DD');

export const REVIEW_TABS = ['ALL', 'PENDING', 'REVIEWED', 'GRADED', 'RETURNED'] as const;

/**
 * قائمة مركز التسليمات — كل التصفية والبحث والترقيم في الخادم.
 * الأيام بتوقيت الرياض (`submittedFrom` يشمل يومه، و`submittedTo` كذلك).
 */
export const listReviewSubmissionsQuerySchema = z.object({
  tab: z.enum(REVIEW_TABS).default('ALL'),
  q: z.string().trim().max(100).optional(),
  courseId: z.string().uuid().optional(),
  assignmentId: z.string().uuid().optional(),
  kind: z.enum(['HOMEWORK', 'PROJECT']).optional(),
  decision: z.enum(['PASSED', 'NOT_PASSED', 'UNDECIDED']).optional(),
  submittedFrom: isoDay.optional(),
  submittedTo: isoDay.optional(),
  reviewedFrom: isoDay.optional(),
  reviewedTo: isoDay.optional(),
  sort: z.enum(['recent', 'oldest']).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(50).default(20),
});
export type ListReviewSubmissionsQuery = z.infer<typeof listReviewSubmissionsQuerySchema>;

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
export class ReopenSubmissionDto extends createZodDto(reopenSubmissionSchema) {}
export class SubmissionImpactDto extends createZodDto(submissionImpactSchema) {}
export class ListReviewSubmissionsDto extends createZodDto(
  listReviewSubmissionsQuerySchema,
) {}
export class ListPendingSubmissionsDto extends createZodDto(
  listPendingSubmissionsQuerySchema,
) {}
