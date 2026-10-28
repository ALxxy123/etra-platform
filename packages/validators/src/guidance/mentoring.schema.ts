import { z } from "zod";
import { partialPatch } from "../patch.js";
import { GUIDANCE_TRACK_FAMILIES } from "./catalog.schema.js";

/**
 * مرشدو الإرشاد والمطابقة — §29 من الوثيقة.
 *
 * - المرشد في الإرشاد ملف مستقل عن مرشدي المعسكرات: المجالات والمسارات المؤهَّل
 *   لها وسعته من الاشتراكات القائمة.
 * - المطابقة شروط أهلية إلزامية ثم ترتيب بأوزان. تُعرض **أسباب** الترشيح، لا نسبة
 *   «توافق» توهم بدقة علمية؛ وما لا تملك المنصة بيانات عنه يُذكر «غير مقاس».
 * - التعيين بقرار الأدمن وسببه مسجّل.
 */

export const GUIDANCE_MENTOR_STATUSES = [
  "ACTIVE",
  "PAUSED",
  "RETIRED",
] as const;
export type GuidanceMentorStatus = (typeof GUIDANCE_MENTOR_STATUSES)[number];

export const GUIDANCE_MENTOR_STATUS_LABELS: Record<
  GuidanceMentorStatus,
  string
> = {
  ACTIVE: "يستقبل طلاباً",
  PAUSED: "موقوف عن الاستقبال",
  RETIRED: "خارج الإرشاد",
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

const reason = z
  .string()
  .trim()
  .min(10, "اكتب السبب في جملة على الأقل")
  .max(500);

export const GUIDANCE_LANGUAGES = ["ar", "en"] as const;
export const GUIDANCE_LANGUAGE_LABELS = {
  ar: "العربية",
  en: "الإنجليزية",
} as const;
const levelKey = z.string().trim().min(1).max(80);

/** إقرار تشغيلي يراجعه المشرف؛ لا نستنتج الأهلية من النبذة أو الدور. */
export const guidanceMentorEligibilitySchema = z
  .object({
    languages: z
      .array(z.enum(GUIDANCE_LANGUAGES))
      .min(1, "حدّد لغة الإرشاد المؤكدة")
      .max(2),
    tracks: z
      .array(
        z
          .object({
            trackId: z.string().uuid(),
            levelKeys: z
              .array(levelKey)
              .min(1, "حدّد مستويات المسار التي أُهل لها المرشد")
              .max(30),
          })
          .strict(),
      )
      .min(1, "وثّق أهلية مسار واحد على الأقل")
      .max(50),
    weeklyMinutes: z
      .number()
      .int()
      .min(1, "وثّق وقتاً أسبوعياً متاحاً")
      .max(10080),
    availableUntil: z.string().datetime({ offset: true }),
    verificationNote: reason,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      new Set(value.languages).size !== value.languages.length ||
      new Set(value.tracks.map((t) => t.trackId)).size !==
        value.tracks.length ||
      value.tracks.some((t) => new Set(t.levelKeys).size !== t.levelKeys.length)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "لغات أو مسارات أو مستويات الأهلية مكررة",
      });
    }
  });
export type GuidanceMentorEligibility = z.infer<
  typeof guidanceMentorEligibilitySchema
>;

/** متطلبات الطالب يؤكدها المشرف معه قبل اعتماد المطابقة. */
export const guidanceMatchingRequirementsSchema = z
  .object({
    language: z.enum(GUIDANCE_LANGUAGES),
    levelKey,
  })
  .strict();
export type GuidanceMatchingRequirements = z.infer<
  typeof guidanceMatchingRequirementsSchema
>;

export const createGuidanceMentorSchema = z.object({
  userId: z.string().uuid(),
  families: z
    .array(z.enum(GUIDANCE_TRACK_FAMILIES))
    .min(0)
    .max(GUIDANCE_TRACK_FAMILIES.length),
  trackIds: z.array(z.string().uuid()).max(50).default([]),
  /** Per-track limits supplement the total cap; null uses only the total cap. */
  trackCapacities: z.array(z.object({
    trackId: z.string().uuid(),
    maxActive: z.number().int().min(1).max(60).nullable(),
  }).strict()).max(50).optional().superRefine((rows, ctx) => {
    if (rows && new Set(rows.map((row) => row.trackId)).size !== rows.length)
      ctx.addIssue({ code: 'custom', message: 'سعة المسار مكررة' });
  }),
  maxActive: z.number().int().min(1).max(60),
  bio: z.string().trim().max(600).optional(),
  eligibility: guidanceMentorEligibilitySchema.nullable().optional(),
});
export type CreateGuidanceMentorInput = z.infer<
  typeof createGuidanceMentorSchema
>;

export const updateGuidanceMentorSchema = partialPatch(
  createGuidanceMentorSchema.omit({ userId: true }),
).extend({ status: z.enum(GUIDANCE_MENTOR_STATUSES).optional() });
export type UpdateGuidanceMentorInput = z.infer<
  typeof updateGuidanceMentorSchema
>;

/** تعيين مرشد لاشتراك — أول تعيين أو تغيير، والسبب إلزامي في الحالين. */
export const assignGuidanceMentorSchema = z.object({
  mentorId: z.string().uuid(),
  /**
   * المرشد المعيَّن كما رآه الأدمن (`null` = لا أحد). إن تغيّر قبل الحفظ يُرفض الطلب
   * بدل أن يتحوّل تعيينٌ أولُ متزامن إلى «تغيير مرشد» صامت.
   */
  replaceMentorId: z.string().uuid().nullable().default(null),
  reason,
  requirements: guidanceMatchingRequirementsSchema,
});
export type AssignGuidanceMentorInput = z.infer<
  typeof assignGuidanceMentorSchema
>;
