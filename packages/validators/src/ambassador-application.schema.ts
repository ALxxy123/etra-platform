import { z } from 'zod';

/**
 * طلب الانضمام لبرنامج سفراء إترا — مصدر واحد للأسئلة وخياراتها.
 *
 * النموذج العام، والنموذج داخل لوحة الطالب، وتحقّق الخادم، وعرض الأدمن،
 * ومؤشر الملاءمة: كلها تقرأ هذه القوائم. فإضافة منصة أو تعديل نطاق متابعين
 * تعديلٌ واحد هنا.
 *
 * الأسئلة مختارة لتجيب عن سؤال واحد عند المراجعة: هل يصل هذا الشخص إلى جمهور
 * يحتاج معسكرات إترا، وهل سيعرّفه بها بصدق؟
 */

export const AMBASSADOR_OCCUPATIONS = [
  { value: 'UNI_STUDENT', label: 'طالب جامعي' },
  { value: 'GRADUATE', label: 'خريج يبحث عن عمل' },
  { value: 'TECH_EMPLOYEE', label: 'موظف في مجال تقني' },
  { value: 'EMPLOYEE', label: 'موظف في مجال آخر' },
  { value: 'CREATOR', label: 'صانع محتوى' },
  { value: 'FREELANCER', label: 'عمل حر' },
  { value: 'EDUCATOR', label: 'معلّم أو مدرّب' },
  { value: 'OTHER', label: 'أخرى' },
] as const;

export const AMBASSADOR_PLATFORMS = [
  { value: 'X', label: 'إكس (تويتر)' },
  { value: 'INSTAGRAM', label: 'إنستغرام' },
  { value: 'TIKTOK', label: 'تيك توك' },
  { value: 'SNAPCHAT', label: 'سناب شات' },
  { value: 'YOUTUBE', label: 'يوتيوب' },
  { value: 'LINKEDIN', label: 'LinkedIn' },
  { value: 'TELEGRAM', label: 'قنوات تيليجرام' },
  { value: 'DISCORD', label: 'سيرفرات ديسكورد' },
  { value: 'WHATSAPP', label: 'قروبات واتساب' },
  { value: 'UNIVERSITY', label: 'أندية ومجتمعات جامعية' },
  { value: 'EVENTS', label: 'فعاليات ولقاءات حضورية' },
] as const;

export const AMBASSADOR_FOLLOWER_RANGES = [
  { value: 'UNDER_500', label: 'أقل من ٥٠٠' },
  { value: 'R500_2K', label: '٥٠٠ – ٢٬٠٠٠' },
  { value: 'R2K_10K', label: '٢٬٠٠٠ – ١٠٬٠٠٠' },
  { value: 'R10K_50K', label: '١٠٬٠٠٠ – ٥٠٬٠٠٠' },
  { value: 'OVER_50K', label: 'أكثر من ٥٠٬٠٠٠' },
] as const;

export const AMBASSADOR_AUDIENCES = [
  { value: 'SCHOOL', label: 'طلاب المرحلة الثانوية' },
  { value: 'UNIVERSITY', label: 'طلاب الجامعات' },
  { value: 'GRADUATES', label: 'خريجون وباحثون عن عمل' },
  { value: 'CAREER_SHIFT', label: 'موظفون يريدون التحوّل للتقنية' },
  { value: 'TECH_PROS', label: 'تقنيون يطوّرون مهاراتهم' },
  { value: 'GENERAL', label: 'جمهور عام' },
] as const;

export const AMBASSADOR_TOPICS = [
  { value: 'WEB', label: 'تطوير الويب' },
  { value: 'DATA', label: 'البيانات والذكاء الاصطناعي' },
  { value: 'SECURITY', label: 'الأمن السيبراني' },
  { value: 'MOBILE', label: 'تطبيقات الجوال' },
  { value: 'DESIGN', label: 'تصميم واجهات وتجربة المستخدم' },
  { value: 'CLOUD', label: 'الحوسبة السحابية' },
  { value: 'CAREER', label: 'التطوير المهني والوظيفي' },
  { value: 'NON_TECH', label: 'محتوى غير تقني' },
] as const;

export const AMBASSADOR_ETRA_RELATIONS = [
  { value: 'STUDIED', label: 'درستُ في إترا من قبل' },
  { value: 'FOLLOWER', label: 'أتابع إترا ولم أدرس بعد' },
  { value: 'NEW', label: 'تعرّفت على إترا حديثاً' },
] as const;

export const AMBASSADOR_MONTHLY_GOALS = [
  { value: 'G1_4', label: '١ – ٤ عمليات شهرياً' },
  { value: 'G5_9', label: '٥ – ٩ عمليات' },
  { value: 'G10_19', label: '١٠ – ١٩ عملية' },
  { value: 'G20_PLUS', label: '٢٠ عملية فأكثر' },
] as const;

export const AMBASSADOR_WEEKLY_HOURS = [
  { value: 'H1_2', label: 'ساعة إلى ساعتين' },
  { value: 'H3_5', label: '٣ – ٥ ساعات' },
  { value: 'H6_10', label: '٦ – ١٠ ساعات' },
  { value: 'H10_PLUS', label: 'أكثر من ١٠ ساعات' },
] as const;

type Option = { readonly value: string; readonly label: string };
type Values<T extends readonly Option[]> = T[number]['value'];

const values = <T extends readonly Option[]>(list: T) =>
  list.map((item) => item.value) as unknown as [Values<T>, ...Values<T>[]];

/** تسمية خيار لعرضه — والقيمة نفسها إن لم تُعرف (طلب قديم أو خيار أُزيل). */
export function ambassadorOptionLabel(list: readonly Option[], value: string | null | undefined): string {
  if (!value) return '—';
  return list.find((item) => item.value === value)?.label ?? value;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .or(z.literal('').transform(() => undefined));

const link = z
  .string()
  .trim()
  .max(300)
  .url('الرابط غير صالح — انسخه كاملاً من المتصفّح')
  .refine((value) => /^https?:\/\//i.test(value), 'استخدم رابطاً يبدأ بـ https://');

/** الحقول المشتركة — النموذج العام يضيف البريد، ونموذج اللوحة يأخذه من الحساب. */
export const ambassadorApplicationFields = {
  fullName: z.string().trim().min(3, 'الاسم الكامل مطلوب').max(120),
  phone: z
    .string()
    .trim()
    .regex(/^(\+?966|0)?5\d{8}$/, 'رقم جوال سعودي غير صالح — مثال: 05XXXXXXXX'),
  city: z.string().trim().min(2, 'المدينة مطلوبة').max(80),
  isAdult: z.literal(true, {
    errorMap: () => ({ message: 'البرنامج لمن أتمّ ١٨ عاماً' }),
  }),
  occupation: z.enum(values(AMBASSADOR_OCCUPATIONS), {
    errorMap: () => ({ message: 'اختر وضعك الحالي' }),
  }),
  topics: z
    .array(z.enum(values(AMBASSADOR_TOPICS)))
    .min(1, 'اختر مجالاً واحداً على الأقل يتحدّث عنه محتواك')
    .max(AMBASSADOR_TOPICS.length),
  platforms: z
    .array(z.enum(values(AMBASSADOR_PLATFORMS)))
    .min(1, 'اختر قناة واحدة على الأقل ستشارك فيها')
    .max(AMBASSADOR_PLATFORMS.length),
  primaryLink: link,
  otherLinks: optionalText(600),
  followersRange: z.enum(values(AMBASSADOR_FOLLOWER_RANGES), {
    errorMap: () => ({ message: 'اختر حجم جمهورك التقريبي' }),
  }),
  audienceTypes: z
    .array(z.enum(values(AMBASSADOR_AUDIENCES)))
    .min(1, 'اختر فئة واحدة على الأقل من جمهورك')
    .max(AMBASSADOR_AUDIENCES.length),
  etraRelation: z.enum(values(AMBASSADOR_ETRA_RELATIONS), {
    errorMap: () => ({ message: 'أخبرنا بعلاقتك بإترا' }),
  }),
  hasPriorExperience: z.boolean(),
  priorExperience: optionalText(800),
  promotionPlan: z
    .string()
    .trim()
    .min(40, 'اشرح خطتك في ٤٠ حرفاً على الأقل: أين ستنشر، وكيف، وكم مرة')
    .max(1500),
  monthlyGoal: z.enum(values(AMBASSADOR_MONTHLY_GOALS), {
    errorMap: () => ({ message: 'اختر هدفك الشهري التقريبي' }),
  }),
  weeklyHours: z.enum(values(AMBASSADOR_WEEKLY_HOURS), {
    errorMap: () => ({ message: 'اختر الوقت المتاح أسبوعياً' }),
  }),
  motivation: z
    .string()
    .trim()
    .min(30, 'اكتب سبب رغبتك في ٣٠ حرفاً على الأقل')
    .max(1500),
  agreedTerms: z.literal(true, {
    errorMap: () => ({ message: 'الموافقة على الشروط مطلوبة لإرسال الطلب' }),
  }),
  agreedHonesty: z.literal(true, {
    errorMap: () => ({ message: 'التعهد بالترويج الصادق مطلوب' }),
  }),
};

export const ambassadorApplicationSchema = z
  .object(ambassadorApplicationFields)
  .refine((v) => !v.hasPriorExperience || (v.priorExperience?.length ?? 0) >= 10, {
    path: ['priorExperience'],
    message: 'صف تجربتك السابقة باختصار (١٠ أحرف على الأقل)',
  });

export const publicAmbassadorApplicationSchema = z
  .object({
    ...ambassadorApplicationFields,
    email: z.string().trim().toLowerCase().email('بريد إلكتروني غير صالح').max(160),
  })
  .refine((v) => !v.hasPriorExperience || (v.priorExperience?.length ?? 0) >= 10, {
    path: ['priorExperience'],
    message: 'صف تجربتك السابقة باختصار (١٠ أحرف على الأقل)',
  });

export type AmbassadorApplicationInput = z.infer<typeof ambassadorApplicationSchema>;
export type PublicAmbassadorApplicationInput = z.infer<typeof publicAmbassadorApplicationSchema>;

// ─────────────────────────── مؤشّر الملاءمة ───────────────────────────

export type FitSignal = { label: string; points: number; max: number };

const FOLLOWER_POINTS: Record<string, number> = {
  UNDER_500: 4,
  R500_2K: 10,
  R2K_10K: 16,
  R10K_50K: 20,
  OVER_50K: 22,
};
const GOAL_POINTS: Record<string, number> = { G1_4: 3, G5_9: 6, G10_19: 8, G20_PLUS: 9 };
const HOURS_POINTS: Record<string, number> = { H1_2: 3, H3_5: 7, H6_10: 9, H10_PLUS: 10 };
const RELATION_POINTS: Record<string, number> = { STUDIED: 10, FOLLOWER: 6, NEW: 3 };
const RELEVANT_AUDIENCES = new Set(['UNIVERSITY', 'GRADUATES', 'CAREER_SHIFT', 'TECH_PROS', 'SCHOOL']);
const TECH_TOPICS = new Set(['WEB', 'DATA', 'SECURITY', 'MOBILE', 'DESIGN', 'CLOUD', 'CAREER']);

/**
 * مؤشّر ملاءمة استرشادي (٠–١٠٠) يساعد الأدمن على ترتيب الطلبات — لا يقرّر
 * عنه. كل بند يظهر بنقاطه فيُفهم سبب الرقم، ولا يعتمد على ما لا يمكن
 * التحقق منه وحده: الرابط الأساسي يُفتح ويُراجع قبل القبول.
 */
export function ambassadorFit(answers: {
  followersRange?: string | null;
  audienceTypes?: readonly string[] | null;
  topics?: readonly string[] | null;
  platforms?: readonly string[] | null;
  hasPriorExperience?: boolean | null;
  etraRelation?: string | null;
  monthlyGoal?: string | null;
  weeklyHours?: string | null;
  promotionPlan?: string | null;
}): { score: number; level: 'HIGH' | 'MEDIUM' | 'LOW'; signals: FitSignal[] } {
  const audiences = answers.audienceTypes ?? [];
  const topics = answers.topics ?? [];
  const platforms = answers.platforms ?? [];
  const planLength = answers.promotionPlan?.trim().length ?? 0;
  const signals: FitSignal[] = [
    { label: 'حجم الجمهور', points: FOLLOWER_POINTS[answers.followersRange ?? ''] ?? 0, max: 22 },
    {
      label: 'جمهور يحتاج التعلّم التقني',
      points: Math.min(16, audiences.filter((a) => RELEVANT_AUDIENCES.has(a)).length * 6),
      max: 16,
    },
    {
      label: 'محتوى في مجالات إترا',
      points: Math.min(12, topics.filter((t) => TECH_TOPICS.has(t)).length * 4),
      max: 12,
    },
    { label: 'تنوّع القنوات', points: Math.min(8, platforms.length * 2), max: 8 },
    { label: 'خبرة سابقة في الترويج', points: answers.hasPriorExperience ? 6 : 0, max: 6 },
    { label: 'معرفته بإترا', points: RELATION_POINTS[answers.etraRelation ?? ''] ?? 0, max: 10 },
    { label: 'الوقت المتاح أسبوعياً', points: HOURS_POINTS[answers.weeklyHours ?? ''] ?? 0, max: 10 },
    { label: 'الهدف الشهري', points: GOAL_POINTS[answers.monthlyGoal ?? ''] ?? 0, max: 9 },
    { label: 'وضوح خطة الترويج', points: planLength >= 200 ? 7 : planLength >= 100 ? 5 : planLength >= 40 ? 3 : 0, max: 7 },
  ];
  const score = signals.reduce((sum, s) => sum + s.points, 0);
  return { score, level: score >= 65 ? 'HIGH' : score >= 40 ? 'MEDIUM' : 'LOW', signals };
}
