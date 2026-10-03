import { z } from 'zod';
import { GUIDANCE_EVIDENCE_TYPES } from './catalog.schema.js';
import { reviewGuidanceMilestoneSchema, submitGuidanceBaselineSchema } from './journey.schema.js';

/**
 * المشروع النهائي والدفاع (§20). يحدّده المرشد لكل طالب بسيناريو مختلف وRubric من
 * إصدار مساره. الباقة التي تشمل الدفاع (`project.defense`) تمرّ ببوابة تصميم ثم
 * تنفيذ ثم دفاع؛ غيرها تسليم ومراجعة ختامية. إعادة التسليم بعد الأول تُخصم من
 * `project.resubmission_cycles` (ملحق ب).
 */
export const GUIDANCE_PROJECT_STATUSES = [
  'ASSIGNED',
  'DESIGN_REVIEW',
  'DESIGN_CHANGES',
  'BUILDING',
  'REVIEW',
  'CHANGES_REQUESTED',
  'DEFENSE',
  'PASSED',
] as const;
export type GuidanceProjectStatus = (typeof GUIDANCE_PROJECT_STATUSES)[number];

export const GUIDANCE_PROJECT_STATUS_LABELS: Record<GuidanceProjectStatus, string> = {
  ASSIGNED: 'مُسنَد',
  DESIGN_REVIEW: 'التصميم قيد المراجعة',
  DESIGN_CHANGES: 'مطلوب تعديل التصميم',
  BUILDING: 'قيد التنفيذ',
  REVIEW: 'قيد المراجعة',
  CHANGES_REQUESTED: 'مطلوب تعديل',
  DEFENSE: 'بانتظار الدفاع',
  PASSED: 'اجتيز',
};

/** مفتاح رصيد دورات إعادة تسليم المشروع في دفتر الاستحقاقات. */
export const GUIDANCE_PROJECT_CYCLES_KEY = 'project.resubmission_cycles';
/** الباقة تشمل بوابتَي التصميم والدفاع. */
export const GUIDANCE_PROJECT_DEFENSE_KEY = 'project.defense';

export const assignGuidanceProjectSchema = z.object({
  title: z.string().trim().min(3).max(160),
  /** السيناريو وسياق العمل — يختلف من طالب لآخر والمهارات المقيسة واحدة. */
  brief: z.string().trim().min(20, 'اشرح السيناريو والمطلوب').max(6000),
  /** المخرجات التي تُسلَّم وتُقيَّم. */
  deliverables: z.string().trim().min(10, 'حدّد المخرجات المطلوبة').max(3000),
  rubricId: z.string().uuid(),
  evidenceTypes: z.array(z.enum(GUIDANCE_EVIDENCE_TYPES)).min(1).max(12),
  dueAt: z.string().datetime({ offset: true }).optional(),
});
export type AssignGuidanceProjectInput = z.infer<typeof assignGuidanceProjectSchema>;

export const submitGuidanceProjectSchema = submitGuidanceBaselineSchema;
export type SubmitGuidanceProjectInput = z.infer<typeof submitGuidanceProjectSchema>;

export const reviewGuidanceProjectSchema = reviewGuidanceMilestoneSchema;
export type ReviewGuidanceProjectInput = z.infer<typeof reviewGuidanceProjectSchema>;

export const GUIDANCE_DEFENSE_OUTCOMES = ['PASSED', 'REPEAT'] as const;
export type GuidanceDefenseOutcome = (typeof GUIDANCE_DEFENSE_OUTCOMES)[number];

/** نتيجة الدفاع: دليل الفهم وما دار في المناقشة، في جلسة مكتملة من جلسات الباقة. */
export const recordGuidanceDefenseSchema = z.object({
  sessionId: z.string().uuid(),
  outcome: z.enum(GUIDANCE_DEFENSE_OUTCOMES),
  notes: z.string().trim().min(20, 'سجّل دليل الفهم ونتيجة المناقشة').max(3000),
});
export type RecordGuidanceDefenseInput = z.infer<typeof recordGuidanceDefenseSchema>;

export const grantGuidanceProjectCycleSchema = z.object({
  reason: z.string().trim().min(10, 'اكتب سبب منح الدورة الإضافية').max(1000),
});
export type GrantGuidanceProjectCycleInput = z.infer<typeof grantGuidanceProjectCycleSchema>;
