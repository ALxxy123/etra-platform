import { z } from 'zod';

export const CERTIFICATE_TEMPLATE_FIELD_KEYS = [
  'studentName',
  'courseTitle',
  'certificateNumber',
  'issuedAt',
  'verificationCode',
  'verifyUrl',
  'mentorName',
  // «بالشراكة مع …» من لقطة الشهادة — فارغ لمعسكر بلا شريك فلا يُرسم.
  'partnerLine',
] as const;

export const certificateTemplateFieldSchema = z.object({
  key: z.enum(CERTIFICATE_TEMPLATE_FIELD_KEYS),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  width: z.number().positive().max(100),
  fontSize: z.number().positive().max(25),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, 'اللون يجب أن يكون بصيغة #RRGGBB'),
  align: z.enum(['left', 'center', 'right']),
});

export const upsertCertificateTemplateSchema = z
  .object({
    backgroundUrl: z.string().url(),
    backgroundKey: z
      .string()
      .regex(
        /^certificate-templates\/.+\.(?:png|jpe?g)$/i,
        'قالب الشهادة يجب أن يكون PNG أو JPEG',
      ),
    width: z.number().int().positive().max(20_000),
    height: z.number().int().positive().max(20_000),
    fields: z
      .array(certificateTemplateFieldSchema)
      .max(CERTIFICATE_TEMPLATE_FIELD_KEYS.length),
  })
  .superRefine((value, ctx) => {
    if (!value.fields.some((field) => field.key === 'studentName')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fields'],
        message: 'موضع اسم الطالب مطلوب',
      });
    }
    const keys = value.fields.map((field) => field.key);
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fields'],
        message: 'لا يمكن تكرار حقل في القالب',
      });
    }
  });

export const previewCertificateTemplateSchema = upsertCertificateTemplateSchema;
export type CertificateTemplateField = z.infer<
  typeof certificateTemplateFieldSchema
>;
export type CertificateTemplateInput = z.infer<
  typeof upsertCertificateTemplateSchema
>;
export type CertificateTemplateSnapshot = CertificateTemplateInput;

export const certificateStudentNameSchema = z
  .string()
  .refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value), 'أدخل اسمًا صحيحًا')
  .transform((value) => value.normalize('NFC').replace(/\s+/gu, ' ').trim())
  .pipe(
    z
      .string()
      .min(2)
      .max(120)
      .regex(
        /^[\p{Script=Arabic}\p{Script=Latin}\p{M} .’'\-]+$/u,
        'أدخل اسمًا عربيًا أو إنجليزيًا صحيحًا',
      )
      .refine(
        (value) =>
          /\p{L}/u.test(value) &&
          !/[\p{N}\p{P}]/u.test(value.replace(/[ .’'\-]/gu, '')),
        'أدخل اسم الطالب',
      ),
  );
export const certificateClaimSchema = z.object({
  enrollmentId: z.string().uuid(),
  studentName: certificateStudentNameSchema,
  confirmed: z.literal(true),
});

/**
 * استبيان ختام المعسكر — يُرسل مرة واحدة قبل استلام الشهادة.
 *
 * النصوص الحرّة تُقصّ وتُطوى مسافاتها، والفارغ منها يصير `null` لا `''`:
 * فلا يُحسب «اقتراحٌ» من مسافات. وتفاصيل المشكلة شرطها نفسُ الجواب: إلزامية
 * مع «نعم» ومحذوفة مع «لا»، فلا يبقى وصفُ مشكلةٍ لطالبٍ قال إنه لم يواجه شيئاً.
 */
const normalizeFeedbackText = (value: string) =>
  value.normalize('NFC').replace(/[\t ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

const feedbackText = (max: number) =>
  z
    .string()
    .max(max * 2)
    .transform(normalizeFeedbackText)
    .pipe(z.string().max(max, `النص أطول من ${max} حرف`))
    .nullish()
    .transform((value) => (value ? value : null));

export const BOOTCAMP_SKILLS_IMPACT = ['FULLY', 'PARTIALLY', 'NOT_REALLY'] as const;

/**
 * رأي الخرّيج المعدّ للنشر في صفحة المعسكر العامة.
 *
 * حقل مستقل عن إجابات الاستبيان: تلك وُعد الطالب أنها تصل الفريق وحده، وهذا
 * يكتبه وهو يعلم أنه سيُقرأ. الحدّ الأدنى يمنع «ممتاز» مفردة لا تفيد قارئاً،
 * والأقصى يُبقي البطاقة مقروءة على الجوال.
 */
export const BOOTCAMP_REVIEW_MIN_LENGTH = 20;
export const BOOTCAMP_REVIEW_MAX_LENGTH = 600;
export const BOOTCAMP_REVIEW_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type BootcampReviewStatus = (typeof BOOTCAMP_REVIEW_STATUSES)[number];

const REVIEW_TOO_SHORT = `اكتب رأيك في ${BOOTCAMP_REVIEW_MIN_LENGTH} حرفاً على الأقل ليفيد من يقرؤه`;
const REVIEW_CONSENT_REQUIRED = 'وافق على نشر رأيك باسمك الأول، أو اترك الحقل فارغاً';

export const bootcampFeedbackSchema = z
  .object({
    enrollmentId: z.string().uuid(),
    overallRating: z.number().int().min(1, 'اختر تقييماً من ١ إلى ٥').max(5, 'اختر تقييماً من ١ إلى ٥'),
    hadIssues: z.boolean({ error: 'أجب عن سؤال الصعوبات' }),
    issuesDetails: feedbackText(1000),
    improvementSuggestions: feedbackText(2000),
    skillsImpact: z.enum(BOOTCAMP_SKILLS_IMPACT, { error: 'اختر مدى إسهام المعسكر في مهاراتك' }),
    etraSuggestions: feedbackText(2000),
    /** اختياري: رأي يُنشر بعد اعتماد الفريق، ولا يُقبل بلا موافقة صريحة. */
    publicReview: feedbackText(BOOTCAMP_REVIEW_MAX_LENGTH),
    publishConsent: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.hadIssues && !value.issuesDetails)
      ctx.addIssue({ code: 'custom', path: ['issuesDetails'], message: 'وضّح الصعوبات التي واجهتك باختصار' });
    if (value.publicReview) {
      if (value.publicReview.length < BOOTCAMP_REVIEW_MIN_LENGTH)
        ctx.addIssue({ code: 'custom', path: ['publicReview'], message: REVIEW_TOO_SHORT });
      if (value.publishConsent !== true)
        ctx.addIssue({ code: 'custom', path: ['publishConsent'], message: REVIEW_CONSENT_REQUIRED });
    }
  })
  .transform((value) => ({
    ...value,
    issuesDetails: value.hadIssues ? value.issuesDetails : null,
    // موافقة بلا نصّ لا معنى لها: لا تُحفظ موافقة على لا شيء.
    publishConsent: Boolean(value.publicReview) && value.publishConsent === true,
  }));

export type BootcampFeedbackInput = z.input<typeof bootcampFeedbackSchema>;
export type BootcampFeedback = z.output<typeof bootcampFeedbackSchema>;

/** كتابة الرأي العام أو تعديله بعد الاستبيان — من صفحة الشهادات. */
export const bootcampReviewSchema = z.object({
  text: z
    .string()
    .max(BOOTCAMP_REVIEW_MAX_LENGTH * 2)
    .transform(normalizeFeedbackText)
    .pipe(
      z
        .string()
        .min(BOOTCAMP_REVIEW_MIN_LENGTH, REVIEW_TOO_SHORT)
        .max(BOOTCAMP_REVIEW_MAX_LENGTH, `النص أطول من ${BOOTCAMP_REVIEW_MAX_LENGTH} حرف`),
    ),
  consent: z.literal(true, { error: 'وافق على نشر رأيك باسمك الأول' }),
});
export type BootcampReviewInput = z.input<typeof bootcampReviewSchema>;

/** قرار الأدمن: اعتماد للنشر أو رفض. الإخفاء بعد النشر رفضٌ لاحق. */
export const bootcampReviewDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED'], { error: 'اختر الاعتماد أو الرفض' }),
  /**
   * النص الذي رآه الأدمن حين قرّر. يُطابَق في الخادم حرفياً: رأيٌ عدّله صاحبه
   * بعد فتح الصفحة لا يُعتمد بقرارٍ اتُّخذ على نصّ آخر.
   */
  reviewedText: z.string().min(1).max(BOOTCAMP_REVIEW_MAX_LENGTH),
});
