import { z } from 'zod';
import { GUIDANCE_EVIDENCE_TYPES } from './catalog.schema.js';

// Runtime URL exists in supported browsers and Node; this shared package intentionally has no DOM lib.
declare const URL: { new(value: string): { protocol: string; username: string; password: string; hostname: string } };

/**
 * التحدي الأساسي واعتماد الخطة — §05 (الخطوات ٦–٨)، §15–§18 من الوثيقة، وAC-03/05/06.
 *
 * - التسليم دليل ثابت: رابط بنوعه أو ملف مرفوع، ومع الكود معرّف commit ثابت (§18: «لا يمكن
 *   لرابط مستودع متغير وحده أن يثبت نسخة العمل»). لا يُعدَّل بعد الإرسال.
 * - المراجعة بمعايير الـRubric على سلّم ٠–٤؛ التحدي الأساسي يقيس ولا يُرسِب: نتيجته
 *   مستوى البداية.
 * - الخطة من قالب إصدار المسار الذي اشترى عليه الطالب؛ يراها قبل اعتمادها، واعتمادها
 *   يبدأ مدة الباقة. التعديل إصدار جديد بسبب، بلا التزامات إضافية.
 */

// ─────────────────────────────── الأدلة ───────────────────────────────

/**
 * رابط دليل: https وحده، وبلا مضيف محلي أو عنوان IP — الخادم لا يجلب الروابط،
 * لكن الرابط يُعرض للفريق ويُفتح، فلا يكون بوابة لشبكة داخلية.
 */
export const guidanceEvidenceUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .url('رابط غير صالح')
  .refine((value) => {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password) return false;
      const host = url.hostname.toLowerCase();
      if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.')) return false;
      // IPv4 حرفي أو IPv6 بين أقواس.
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')) return false;
      return true;
    } catch {
      return false;
    }
  }, 'استعمل رابط https عاماً (لا عنوان IP ولا رابط داخلي)');

/** أنواع تثبت نسخة من الكود فتشترط commit ثابتاً. */
export const GUIDANCE_COMMIT_EVIDENCE = ['CODE', 'GIT_COMMIT'] as const;

/** أنواع لا يثبتها ملف مرفوع: الكود يثبته commit، والعرض الحي رابط. */
export const GUIDANCE_LINK_ONLY_EVIDENCE = ['CODE', 'GIT_COMMIT', 'DEMO_LINK'] as const;

/**
 * ملف الدليل المرفوع (§18): يُحفظ خاصاً مع الاشتراك، ونوعه يُقرأ من محتواه لا من ادّعاء
 * المتصفح. PDF وصور فقط — لا ملف يُنفَّذ ولا أرشيف يُفتح عند المراجع.
 */
export const GUIDANCE_EVIDENCE_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const GUIDANCE_EVIDENCE_FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'] as const;
export type GuidanceEvidenceFileType = (typeof GUIDANCE_EVIDENCE_FILE_TYPES)[number];
/** ملفات رُفعت ولم تدخل تسليماً بعد — سقفها في الاشتراك الواحد. */
export const GUIDANCE_EVIDENCE_DRAFT_FILES_MAX = 10;

export const guidanceEvidenceItemSchema = z
  .object({
    type: z.enum(GUIDANCE_EVIDENCE_TYPES),
    /** رابط الدليل — أو `fileId` لملف مرفوع؛ واحد منهما. */
    url: guidanceEvidenceUrlSchema.optional(),
    fileId: z.string().uuid().optional(),
    /** نتيجة لاب داخل إترا؛ يحلّها الخادم من المراجعة المحفوظة، لا من درجة العميل. */
    guidanceLabAttemptId: z.string().uuid().optional(),
    commitSha: z
      .string()
      .trim()
      .regex(/^[0-9a-f]{7,40}$/i, 'معرّف commit من ٧ إلى ٤٠ خانة سداسية')
      .optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict()
  .superRefine((item, ctx) => {
    if ([item.url, item.fileId, item.guidanceLabAttemptId].filter(Boolean).length !== 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['url'], message: 'اختر دليلاً واحداً: رابط أو ملف أو نتيجة لاب مراجَعة' });
    }
    if (item.guidanceLabAttemptId && item.type !== 'LAB_RESULT') {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['guidanceLabAttemptId'], message: 'نتيجة اللاب الداخلية لنوع «نتيجة لاب» فقط' });
    }
    if (item.fileId && (GUIDANCE_LINK_ONLY_EVIDENCE as readonly string[]).includes(item.type)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fileId'], message: 'هذا النوع يُثبَت برابط لا بملف' });
    }
    if ((GUIDANCE_COMMIT_EVIDENCE as readonly string[]).includes(item.type) && !item.commitSha) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['commitSha'], message: 'أضف معرّف commit ثابتاً — رابط المستودع وحده يتغيّر' });
    }
  });
export type GuidanceEvidenceItem = z.infer<typeof guidanceEvidenceItemSchema>;

/** لقطة الملف داخل التسليم الثابت: اسمه ونوعه وحجمه وبصمته كما كانت لحظة التسليم. */
export interface GuidanceEvidenceFileRef {
  id: string;
  name: string;
  contentType: GuidanceEvidenceFileType;
  size: number;
  sha256: string;
}

/** مرجع ثابت لنسخة تسليم اللاب ومراجعتها؛ حقول ينشئها الخادم وحده. */
export interface GuidanceLabEvidenceRef {
  attemptId: string;
  labId: string;
  enrollmentId: string;
  labVersion: number;
  title: string;
  artifactHash: string;
  score: number;
  reviewedAt: string;
  reviewedById: string;
  review: unknown;
}

/** الدليل كما يُحفظ في التسليم ويُعرض: رابط، أو ملف بلقطته. */
export interface GuidanceStoredEvidence {
  type: GuidanceEvidenceItem['type'];
  url?: string;
  commitSha?: string;
  note?: string;
  file?: GuidanceEvidenceFileRef;
  lab?: GuidanceLabEvidenceRef;
}

export const submitGuidanceBaselineSchema = z.object({
  evidence: z.array(guidanceEvidenceItemSchema).min(1, 'أضف دليلاً واحداً على الأقل').max(10),
  note: z.string().trim().max(2000).optional(),
});
export type SubmitGuidanceBaselineInput = z.infer<typeof submitGuidanceBaselineSchema>;

// ─────────────────────────────── المراجعة ───────────────────────────────

/** سلّم المعيار (٠–٤) — يُترجم إلى نسبة بـ٢٥٪ للدرجة. */
export const GUIDANCE_CRITERION_LEVELS = [0, 1, 2, 3, 4] as const;
export const GUIDANCE_CRITERION_LEVEL_LABELS: Record<number, string> = {
  0: 'غير موجود',
  1: 'بداية',
  2: 'مقبول',
  3: 'جيد',
  4: 'متقن',
};
/** المعيار الحرج يُعدّ مستوفى من «مقبول» فأعلى. */
export const GUIDANCE_CRITICAL_MIN_LEVEL = 2;

export const guidanceCriterionScoreSchema = z.object({
  criterionId: z.string().uuid(),
  level: z.number().int().min(0).max(4),
  note: z.string().trim().max(500).optional(),
});
export type GuidanceCriterionScore = z.infer<typeof guidanceCriterionScoreSchema>;

/** مراجعة التحدي الأساسي: يقيس ولا يُرسِب — نتيجته مستوى البداية. */
export const reviewGuidanceBaselineSchema = z.object({
  startLevelKey: z.string().trim().min(1).max(60),
  scores: z.array(guidanceCriterionScoreSchema).max(40).default([]),
  /** يراه الطالب. */
  feedback: z.string().trim().min(20, 'اكتب ملاحظة يفهمها الطالب').max(3000),
  internalNotes: z.string().trim().max(2000).optional(),
});
export type ReviewGuidanceBaselineInput = z.infer<typeof reviewGuidanceBaselineSchema>;

// ─────────────────────────────── الخطة ───────────────────────────────

export const GUIDANCE_PLAN_STATUSES = ['DRAFT', 'PROPOSED', 'ACTIVE', 'SUPERSEDED'] as const;
export type GuidancePlanStatus = (typeof GUIDANCE_PLAN_STATUSES)[number];

export const GUIDANCE_PLAN_STATUS_LABELS: Record<GuidancePlanStatus, string> = {
  DRAFT: 'مسودة لدى المرشد',
  PROPOSED: 'بانتظار اعتمادك',
  ACTIVE: 'معتمدة',
  SUPERSEDED: 'استُبدلت بإصدار أحدث',
};

export const createGuidancePlanSchema = z.object({
  /** سبب التعديل — إلزامي لإصدار بعد خطة معتمدة، ويراه الطالب قبل الاعتماد. */
  reason: z.string().trim().min(10, 'اكتب سبب التعديل').max(1000).optional(),
});
export type CreateGuidancePlanInput = z.infer<typeof createGuidancePlanSchema>;

export const updateGuidancePlanSchema = z.object({
  /** التزامن المتفائل: رقم المراجعة الذي حرّره المرشد. */
  expectedRevision: z.number().int().min(0),
  /** المراحل المختارة بترتيبها. */
  items: z
    .array(
      z.object({
        milestoneId: z.string().uuid(),
        targetWeek: z.number().int().min(1).max(52).nullable().default(null),
        note: z.string().trim().max(500).optional(),
      }),
    )
    .min(1, 'اختر مرحلة واحدة على الأقل')
    .max(60),
  /** ما يراه الطالب عن الخطة: الهدف، والتركيز، وطريقة العمل. */
  summary: z.string().trim().min(20, 'اكتب ملخّص الخطة للطالب').max(2000),
});
export type UpdateGuidancePlanInput = z.infer<typeof updateGuidancePlanSchema>;

export const guidancePlanRevisionSchema = z.object({ expectedRevision: z.number().int().min(0) });
export type GuidancePlanRevisionInput = z.infer<typeof guidancePlanRevisionSchema>;

export const requestGuidancePlanChangesSchema = z.object({
  expectedRevision: z.number().int().min(0),
  note: z.string().trim().min(10, 'اكتب ما تريد تغييره').max(1000),
});
export type RequestGuidancePlanChangesInput = z.infer<typeof requestGuidancePlanChangesSchema>;

// ─────────────────────────────── المراحل (§17–§18) ───────────────────────────────

export const GUIDANCE_MILESTONE_STATUSES = [
  'LOCKED',
  'AVAILABLE',
  'IN_PROGRESS',
  'SUBMITTED',
  'UNDER_REVIEW',
  'CHANGES_REQUESTED',
  'PASSED',
] as const;
export type GuidanceMilestoneStatus = (typeof GUIDANCE_MILESTONE_STATUSES)[number];

export const GUIDANCE_MILESTONE_STATUS_LABELS: Record<GuidanceMilestoneStatus, string> = {
  LOCKED: 'مقفلة',
  AVAILABLE: 'متاحة',
  IN_PROGRESS: 'قيد العمل',
  SUBMITTED: 'سُلّمت',
  UNDER_REVIEW: 'قيد المراجعة',
  CHANGES_REQUESTED: 'مطلوب تعديل',
  PASSED: 'اجتيزت',
};

/**
 * محاولات تحدي المرحلة الأولية (§18: «ثلاث محاولات أولية ثم تدخل علاجي»). ليست من
 * رصيد الباقة — دورات `project.resubmission_cycles` للمشروع النهائي وحده.
 */
export const GUIDANCE_MILESTONE_INITIAL_ATTEMPTS = 3;

export const submitGuidanceMilestoneSchema = submitGuidanceBaselineSchema;
export type SubmitGuidanceMilestoneInput = SubmitGuidanceBaselineInput;

/** مراجعة تسليم مرحلة: اجتياز، أو طلب تعديل يشرح المطلوب وطريقة التحقق. */
export const reviewGuidanceMilestoneSchema = z.object({
  decision: z.enum(['PASSED', 'CHANGES_REQUESTED']),
  scores: z.array(guidanceCriterionScoreSchema).max(40).default([]),
  /** يراه الطالب: ما تحقق، أو المعيار غير المستوفى والتغيير المطلوب وكيف يُتحقَّق منه. */
  feedback: z.string().trim().min(20, 'اكتب ملاحظة يفهمها الطالب').max(3000),
  /** الموعد المتفق عليه لإعادة التسليم — لطلب التعديل. */
  dueAt: z.string().datetime({ offset: true }).optional(),
  internalNotes: z.string().trim().max(2000).optional(),
});
export type ReviewGuidanceMilestoneInput = z.infer<typeof reviewGuidanceMilestoneSchema>;

export const grantGuidanceAttemptSchema = z.object({
  /** التدخل العلاجي: ما تغيّر قبل منح محاولة إضافية. */
  reason: z.string().trim().min(10, 'اكتب ما تغيّر قبل المحاولة الإضافية').max(1000),
});
export type GrantGuidanceAttemptInput = z.infer<typeof grantGuidanceAttemptSchema>;

// ─────────────────────────────── الاعتراض (§18) ───────────────────────────────

export const GUIDANCE_APPEAL_STATUSES = ['OPEN', 'UPHELD', 'OVERTURNED'] as const;
export type GuidanceAppealStatus = (typeof GUIDANCE_APPEAL_STATUSES)[number];

export const GUIDANCE_APPEAL_STATUS_LABELS: Record<GuidanceAppealStatus, string> = {
  OPEN: 'قيد النظر',
  UPHELD: 'أُبقي التقييم',
  OVERTURNED: 'قُبل الاعتراض',
};

export const appealGuidanceReviewSchema = z.object({
  reason: z.string().trim().min(20, 'اشرح ما تراه خطأً في التقييم').max(2000),
});
export type AppealGuidanceReviewInput = z.infer<typeof appealGuidanceReviewSchema>;

export const resolveGuidanceAppealSchema = z.object({
  decision: z.enum(['UPHELD', 'OVERTURNED']),
  /** يراه الطالب والمرشد. */
  resolution: z.string().trim().min(20, 'اشرح القرار').max(2000),
});
export type ResolveGuidanceAppealInput = z.infer<typeof resolveGuidanceAppealSchema>;
