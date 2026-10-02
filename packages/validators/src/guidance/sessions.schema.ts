import { z } from 'zod';

/**
 * جلسات الباقة مع المرشد — §30 و§31 من الوثيقة، وAC-08.
 *
 * - الحجز يحجز وحدة من رصيد `mentor.sessions.total` في معاملته؛ الاكتمال أو غياب
 *   الطالب يستهلكها، والإلغاء في وقته أو غياب المرشد يحرّرها.
 * - الجلسة ليست محاضرة: الطالب يكتب ما يريد مناقشته، والمرشد يسجّل بعدها ملخّصاً
 *   وخطوات تالية يراها الطالب، وملاحظات تشغيلية لا يراها.
 */

export const GUIDANCE_SESSION_MINUTES = [30, 45, 60] as const;
export type GuidanceSessionMinutes = (typeof GUIDANCE_SESSION_MINUTES)[number];

export const GUIDANCE_SESSION_PURPOSES = ['DIAGNOSIS', 'FOLLOW_UP'] as const;
export type GuidanceSessionPurpose = (typeof GUIDANCE_SESSION_PURPOSES)[number];

export const GUIDANCE_SESSION_PURPOSE_LABELS: Record<GuidanceSessionPurpose, string> = {
  DIAGNOSIS: 'جلسة التشخيص',
  FOLLOW_UP: 'جلسة متابعة',
};

export const GUIDANCE_SESSION_STATUSES = [
  'BOOKED',
  'COMPLETED',
  'CANCELLED',
  'LATE_CANCELLED',
  'CANCELLED_BY_STAFF',
  'STUDENT_NO_SHOW',
  'MENTOR_NO_SHOW',
] as const;
export type GuidanceSessionStatus = (typeof GUIDANCE_SESSION_STATUSES)[number];

export const GUIDANCE_SESSION_STATUS_LABELS: Record<GuidanceSessionStatus, string> = {
  BOOKED: 'محجوزة',
  COMPLETED: 'اكتملت',
  CANCELLED: 'أُلغيت في وقتها',
  LATE_CANCELLED: 'أُلغيت متأخرة',
  CANCELLED_BY_STAFF: 'ألغاها الفريق',
  STUDENT_NO_SHOW: 'لم يحضر الطالب',
  MENTOR_NO_SHOW: 'لم يحضر المرشد',
};

/** ما يفعله كل مآل برصيد الجلسة — مصدر واحد للخادم والواجهة. */
export const GUIDANCE_SESSION_CREDIT: Record<Exclude<GuidanceSessionStatus, 'BOOKED'>, 'CONSUME' | 'RELEASE'> = {
  COMPLETED: 'CONSUME',
  STUDENT_NO_SHOW: 'CONSUME',
  LATE_CANCELLED: 'CONSUME',
  CANCELLED: 'RELEASE',
  CANCELLED_BY_STAFF: 'RELEASE',
  MENTOR_NO_SHOW: 'RELEASE',
};

export const createGuidanceMentorSlotsSchema = z.object({
  /** بدايات المواعيد بصيغة ISO (UTC أو بإزاحة). */
  startsAt: z.array(z.string().datetime({ offset: true })).min(1).max(40),
  minutes: z.union([z.literal(30), z.literal(45), z.literal(60)]),
  meetingUrl: z.string().trim().url().max(500),
});
export type CreateGuidanceMentorSlotsInput = z.infer<typeof createGuidanceMentorSlotsSchema>;

export const bookGuidanceSessionSchema = z.object({
  slotId: z.string().uuid(),
  /** ما يريد الطالب مناقشته — يقرؤه المرشد قبل الجلسة. */
  agenda: z.string().trim().min(10, 'اكتب ما تريد مناقشته في جملة على الأقل').max(1000),
});
export type BookGuidanceSessionInput = z.infer<typeof bookGuidanceSessionSchema>;

export const rescheduleGuidanceSessionSchema = z.object({
  slotId: z.string().uuid(),
});
export type RescheduleGuidanceSessionInput = z.infer<typeof rescheduleGuidanceSessionSchema>;

const internalNotes = z.string().trim().max(2000).optional();

/** نتيجة الجلسة كما يسجّلها المرشد بعد بدئها. غياب المرشد يسجّله الأدمن وحده. */
export const recordGuidanceSessionOutcomeSchema = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('COMPLETED'),
    /** يراه الطالب: ما نوقش وما تقرّر. */
    summary: z.string().trim().min(20, 'اكتب ملخّصاً يفهمه الطالب').max(2000),
    /** يراه الطالب: ما يفعله قبل الجلسة التالية. */
    nextSteps: z.string().trim().min(5, 'اكتب الخطوة التالية').max(1000),
    internalNotes,
  }),
  z.object({
    outcome: z.literal('STUDENT_NO_SHOW'),
    internalNotes,
  }),
]);
export type RecordGuidanceSessionOutcomeInput = z.infer<typeof recordGuidanceSessionOutcomeSchema>;
