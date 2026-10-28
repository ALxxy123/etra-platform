import { z } from 'zod';

/**
 * التقييم الذكي في «إرشاد إترا» (§05، §06، §15 من الوثيقة).
 *
 * بنك أسئلة مرتبط بالمهارات بثلاثة أنواع:
 * - KNOWLEDGE: معرفة — خيار صحيح واحد.
 * - SCENARIO: سيناريو قرار — لكل خيار درجة ٠..١ (قياس التطبيق لا الحفظ).
 * - EXPLORATION: استكشاف لمسار «لا أعرف» — كل خيار يرجّح مسارات بأوزان.
 *
 * الأسئلة المتكافئة تتشارك `variantGroup`، فالإعادة تختار نسخة لم يرها الطالب.
 * ما يحكم الصحة (الخيار الصحيح، الدرجات، الأوزان) لا يغادر الخادم أبداً.
 */

export const GUIDANCE_QUESTION_KINDS = ['KNOWLEDGE', 'SCENARIO', 'EXPLORATION'] as const;
export type GuidanceQuestionKind = (typeof GUIDANCE_QUESTION_KINDS)[number];

export const GUIDANCE_ATTEMPT_STATUSES = ['IN_PROGRESS', 'COMPLETED', 'ABANDONED'] as const;
export type GuidanceAttemptStatus = (typeof GUIDANCE_ATTEMPT_STATUSES)[number];

/** EXPLORATION ⇒ اختيار المسار ⇒ SKILLS. من اختار مساراً يبدأ من SKILLS مباشرة. */
export const GUIDANCE_ATTEMPT_STAGES = ['EXPLORATION', 'SKILLS'] as const;
export type GuidanceAttemptStage = (typeof GUIDANCE_ATTEMPT_STAGES)[number];

export const GUIDANCE_BACKGROUNDS = [
  'STUDENT',
  'GRADUATE',
  'TECH_EMPLOYEE',
  'NON_TECH_EMPLOYEE',
  'CAREER_SWITCHER',
  'OTHER',
] as const;
export type GuidanceBackground = (typeof GUIDANCE_BACKGROUNDS)[number];

export const GUIDANCE_BACKGROUND_LABELS: Record<GuidanceBackground, string> = {
  STUDENT: 'طالب جامعي',
  GRADUATE: 'خرّيج يبحث عن بداية',
  TECH_EMPLOYEE: 'أعمل في مجال تقني',
  NON_TECH_EMPLOYEE: 'أعمل في مجال غير تقني',
  CAREER_SWITCHER: 'أنتقل من مجال آخر',
  OTHER: 'أخرى',
};

/** ثقة القياس لكل مهارة — «غير مقاس» حالة مستقلة لا درجة صفر. */
export const GUIDANCE_SKILL_CONFIDENCES = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type GuidanceSkillConfidence = (typeof GUIDANCE_SKILL_CONFIDENCES)[number];

const optionKey = z
  .string()
  .trim()
  .regex(/^[a-z0-9_-]{1,20}$/, 'مفتاح الخيار: حروف إنجليزية صغيرة وأرقام فقط');
const optionText = z.string().trim().min(1).max(400);
const prompt = z.string().trim().min(10).max(2000);
const variantGroup = z
  .string()
  .trim()
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/, 'مجموعة التكافؤ: حروف إنجليزية صغيرة وأرقام وشرطات')
  .max(80);
const difficulty = z.number().int().min(1).max(5);

function uniqueKeys(options: { key: string }[]) {
  return new Set(options.map((o) => o.key)).size === options.length;
}

const knowledgeQuestion = z.object({
  kind: z.literal('KNOWLEDGE'),
  skillId: z.string().uuid(),
  difficulty,
  variantGroup,
  prompt,
  options: z
    .array(z.object({ key: optionKey, text: optionText, correct: z.boolean() }))
    .min(2)
    .max(6)
    .refine(uniqueKeys, 'مفاتيح الخيارات مكرّرة')
    .refine((o) => o.filter((x) => x.correct).length === 1, 'سؤال المعرفة له خيار صحيح واحد بالضبط'),
});

const scenarioQuestion = z.object({
  kind: z.literal('SCENARIO'),
  skillId: z.string().uuid(),
  difficulty,
  variantGroup,
  prompt,
  options: z
    .array(z.object({ key: optionKey, text: optionText, score: z.number().min(0).max(1) }))
    .min(2)
    .max(6)
    .refine(uniqueKeys, 'مفاتيح الخيارات مكرّرة')
    .refine((o) => o.some((x) => x.score === 1), 'سيناريو القرار يحتاج خياراً بدرجة كاملة (١)'),
});

const explorationQuestion = z.object({
  kind: z.literal('EXPLORATION'),
  variantGroup,
  prompt,
  options: z
    .array(
      z.object({
        key: optionKey,
        text: optionText,
        /** slug المسار ⇒ وزن الترجيح (٠..٣). */
        trackWeights: z.record(z.string().min(2).max(80), z.number().min(0).max(3)),
      }),
    )
    .min(2)
    .max(6)
    .refine(uniqueKeys, 'مفاتيح الخيارات مكرّرة'),
});

export const guidanceQuestionSchema = z.discriminatedUnion('kind', [
  knowledgeQuestion,
  scenarioQuestion,
  explorationQuestion,
]);
export type GuidanceQuestionInput = z.infer<typeof guidanceQuestionSchema>;

/** Track authors prepare skill assessments for their version; cross-track
 * exploration remains an administrator-owned shared bank. */
export const guidanceScopedQuestionSchema = z.discriminatedUnion('kind', [knowledgeQuestion, scenarioQuestion]);
export type GuidanceScopedQuestionInput = z.infer<typeof guidanceScopedQuestionSchema>;

// ─────────────────────────────── محاولة الطالب ───────────────────────────────

export const startGuidanceAssessmentSchema = z.object({
  goal: z.string().trim().min(10, 'صف هدفك بجملة واحدة على الأقل').max(1000),
  background: z.enum(GUIDANCE_BACKGROUNDS),
  /** الساعات المتاحة أسبوعياً — تحدّد نطاق المدة في التقرير. */
  weeklyHours: z.number().int().min(1).max(60),
  targetRole: z.string().trim().max(160).optional(),
  /** slug مسار منشور، أو غيابه = «لا أعرف» فيبدأ بأسئلة الاستكشاف. */
  trackSlug: z.string().trim().min(2).max(80).optional(),
});
export type StartGuidanceAssessmentInput = z.infer<typeof startGuidanceAssessmentSchema>;

export const answerGuidanceQuestionSchema = z.object({
  questionId: z.string().uuid(),
  optionKey,
});
export type AnswerGuidanceQuestionInput = z.infer<typeof answerGuidanceQuestionSchema>;

export const chooseGuidanceTrackSchema = z.object({
  trackSlug: z.string().trim().min(2).max(80),
});
export type ChooseGuidanceTrackInput = z.infer<typeof chooseGuidanceTrackSchema>;
