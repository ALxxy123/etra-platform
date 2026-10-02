import { z } from 'zod';

/**
 * الجلسة التعريفية المجانية (١٥ دقيقة) قبل الاشتراك — §06 وقواعد §2.4 من الخطة.
 *
 * - جلسة مجانية مكتملة واحدة لكل حساب، مستقلة عن رصيد أي باقة، ولا تبدأ بها مدة.
 * - نطاقها: الهدف والتقرير المجاني والباقات فقط — لا مراجعة تقنية ولا بناء خطة.
 * - الإلغاء قبل المهلة لا يُحتسب؛ المتأخر والغياب يمنعان الحجز المجاني فترة تبريد.
 */

export const GUIDANCE_INTRO_DURATION_MINUTES = 15;

export const GUIDANCE_INTRO_STATUSES = [
  'BOOKED',
  'CANCELLED',
  'LATE_CANCELLED',
  'CANCELLED_BY_STAFF',
  'COMPLETED',
  'NO_SHOW',
] as const;
export type GuidanceIntroStatus = (typeof GUIDANCE_INTRO_STATUSES)[number];

export const GUIDANCE_INTRO_STATUS_LABELS: Record<GuidanceIntroStatus, string> = {
  BOOKED: 'محجوزة',
  CANCELLED: 'ألغيتها في وقتها',
  LATE_CANCELLED: 'ألغيت متأخرة',
  CANCELLED_BY_STAFF: 'ألغاها الفريق',
  COMPLETED: 'اكتملت',
  NO_SHOW: 'لم يحضر الطالب',
};

/** نتيجة الجلسة كما يسجّلها المضيف — للقياس والمتابعة لا للحكم على الطالب. */
export const GUIDANCE_INTRO_OUTCOMES = [
  'INTERESTED',
  'UNDECIDED',
  'NEEDS_FOUNDATION',
  'NOT_FIT',
] as const;
export type GuidanceIntroOutcome = (typeof GUIDANCE_INTRO_OUTCOMES)[number];

export const GUIDANCE_INTRO_OUTCOME_LABELS: Record<GuidanceIntroOutcome, string> = {
  INTERESTED: 'مهتم بالاشتراك',
  UNDECIDED: 'لم يقرّر بعد',
  NEEDS_FOUNDATION: 'يحتاج مساراً تأسيسياً أولاً',
  NOT_FIT: 'الإرشاد غير مناسب له الآن',
};

export const bookGuidanceIntroSchema = z.object({
  slotId: z.string().uuid(),
  /** سبب الجلسة — ما يريد الطالب مناقشته (يُسجَّل ويراه المضيف). */
  reason: z.string().trim().min(10, 'اكتب ما تريد مناقشته في جملة على الأقل').max(500),
});
export type BookGuidanceIntroInput = z.infer<typeof bookGuidanceIntroSchema>;

export const createGuidanceIntroSlotsSchema = z.object({
  /** المضيف — للأدمن وحده؛ المرشد يفتح مواعيده لنفسه. */
  hostId: z.string().uuid().optional(),
  /** بدايات المواعيد بصيغة ISO (UTC أو بإزاحة) — المدة ثابتة ١٥ دقيقة. */
  startsAt: z.array(z.string().datetime({ offset: true })).min(1).max(40),
  meetingUrl: z.string().trim().url().max(500),
});
export type CreateGuidanceIntroSlotsInput = z.infer<typeof createGuidanceIntroSlotsSchema>;

export const recordGuidanceIntroOutcomeSchema = z
  .object({
    status: z.enum(['COMPLETED', 'NO_SHOW']),
    outcome: z.enum(GUIDANCE_INTRO_OUTCOMES).optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .refine((body) => body.status === 'NO_SHOW' || body.outcome, {
    message: 'حدّد نتيجة الجلسة المكتملة',
    path: ['outcome'],
  });
export type RecordGuidanceIntroOutcomeInput = z.infer<typeof recordGuidanceIntroOutcomeSchema>;
