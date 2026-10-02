import { z } from 'zod';
import { GUIDANCE_TRACK_FAMILIES } from './catalog.schema.js';

/**
 * مرشدو الإرشاد والمطابقة — §29 من الوثيقة.
 *
 * - المرشد في الإرشاد ملف مستقل عن مرشدي المعسكرات: المجالات والمسارات المؤهَّل
 *   لها وسعته من الاشتراكات القائمة.
 * - المطابقة شروط أهلية إلزامية ثم ترتيب بأوزان. تُعرض **أسباب** الترشيح، لا نسبة
 *   «توافق» توهم بدقة علمية؛ وما لا تملك المنصة بيانات عنه يُذكر «غير مقاس».
 * - التعيين بقرار الأدمن وسببه مسجّل.
 */

export const GUIDANCE_MENTOR_STATUSES = ['ACTIVE', 'PAUSED', 'RETIRED'] as const;
export type GuidanceMentorStatus = (typeof GUIDANCE_MENTOR_STATUSES)[number];

export const GUIDANCE_MENTOR_STATUS_LABELS: Record<GuidanceMentorStatus, string> = {
  ACTIVE: 'يستقبل طلاباً',
  PAUSED: 'موقوف عن الاستقبال',
  RETIRED: 'خارج الإرشاد',
};

/**
 * الأوزان المبدئية للترتيب (§29) — فرضية تشغيلية تُراجع بنتائج الـPilot. معيار بلا
 * بيانات بعد لا يُحتسب ولا يُختلق؛ يظهر «غير مقاس».
 */
export const GUIDANCE_MATCH_WEIGHTS = {
  field: 25,
  specialization: 20,
  goal: 15,
  level: 10,
  availability: 10,
  capacity: 10,
  quality: 10,
} as const;

const reason = z.string().trim().min(10, 'اكتب السبب في جملة على الأقل').max(500);

export const createGuidanceMentorSchema = z.object({
  userId: z.string().uuid(),
  families: z.array(z.enum(GUIDANCE_TRACK_FAMILIES)).min(1, 'اختر مجالاً واحداً على الأقل').max(GUIDANCE_TRACK_FAMILIES.length),
  trackIds: z.array(z.string().uuid()).max(50).default([]),
  maxActive: z.number().int().min(1).max(60),
  bio: z.string().trim().max(600).optional(),
});
export type CreateGuidanceMentorInput = z.infer<typeof createGuidanceMentorSchema>;

export const updateGuidanceMentorSchema = createGuidanceMentorSchema
  .omit({ userId: true })
  .partial()
  .extend({ status: z.enum(GUIDANCE_MENTOR_STATUSES).optional() });
export type UpdateGuidanceMentorInput = z.infer<typeof updateGuidanceMentorSchema>;

/** تعيين مرشد لاشتراك — أول تعيين أو تغيير، والسبب إلزامي في الحالين. */
export const assignGuidanceMentorSchema = z.object({
  mentorId: z.string().uuid(),
  /**
   * المرشد المعيَّن كما رآه الأدمن (`null` = لا أحد). إن تغيّر قبل الحفظ يُرفض الطلب
   * بدل أن يتحوّل تعيينٌ أولُ متزامن إلى «تغيير مرشد» صامت.
   */
  replaceMentorId: z.string().uuid().nullable().default(null),
  reason,
});
export type AssignGuidanceMentorInput = z.infer<typeof assignGuidanceMentorSchema>;
