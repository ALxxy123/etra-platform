import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * تسجيل تحويل بنكي تمّ خارج البوابة.
 *
 * المرجع والتاريخ إلزامان: قيدٌ بلا ورقة بنكية تُطابَق بها لا يُدقَّق، والمرجع
 * هو ما يمنع تسجيل التحويل نفسه مرّتين (فهرس فريد في القاعدة).
 */
export const recordManualPaymentSchema = z.object({
  studentId: z.string().uuid(),
  courseId: z.string().uuid(),
  amount: z.number().positive().max(1_000_000).multipleOf(0.01),
  reference: z.string().trim().min(3).max(128),
  /** تاريخ التحويل في البنك — لا يكون في المستقبل. */
  transferredAt: z.coerce
    .date()
    .refine((date) => date.getTime() <= Date.now(), {
      message: 'تاريخ التحويل لا يكون في المستقبل',
    }),
  note: z.string().trim().max(512).optional(),
});

export class RecordManualPaymentDto extends createZodDto(
  recordManualPaymentSchema,
) {}

export const manualOptionsSchema = z.object({ kind: z.enum(['students', 'courses']), q: z.string().trim().max(100).default('') });
export class ManualOptionsDto extends createZodDto(manualOptionsSchema) {}
