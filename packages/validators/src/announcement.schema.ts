import { z } from 'zod';
import { ANNOUNCEMENT_AUDIENCE } from '@etra/constants';

const audience = z.enum([
  ANNOUNCEMENT_AUDIENCE.ALL,
  ANNOUNCEMENT_AUDIENCE.STUDENTS,
  ANNOUNCEMENT_AUDIENCE.MENTORS,
  ANNOUNCEMENT_AUDIENCE.AMBASSADORS,
]);

/** حدّ صور الإعلان — رسالة بأكثر من أربع صور تُقصّ في Gmail وتُثقل الجوال. */
export const ANNOUNCEMENT_MAX_IMAGES = 4;
/** حدّ عناوين إرسال التجربة — تجربة لا بثّ مصغَّر. */
export const ANNOUNCEMENT_MAX_TEST_EMAILS = 5;

/**
 * صورة من التخزين. مطابقة النطاق لنطاقات الصور المسموحة تقع في الخدمة (تعرف
 * البيئة)، وهنا الشكل: https وحده — `http` يُحجب في البريد ويكسر المعاينة.
 */
const imageUrl = z
  .string()
  .trim()
  .url()
  .max(2048)
  .refine((value) => value.startsWith('https://'), 'رابط الصورة يجب أن يبدأ بـhttps');

/**
 * رابط زرّ الدعوة: مسار داخل المنصة (`/bootcamps/x`) أو رابط كامل على نطاقها.
 * الخدمة تمرّره على `siteLink` فيسقط أي نطاق آخر — لا بوابة تصيّد في بريدنا.
 */
const ctaUrl = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) => value.startsWith('/') || value.startsWith('https://'),
    'الرابط يجب أن يكون مساراً في المنصة مثل /bootcamps',
  );

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value.length ? value : null))
    .nullable();

export const externalAnnouncementRecipientsSchema = z.array(z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  fullName: z.string().trim().max(100).default(''),
})).max(2000).refine(
  (rows) => new Set(rows.map((row) => row.email)).size === rows.length,
  'القائمة تحتوي على إيميلات مكررة',
);

const contentFields = {
  title: z.string().trim().min(3).max(200),
  body: z.string().trim().min(3).max(5000),
  audience,
  externalAudience: z.boolean(),
  externalRecipients: externalAnnouncementRecipientsSchema,
  expiresAt: z.coerce.date().nullable(),
  notifyInApp: z.boolean(),
  sendEmail: z.boolean(),
  imageUrls: z.array(imageUrl).max(ANNOUNCEMENT_MAX_IMAGES),
  ctaLabel: optionalText(40),
  ctaUrl: ctaUrl.nullable(),
  emailSubject: optionalText(200),
  preheader: optionalText(160),
  personalize: z.boolean(),
  featuredCourseId: z.string().uuid().nullable(),
  excludeEnrolled: z.boolean(),
};

/** زرّ بلا رابط أو رابط بلا نصّ — نصف زرّ لا يُعرض، فيُرفض مبكراً. */
function ctaComplete(body: { ctaLabel?: string | null; ctaUrl?: string | null }) {
  return Boolean(body.ctaLabel) === Boolean(body.ctaUrl);
}
const ctaMessage = { message: 'زرّ الدعوة يحتاج نصّاً ورابطاً معاً', path: ['ctaUrl'] };

export const createAnnouncementSchema = z
  .object({
    title: contentFields.title,
    body: contentFields.body,
    audience: audience.default(ANNOUNCEMENT_AUDIENCE.ALL),
    externalAudience: z.boolean().default(false),
    externalRecipients: externalAnnouncementRecipientsSchema.default([]),
    expiresAt: z.coerce.date().optional(),
    notifyInApp: z.boolean().default(true),
    sendEmail: z.boolean().default(false),
    imageUrls: contentFields.imageUrls.default([]),
    ctaLabel: contentFields.ctaLabel.optional(),
    ctaUrl: contentFields.ctaUrl.optional(),
    emailSubject: contentFields.emailSubject.optional(),
    preheader: contentFields.preheader.optional(),
    personalize: z.boolean().default(true),
    featuredCourseId: contentFields.featuredCourseId.optional(),
    excludeEnrolled: z.boolean().default(true),
    /** النشر الفوري بالقنوات المختارة. */
    publish: z.boolean().default(false),
  })
  .refine(ctaComplete, ctaMessage);
export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;

export const updateAnnouncementSchema = z
  .object(contentFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'لا يوجد تغيير مطلوب',
  });
export type UpdateAnnouncementInput = z.infer<typeof updateAnnouncementSchema>;

/**
 * النشر يأخذ القنوات من الإعلان نفسه. `sendEmail` هنا يبقى للنداءات القائمة
 * (واجهة «البث البريدي» القديمة) — إن أُرسل غلب المحفوظ.
 */
export const publishAnnouncementSchema = z.object({
  sendEmail: z.boolean().optional(),
});
export type PublishAnnouncementInput = z.infer<typeof publishAnnouncementSchema>;

export const testAnnouncementSchema = z.object({
  /** بلا عناوين = بريد الأدمن نفسه. */
  emails: z
    .array(z.string().trim().toLowerCase().email())
    .max(ANNOUNCEMENT_MAX_TEST_EMAILS)
    .optional(),
});
export type TestAnnouncementInput = z.infer<typeof testAnnouncementSchema>;

export const scheduleAnnouncementSchema = z.object({
  scheduledAt: z.coerce.date(),
});
export type ScheduleAnnouncementInput = z.infer<typeof scheduleAnnouncementSchema>;

/** معاينة الجمهور قبل الحفظ — نفس حقول الاستهداف في الإعلان. */
export const announcementAudiencePreviewSchema = z.object({
  externalAudience: z.boolean().default(false),
  externalRecipients: externalAnnouncementRecipientsSchema.default([]),
  audience: audience.default(ANNOUNCEMENT_AUDIENCE.ALL),
  featuredCourseId: z.string().uuid().nullable().optional(),
  excludeEnrolled: z.boolean().default(true),
});
export type AnnouncementAudiencePreviewInput = z.infer<
  typeof announcementAudiencePreviewSchema
>;
