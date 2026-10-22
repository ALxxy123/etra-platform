import { z } from 'zod';

/** أقصى نافذة تقرير — يمنع استعلاماً يمسح سنوات ويعلّق القاعدة. */
const MAX_RANGE_DAYS = 366 * 3;

const rangeShape = {
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  granularity: z.enum(['day', 'week', 'month']).default('day'),
};

/** قيود المدى تُطبَّق على كل مخطط يرث الشكل، لا على الأساس وحده. */
function withRangeRules<T extends z.ZodType<{ from?: Date; to?: Date }>>(
  schema: T,
) {
  return schema
    .refine((v: z.infer<T>) => !v.from || !v.to || v.from < v.to, {
      message: 'تاريخ البداية يجب أن يسبق تاريخ النهاية',
      path: ['to'],
    })
    .refine(
      (v: z.infer<T>) =>
        !v.from ||
        !v.to ||
        (v.to.getTime() - v.from.getTime()) / 86_400_000 <= MAX_RANGE_DAYS,
      { message: 'المدى الزمني أطول من الحد المسموح', path: ['to'] },
    );
}

export const reportRangeSchema = withRangeRules(z.object(rangeShape));
export type ReportRangeQuery = z.infer<typeof reportRangeSchema>;

export const topCoursesQuerySchema = withRangeRules(
  z.object({
    ...rangeShape,
    limit: z.coerce.number().int().positive().max(50).default(10),
  }),
);
export type TopCoursesQuery = z.infer<typeof topCoursesQuerySchema>;

/**
 * تقرير رحلة التعلّم. `limit` يقصّ تفصيل المعسكرات وحده — الأرقام العلوية
 * تغطّي المدى كاملاً مهما كان عدد المعسكرات.
 */
export const learningReportQuerySchema = withRangeRules(
  z.object({
    ...rangeShape,
    limit: z.coerce.number().int().positive().max(50).default(10),
  }),
);
export type LearningReportQuery = z.infer<typeof learningReportQuerySchema>;

/**
 * ترقيم سجلّ مبيعات المرشد. لا مدى زمني هنا: `totalAmount` و`series` نطاقهما
 * مثبَّت في الخدمة (كل التاريخ، وستة أشهر)، و`rows` وحدها تُرقَّم.
 */
export const mentorEarningsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});
export type MentorEarningsQuery = z.infer<typeof mentorEarningsQuerySchema>;
