import { z } from 'zod';
import { partialPatch } from './patch.js';
import { COURSE_LEVEL, COURSE_STATUS } from '@etra/constants';
import { bootcampPartnersSchema } from './partner.schema.js';

export const createCourseSchema = z.object({
  title: z.string().min(3).max(200),
  slug: z
    .string()
    .min(3)
    .max(200)
    .regex(/^[a-z0-9-]+$/, 'slug يجب أن يكون أحرف صغيرة وأرقام وشرطات فقط'),
  shortDescription: z.string().max(300).optional(),
  description: z.string().optional(),
  // `null` يمسح صورة قائمة. بلا ذلك كان الأدمن يضع غلافاً ولا يستطيع نزعه:
  // الحقل الغائب يُقرأ «لا تغيّره»، والنصّ الفارغ يرتدّ بخطأ `url()`.
  thumbnailUrl: z.string().url().nullable().optional(),
  price: z.number().nonnegative().default(0),
  isFree: z.boolean().default(false),
  level: z
    .enum([
      COURSE_LEVEL.BEGINNER,
      COURSE_LEVEL.INTERMEDIATE,
      COURSE_LEVEL.ADVANCED,
    ])
    .default(COURSE_LEVEL.BEGINNER),
  status: z
    .enum([
      COURSE_STATUS.DRAFT,
      COURSE_STATUS.PUBLISHED,
      COURSE_STATUS.ARCHIVED,
    ])
    .default(COURSE_STATUS.DRAFT),
  language: z.string().default('ar'),
  // موجودان في `schema.prisma` ولم يكن أي مسار يكتبهما، فكانت الواجهة تعرض
  // مدّة مختلَقة (ساعة واحدة) لكل دورة. صفر = «غير محدّدة» فلا تُعرض.
  durationMinutes: z.number().int().nonnegative().optional(),
  promoVideoUrl: z.string().url().nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),

  // ---- المعسكر ----
  // `COURSE` حُذف — لا يبيع الموقع دورات مسجّلة. القيمة الوحيدة الباقية
  // تُبقي الحقل في العقد لطلبات قائمة ترسله، وتترك بابَ نوعٍ ثالث مفتوحاً.
  kind: z.enum(['BOOTCAMP']).default('BOOTCAMP'),
  /**
   * سعر الشطب. `null` صراحةً لإزالة عرض قائم — لو اكتفينا بـ`optional` لما
   * أمكن مسحه، إذ يُقرأ الحقل الغائب «لا تغيّره».
   */
  compareAtPrice: z.number().positive().nullable().optional(),
  mentorId: z.string().uuid().nullable().optional(),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
  seats: z.number().int().positive().nullable().optional(),
  enrollmentClosesAt: z.coerce.date().nullable().optional(),
  discordUrl: z.string().url().nullable().optional(),
  /**
   * نوع التسليم. `LIVE` افتراضاً — وهو ما كانت عليه كل المعسكرات قبل الحقل،
   * فالطلب القديم الذي لا يرسله يبقى صحيحاً ولا يقلب معسكراً قائماً.
   */
  deliveryMode: z.enum(['LIVE', 'RECORDED']).default('LIVE'),
  /** «قريباً»: معروض ولا يُشترى. قرار إداري صريح لا حالة محسوبة. */
  comingSoon: z.boolean().default(false),
  /**
   * هل يمنح المعسكر شهادة إتمام؟ `true` افتراضاً — ما كانت عليه كل المعسكرات
   * قبل الحقل. والتعديل الجزئي (`partial`) لا يطبّق الافتراضي في zod 3، فطلبٌ
   * لا يرسله لا يعيد تفعيل شهادة أوقفها الأدمن.
   */
  hasCertificate: z.boolean().default(true),
  /**
   * مؤهَّل لبرنامج السفراء: شراؤه عبر رابط سفير يُحتسب في شرائح عمولته.
   * `true` افتراضاً، والتعديل الجزئي لا يطبّق الافتراضي فلا يقلب قراراً سابقاً.
   */
  ambassadorEligible: z.boolean().default(true),
  /**
   * مميزات المعسكر المعروضة للزائر. كل عنصر سطرٌ قصير — أطول منه صار جملة
   * لا ميزة — وسقف ١٢ يمنع تحويل القائمة إلى صفحة، والفراغ يُرفض لأن ميزة
   * بلا نصّ تظهر للزائر رقاقة ميتة.
   */
  features: z
    .array(z.string().trim().min(1).max(120))
    .max(12)
    .default([]),
  /**
   * الأسئلة الشائعة عن المعسكر، بترتيب الأدمن. السؤال والجواب كلاهما إلزامي:
   * سؤال بلا جواب يظهر للزائر بابًا مغلقًا. السقف ١٥ كي لا تتحوّل الصفحة
   * إلى دليل.
   */
  faqs: z
    .array(
      z.object({
        question: z.string().trim().min(3).max(200),
        answer: z.string().trim().min(2).max(1500),
      }),
    )
    .max(15)
    .default([]),
  /**
   * الجهات الشريكة بترتيب العرض. غيابه يُبقي الشركاء كما هم، والمصفوفة
   * الفارغة تفكّهم جميعاً — لذا لا `default([])`: التعديل الجزئي الذي لا
   * يرسله كان سيمحو شراكات قائمة بصمت.
   */
  partners: bootcampPartnersSchema.optional(),
});
export type CreateCourseInput = z.infer<typeof createCourseSchema>;

export const updateCourseSchema = partialPatch(createCourseSchema);
export type UpdateCourseInput = z.infer<typeof updateCourseSchema>;

export const enrollSchema = z.object({
  courseId: z.string().uuid(),
});
export type EnrollInput = z.infer<typeof enrollSchema>;

export const updateProgressSchema = z.object({
  lessonId: z.string().uuid(),
  watchedSeconds: z.number().int().nonnegative(),
  completed: z.boolean().default(false),
});
export type UpdateProgressInput = z.infer<typeof updateProgressSchema>;

/** إصدار شهادة يدوياً من الأدمن — مفتاحه التسجيل لا الطالب والدورة معاً. */
export const issueCertificateSchema = z.object({
  enrollmentId: z.string().uuid(),
});
export type IssueCertificateInput = z.infer<typeof issueCertificateSchema>;

/**
 * سبب فعل الأدمن على معسكر (قفل، سحب وصول، إعادته).
 *
 * إلزامي بحدٍّ أدنى معنوي: «لا» و«.» ليستا سبباً، والقرار الذي يُنازَع بعد
 * شهر لا يُدافَع عنه بحقلٍ فارغ.
 */
export const bootcampAdminReasonSchema = z.object({
  reason: z.string().trim().min(3).max(300),
});
export type BootcampAdminReasonInput = z.infer<
  typeof bootcampAdminReasonSchema
>;

/**
 * ترتيب المعسكرات في واجهة العرض: المعرّفات بالترتيب المطلوب، الأول أولاً.
 * ما لم يُذكر يفقد ترتيبه اليدوي ويعود إلى الترتيب التلقائي بعد المذكورة.
 */
export const bootcampCatalogOrderSchema = z.object({
  ids: z
    .array(z.string().uuid())
    .min(1)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'لا يتكرر المعسكر في الترتيب',
    }),
});
export type BootcampCatalogOrderInput = z.infer<
  typeof bootcampCatalogOrderSchema
>;

/** مراسلة مسجّلي معسكر — نصّ مجرّد يُهرَّب قبل وضعه في قالب البريد. */
export const bootcampAnnounceSchema = z.object({
  subject: z.string().trim().min(3).max(150),
  body: z.string().trim().min(10).max(5000),
});
export type BootcampAnnounceInput = z.infer<typeof bootcampAnnounceSchema>;

/**
 * تصنيف الدورات (المجال: برمجة، تصميم، بيانات…). كان الجدول موجوداً في
 * المخطّط بلا أي مسار يكتبه، فبقي `categoryId` فارغاً دائماً وعرضت الواجهة
 * اسم المستوى («مبتدئ») مكان المجال.
 */
export const createCourseCategorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'slug يجب أن يكون أحرف صغيرة وأرقام وشرطات فقط'),
  description: z.string().trim().max(300).nullable().optional(),
  iconUrl: z.string().url().nullable().optional(),
  order: z.number().int().nonnegative().default(0),
});
export type CreateCourseCategoryInput = z.infer<
  typeof createCourseCategorySchema
>;

export const updateCourseCategorySchema = partialPatch(createCourseCategorySchema);
export type UpdateCourseCategoryInput = z.infer<
  typeof updateCourseCategorySchema
>;
