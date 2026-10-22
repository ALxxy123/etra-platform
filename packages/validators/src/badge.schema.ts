import { z } from 'zod';
import { partialPatch } from './patch.js';

/**
 * مفردات محرّك الأوسمة ومخططات إدارته.
 *
 * القوائم هنا **مصدر واحد تشترك فيه الواجهة والخادم**. وضعها في
 * `@etra/validators` لا في كل طرف مقصود: لوحة الإدارة تبني قوائم الاختيار
 * منها، والخادم يتحقّق بها. ولو نُسخت لصار في الواجهة خيار لا يقبله الخادم —
 * والمستخدم يملأ النموذج كاملاً ثم يُرفض بلا سبب مفهوم.
 *
 * ويحرس تطابقها مع `schema.prisma` اختبارٌ في `badge-enums.spec.ts`.
 */

export const BADGE_RARITIES = [
  'COMMON',
  'RARE',
  'EPIC',
  'LEGENDARY',
  'FOUNDERS',
] as const;

export const BADGE_EVENT_TYPES = [
  'ACCOUNT_CREATED',
  'COURSE_COMPLETED',
  'MULTIPLE_COURSES',
  'BOOTCAMP_COMPLETED',
  'PROJECT_COMPLETED',
  'CERTIFICATE_EARNED',
  'FIRST_PURCHASE',
  'PURCHASE_COUNT',
  'EARLY_REGISTRATION',
  'ADMIN_CUSTOM',
] as const;

export const BADGE_CONDITION_TYPES = [
  'ALWAYS',
  'COMPLETED_BOOTCAMPS_COUNT',
  'CERTIFICATES_COUNT',
  'APPROVED_SUBMISSIONS_COUNT',
  'PAID_PAYMENTS_COUNT',
  'TOTAL_SPEND_SAR',
  'REGISTRATION_ORDER',
] as const;

export const BADGE_OPERATORS = [
  'EQ',
  'NEQ',
  'GT',
  'GTE',
  'LT',
  'LTE',
  'IN',
] as const;

/**
 * المقاييس النصّية — عليها المقارنة بالمساواة وحدها لها معنى.
 *
 * فارغة اليوم: المقياس النصّي الوحيد كان `EVENT_COURSE_KIND` وقد سقط مع حذف
 * الدورات. الثابت باقٍ لأنه عقد الواجهة (أي حقل شرط تعرض) والمحرّك (أي
 * مقارِنات تُقبل) معاً — وإسقاطه يعني إعادة كتابة الفرعين عند أول مقياس نصّي.
 */
export const TEXT_CONDITION_TYPES = [] as const satisfies readonly (typeof BADGE_CONDITION_TYPES)[number][];

export const badgeSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9-]+$/, 'المعرّف يقبل الأحرف اللاتينية الصغيرة والأرقام و - فقط');

const baseBadgeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: badgeSlugSchema,
  description: z.string().trim().max(500).optional(),
  /// رابط أيقونة مرفوعة عبر `/storage/file/upload`
  icon: z.string().trim().url().max(500).optional(),
  category: z.string().trim().max(80).optional(),
  rarity: z.enum(BADGE_RARITIES).default('COMMON'),
  active: z.boolean().default(true),
});

export const createBadgeSchema = baseBadgeSchema;
export const updateBadgeSchema = partialPatch(baseBadgeSchema);

export const createBadgeRuleSchema = z.object({
  badgeId: z.string().uuid(),
  eventType: z.enum(BADGE_EVENT_TYPES),
  conditionType: z.enum(BADGE_CONDITION_TYPES),
  operator: z.enum(BADGE_OPERATORS).default('GTE'),
  /**
   * نصّ دائماً — يُفسَّر حسب المقياس. `min(1)` لأن شرطاً بقيمة فارغة يفشل
   * التحقّق منه صامتاً فلا يُمنح الوسام أبداً، وهو أسوأ من رفضه هنا.
   */
  conditionValue: z.string().trim().min(1).max(200),
  active: z.boolean().default(true),
});

export const updateBadgeRuleSchema = partialPatch(createBadgeRuleSchema.omit({ badgeId: true }));

/** منح يدوي من لوحة الإدارة. */
export const awardBadgeSchema = z.object({
  userId: z.string().uuid(),
  badgeId: z.string().uuid(),
  reason: z.string().trim().max(300).optional(),
});

export type CreateBadgeInput = z.infer<typeof createBadgeSchema>;
export type UpdateBadgeInput = z.infer<typeof updateBadgeSchema>;
export type CreateBadgeRuleInput = z.infer<typeof createBadgeRuleSchema>;
export type UpdateBadgeRuleInput = z.infer<typeof updateBadgeRuleSchema>;
export type AwardBadgeInput = z.infer<typeof awardBadgeSchema>;
