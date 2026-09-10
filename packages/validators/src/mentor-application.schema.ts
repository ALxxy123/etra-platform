import { z } from "zod";

/**
 * مجالات إترا المعتمدة — نفس ما يعرضه إنفوجرافيك الصفحة الرئيسية.
 *
 * قائمة مغلقة لا نصّ حرّ: المجال يُفرز به الطلب ويُبنى عليه إسناد المرشد
 * لاحقاً، ونصّ حرّ يعني «برمجة» و«البرمجة» و«Programming» ثلاثة مجالات.
 */
export const MENTOR_DOMAINS = [
  "تطوير الويب",
  "تطوير تطبيقات الجوال",
  "هندسة البرمجيات",
  "الشبكات",
  "تصميم UI/UX",
  "تحليل البيانات",
  "الذكاء الاصطناعي",
  "الأمن السيبراني",
] as const;
export type MentorDomain = (typeof MENTOR_DOMAINS)[number];

/**
 * مجالات أُزيلت من النموذج — لا يُقدَّم بها طلب جديد، لكن طلبات سابقة تحملها
 * (العمود نصّ لا enum)، فتبقى في فرز لوحة الأدمن كي لا تختفي تلك الطلبات منه.
 */
export const LEGACY_MENTOR_DOMAINS = ["البرمجة"] as const;
export const MENTOR_FILTER_DOMAINS = [
  ...MENTOR_DOMAINS,
  ...LEGACY_MENTOR_DOMAINS,
] as const;

export const createMentorApplicationSchema = z.object({
  fullName: z.string().trim().min(3, "الاسم الكامل مطلوب").max(120),
  email: z.string().trim().toLowerCase().email("بريد إلكتروني غير صالح"),
  phone: z
    .string()
    .trim()
    .regex(/^(\+?966|0)?5\d{8}$/, "رقم جوال سعودي غير صالح")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  domain: z.enum(MENTOR_DOMAINS, {
    errorMap: () => ({ message: "اختر مجالاً من مجالات إترا" }),
  }),
  // سقف ٦٠ لا لأن أحداً يبلغه، بل لأن غيابه يجعل الحقل بلا معنى.
  yearsOfExperience: z.coerce
    .number()
    .int("سنوات الخبرة رقم صحيح")
    .min(0)
    .max(60),
  link: z
    .string()
    .trim()
    .url("الرابط غير صالح")
    .refine((value) => /^https?:\/\//i.test(value), "استخدم رابط HTTP أو HTTPS")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  city: z.string().trim().max(80).optional(),
  qualification: z.string().trim().max(160).optional(),
  weeklyHours: z.coerce.number().int().min(1).max(40).optional(),
  topics: z.string().trim().max(600).optional(),
  teachingExperience: z.string().trim().max(2000).optional(),
  bio: z
    .string()
    .trim()
    .min(40, "اكتب نبذة لا تقلّ عن ٤٠ حرفاً")
    .max(1200, "النبذة طويلة — اختصرها في ١٢٠٠ حرف"),
});
export type CreateMentorApplicationInput = z.infer<
  typeof createMentorApplicationSchema
>;

/** قرار الأدمن. سبب الرفض اختياري ويصل المتقدّم في بريده. */
export const reviewMentorApplicationSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED"]),
  reviewNote: z.string().trim().max(500).optional(),
});
export type ReviewMentorApplicationInput = z.infer<
  typeof reviewMentorApplicationSchema
>;
