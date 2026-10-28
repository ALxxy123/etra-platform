import { z } from 'zod';
import { partialPatch } from '../patch.js';

/**
 * كتالوج «إرشاد إترا»: المسارات وإصداراتها ومحتوى كل إصدار.
 *
 * القوائم هنا مصدر واحد للواجهة والخادم، ويحرس تطابقها مع `schema.prisma`
 * اختبار `guidance-enums.spec.ts` في الخادم.
 *
 * ### لماذا «مستند محتوى» واحد لكل إصدار؟
 *
 * الإصدار يُحرَّر كاملاً ثم يُراجَع ثم يُنشر — لا يُعدَّل بنداً بنداً وهو منشور.
 * فالمحتوى (المستويات، المهارات، المتطلبات، الـRubrics، المراحل، التحديات)
 * يُرسل مستنداً واحداً يُتحقَّق منه مرة ويُستبدل في معاملة واحدة. الروابط بين
 * عناصره بمفاتيح نصّية (`key`) داخل المستند لا بمعرّفات القاعدة، فالمستند نفسه
 * يصلح للنسخ إلى إصدار جديد بلا ترجمة معرّفات.
 */

export const GUIDANCE_CONTENT_STATUSES = [
  'DRAFT',
  'IN_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'PUBLISHED',
  'DEPRECATED',
] as const;
export type GuidanceContentStatus = (typeof GUIDANCE_CONTENT_STATUSES)[number];

export const GUIDANCE_TRACK_FAMILIES = [
  'AI',
  'DATA_ANALYTICS',
  'UX_UI',
  'PROGRAMMING',
  'NETWORKS',
  'CLOUD_INFRA',
  'CYBERSECURITY',
] as const;
export type GuidanceTrackFamily = (typeof GUIDANCE_TRACK_FAMILIES)[number];

export const GUIDANCE_TRACK_FAMILY_LABELS: Record<GuidanceTrackFamily, string> = {
  AI: 'الذكاء الاصطناعي',
  DATA_ANALYTICS: 'تحليل البيانات',
  UX_UI: 'تصميم تجربة وواجهة المستخدم',
  PROGRAMMING: 'البرمجة',
  NETWORKS: 'الشبكات',
  CLOUD_INFRA: 'البنية التحتية والسحابة',
  CYBERSECURITY: 'الأمن السيبراني',
};

/** أنواع الأدلة المقبولة (§18 من الوثيقة). */
export const GUIDANCE_EVIDENCE_TYPES = [
  'CODE',
  'GIT_COMMIT',
  'FILE',
  'NOTEBOOK',
  'DATASET',
  'DASHBOARD',
  'DESIGN',
  'NETWORK_CONFIG',
  'ARCHITECTURE_DOC',
  'LAB_RESULT',
  'DEMO_RECORDING',
  'DEMO_LINK',
] as const;
export type GuidanceEvidenceType = (typeof GUIDANCE_EVIDENCE_TYPES)[number];

/** مقياس المهارة (§07): ١ معرفة أولية … ٥ أداء متقدم مثبت. «غير مقاس» حالة مستقلة لا صفر. */
export const GUIDANCE_SKILL_LEVEL_MIN = 1;
export const GUIDANCE_SKILL_LEVEL_MAX = 5;

const slug = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'حروف إنجليزية صغيرة وأرقام وشرطات فقط');
const key = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[a-zA-Z0-9_-]+$/, 'مفتاح داخلي: حروف إنجليزية وأرقام و_ و- فقط');
const title = z.string().trim().min(2).max(160);
const text = (max: number) => z.string().trim().max(max);
const textBetween = (min: number, max: number) => z.string().trim().min(min).max(max);
const skillLevel = z
  .number()
  .int()
  .min(GUIDANCE_SKILL_LEVEL_MIN)
  .max(GUIDANCE_SKILL_LEVEL_MAX);
const evidenceTypes = z.array(z.enum(GUIDANCE_EVIDENCE_TYPES)).min(1).max(12);

// ─────────────────────────────── المسار والمهارة ───────────────────────────────

export const createGuidanceDomainSchema = z.object({
  slug,
  name: title,
  description: text(1000).optional(),
});
export const updateGuidanceDomainSchema = partialPatch(createGuidanceDomainSchema.omit({ slug: true }))
  .refine((body) => Object.keys(body).length > 0, { message: 'لا توجد حقول للتحديث' });
export type CreateGuidanceDomainInput = z.infer<typeof createGuidanceDomainSchema>;
export type UpdateGuidanceDomainInput = z.infer<typeof updateGuidanceDomainSchema>;

export const createGuidanceTrackSchema = z.object({
  slug,
  title,
  family: z.enum(GUIDANCE_TRACK_FAMILIES),
  domainId: z.string().uuid().nullable().optional(),
  summary: text(600).optional(),
});
export type CreateGuidanceTrackInput = z.infer<typeof createGuidanceTrackSchema>;

export const updateGuidanceTrackSchema = partialPatch(createGuidanceTrackSchema.omit({ slug: true }))
  .refine((body) => Object.keys(body).length > 0, { message: 'لا توجد حقول للتحديث' });
export type UpdateGuidanceTrackInput = z.infer<typeof updateGuidanceTrackSchema>;

export const createGuidanceSkillSchema = z.object({
  slug,
  name: title,
  description: text(1000).optional(),
});
export type CreateGuidanceSkillInput = z.infer<typeof createGuidanceSkillSchema>;

export const updateGuidanceSkillSchema = partialPatch(createGuidanceSkillSchema.omit({ slug: true }))
  .refine((body) => Object.keys(body).length > 0, { message: 'لا توجد حقول للتحديث' });
export type UpdateGuidanceSkillInput = z.infer<typeof updateGuidanceSkillSchema>;

/** سبب إلزامي لكل فعل إداري مؤثّر (حذف، طلب تعديل، إيقاف). */
export const guidanceReasonSchema = z.object({
  reason: z.string().trim().min(3, 'اكتب سبباً واضحاً').max(500),
});
export type GuidanceReasonInput = z.infer<typeof guidanceReasonSchema>;

// ─────────────────────────────── مستند محتوى الإصدار ───────────────────────────────

export const guidanceLevelSchema = z.object({
  key,
  title,
  description: text(1000).optional(),
});

export const guidanceTrackSkillSchema = z.object({
  skillId: z.string().uuid(),
  /** المستوى الذي تُستهدف فيه المهارة داخل المسار — اختياري. */
  levelKey: key.optional(),
  targetLevel: skillLevel,
});

export const guidancePrerequisiteSchema = z.object({
  skillId: z.string().uuid(),
  requiresSkillId: z.string().uuid(),
});

export const guidanceRubricCriterionSchema = z.object({
  title,
  description: text(1000).optional(),
  /** نسبة مئوية صحيحة؛ مجموع المعايير في الـRubric الواحد = ١٠٠. */
  weight: z.number().int().min(1).max(100),
  /** المعيار الحرج إلزامي للنجاح مهما بلغ المجموع. */
  isCritical: z.boolean().default(false),
});

export const guidanceRubricSchema = z.object({
  key,
  title,
  /** حدّ النجاح من ١٠٠ (مثال الوثيقة: ٧٠). */
  passingScore: z.number().int().min(1).max(100),
  criteria: z.array(guidanceRubricCriterionSchema).min(1).max(20),
});

export const guidanceResourceSchema = z.object({
  title: z.string().trim().min(1).max(160),
  url: z.string().trim().url().max(500),
});

export const guidanceChallengeSchema = z.object({
  key,
  title,
  prompt: textBetween(10, 4000),
  evidenceTypes,
  rubricKey: key.optional(),
  /** التحدي الأساسي (Baseline) — يؤكّد مستوى البداية بعد التشخيص. */
  isBaseline: z.boolean().default(false),
});

/** المرحلة (§16): المشكلة ← المفهوم ← العرض ← الممارسة ← التحدي ← التحقق. */
export const guidanceMilestoneSchema = z.object({
  key,
  levelKey: key.optional(),
  title,
  problem: textBetween(10, 2000),
  expectedOutput: textBetween(5, 2000),
  concept: text(8000).optional(),
  demo: text(8000).optional(),
  practice: text(8000).optional(),
  acceptanceCriteria: textBetween(5, 2000),
  /** خبرة المرشد (§19): سياق ← قرار ← سبب ← نتيجة. تُراجع قبل النشر. */
  mentorInsight: text(3000).optional(),
  estimatedHours: z.number().int().min(1).max(200),
  evidenceTypes,
  rubricKey: key.optional(),
  isRequired: z.boolean().default(true),
  /** المهارات التي تطوّرها المرحلة — من مهارات الإصدار نفسه. */
  skillIds: z.array(z.string().uuid()).max(20).default([]),
  resources: z.array(guidanceResourceSchema).max(20).default([]),
  challenges: z.array(guidanceChallengeSchema).max(10).default([]),
});

export const guidanceVersionContentSchema = z.object({
  changeNote: text(1000).optional(),
  /**
   * متطلبات البدء (الجهاز، الأدوات، المعرفة السابقة) — تظهر في التقرير المجاني
   * قبل الشراء (§06)، فمن لا تتوفر لديه يعرف قبل أن يدفع.
   */
  requirements: z.array(z.string().trim().min(2).max(200)).max(15).default([]),
  levels: z.array(guidanceLevelSchema).max(10).default([]),
  skills: z.array(guidanceTrackSkillSchema).max(80).default([]),
  prerequisites: z.array(guidancePrerequisiteSchema).max(200).default([]),
  rubrics: z.array(guidanceRubricSchema).max(20).default([]),
  milestones: z.array(guidanceMilestoneSchema).max(60).default([]),
});
export type GuidanceVersionContent = z.infer<typeof guidanceVersionContentSchema>;
export type GuidanceVersionContentInput = z.input<typeof guidanceVersionContentSchema>;

// ─────────────────────────────── انتقال الحالة ───────────────────────────────

export const GUIDANCE_VERSION_ACTIONS = [
  'SUBMIT',
  'REQUEST_CHANGES',
  'APPROVE',
  'PUBLISH',
  'DEPRECATE',
] as const;
export type GuidanceVersionAction = (typeof GUIDANCE_VERSION_ACTIONS)[number];

export const guidanceVersionTransitionSchema = z.object({
  action: z.enum(GUIDANCE_VERSION_ACTIONS),
  reason: z.string().trim().max(500).optional(),
});
export type GuidanceVersionTransitionInput = z.infer<typeof guidanceVersionTransitionSchema>;
