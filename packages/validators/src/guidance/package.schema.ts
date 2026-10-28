import { z } from 'zod';
import { partialPatch } from '../patch.js';
import { GUIDANCE_TRACK_FAMILIES, type GuidanceTrackFamily } from './catalog.schema.js';

/**
 * الباقات ومحرّك الاستحقاقات — §08 و§12 من الوثيقة، و§2.1–2.2 من الخطة.
 *
 * - الفرق بين الباقات **مفاتيح استحقاق** مركزية، لا شروط باسم الباقة في الكود.
 * - كل اشتراك يحفظ لقطة استحقاقاته عند الشراء؛ تعديل الباقة إصدار جديد لا يمسّ
 *   القائم.
 * - المفتاح «العدّاد» له رصيد ودفتر استهلاك؛ «الحدّ» و«الميزة» قيمتان في اللقطة.
 */

export const GUIDANCE_PACKAGE_TIERS = ['BASIC', 'PRO', 'ULTIMATE'] as const;
export type GuidancePackageTier = (typeof GUIDANCE_PACKAGE_TIERS)[number];

export const GUIDANCE_PACKAGE_TIER_LABELS: Record<GuidancePackageTier, string> = {
  BASIC: 'Basic',
  PRO: 'Pro',
  ULTIMATE: 'Ultimate',
};

/**
 * المزايا التي تتجمّع تحتها المفاتيح، وهل هي **مفعّلة فعلاً** في الإصدار القابل
 * للشراء (AC-16). مفتاحٌ ميزته غير مفعّلة لا يُنشر في باقة ولا يُعرض.
 *
 * - `mentoring` و`projects`: نواة الإرشاد (الجلسات والمراجعة) — تُبنى في المرحلة ٢
 *   قبل أي بيع، والإرشاد كله خلف مفتاح الإيقاف حتى ذلك.
 * - `messaging`: أسئلة الطالب لمرشده بمستوى خدمة معلن (المرحلة ٤د) — مفعّلة.
 * - `career` و`labs`: خدمات مهنية ولابات — لا تُعرض قبل تشغيلها واجتياز بوابة الأمن.
 */
export const GUIDANCE_FEATURES = {
  mentoring: { label: 'الإرشاد والجلسات', available: true },
  projects: { label: 'المشاريع والمراجعة', available: true },
  messaging: { label: 'المراسلة المباشرة', available: true },
  mentor_switch: { label: 'طلب تغيير المرشد للملاءمة', available: false },
  career: { label: 'الخدمات المهنية', available: false },
  lab_workspace: { label: 'مساحات اللابات والتسليم', available: true },
  labs: { label: 'موارد حوسبة اللابات المستضافة', available: false },
} as const;
export type GuidanceFeatureKey = keyof typeof GUIDANCE_FEATURES;

/** العرض الكامل مؤجل حتى تعمل الخدمات الموعودة؛ لا يمسّ اشتراكاً سبق بيعه. */
export function isGuidancePackageTierAvailable(tier: GuidancePackageTier): boolean {
  const required: GuidanceFeatureKey[] = tier === 'ULTIMATE' ? ['career', 'mentor_switch'] : [];
  return required.every((feature) => GUIDANCE_FEATURES[feature].available);
}

type EntitlementDef = {
  /** counter: رصيد يُحجز ويُستهلك · limit: قيمة رقمية · flag: متاح/غير متاح */
  kind: 'counter' | 'limit' | 'flag';
  feature: GuidanceFeatureKey;
  label: string;
  unit?: string;
  max: number;
};

export const GUIDANCE_ENTITLEMENTS = {
  'mentor.sessions.total': { kind: 'counter', feature: 'mentoring', label: 'جلسات إرشاد مباشرة', unit: 'جلسة', max: 20 },
  'mentor.session_minutes': { kind: 'limit', feature: 'mentoring', label: 'مدة الجلسة', unit: 'دقيقة', max: 120 },
  'mentor.response_business_hours': { kind: 'limit', feature: 'mentoring', label: 'الرد على أسئلة المراحل خلال', unit: 'ساعة عمل', max: 120 },
  'mentor.switch_requests': { kind: 'counter', feature: 'mentor_switch', label: 'طلب تغيير المرشد', unit: 'مرة', max: 3 },
  'mentor.direct_messaging': { kind: 'flag', feature: 'messaging', label: 'مراسلة مباشرة مع المرشد', max: 1 },
  'project.resubmission_cycles': { kind: 'counter', feature: 'projects', label: 'دورات تعديل وإعادة تسليم', unit: 'دورة', max: 10 },
  'project.defense': { kind: 'flag', feature: 'projects', label: 'جلسة دفاع عن المشروع النهائي', max: 1 },
  'career.mock_interview': { kind: 'counter', feature: 'career', label: 'مقابلة تجريبية', unit: 'مقابلة', max: 3 },
  'career.portfolio_review': { kind: 'counter', feature: 'career', label: 'مراجعة الملف المهني والـPortfolio', unit: 'مراجعة', max: 3 },
  'labs.workspace_access': { kind: 'flag', feature: 'lab_workspace', label: 'مساحة لابات وتحرير وتسليم مع مراجعة المرشد', max: 1 },
  'labs.credit_limit': { kind: 'counter', feature: 'labs', label: 'رصيد اللابات', unit: 'وحدة', max: 5000 },
  'labs.concurrent_sessions': { kind: 'limit', feature: 'labs', label: 'جلسات لاب متزامنة', unit: 'جلسة', max: 3 },
  'labs.post_access_days': { kind: 'limit', feature: 'lab_workspace', label: 'وصول مساحة اللابات بعد نهاية المسار دون خدمات المرشد', unit: 'يوم', max: 90 },
} as const satisfies Record<string, EntitlementDef>;

export type GuidanceEntitlementKey = keyof typeof GUIDANCE_ENTITLEMENTS;
export const GUIDANCE_ENTITLEMENT_KEYS = Object.keys(GUIDANCE_ENTITLEMENTS) as [
  GuidanceEntitlementKey,
  ...GuidanceEntitlementKey[],
];

export function entitlementDef(key: GuidanceEntitlementKey): EntitlementDef {
  return GUIDANCE_ENTITLEMENTS[key];
}

/** هل يُباع ويُعرض هذا المفتاح الآن؟ (AC-16) */
export function isEntitlementAvailable(key: GuidanceEntitlementKey): boolean {
  return GUIDANCE_FEATURES[GUIDANCE_ENTITLEMENTS[key].feature].available;
}

export const guidanceEntitlementSchema = z.object({
  key: z.enum(GUIDANCE_ENTITLEMENT_KEYS),
  value: z.number().int().min(0),
});
export type GuidanceEntitlement = z.infer<typeof guidanceEntitlementSchema>;

export const guidanceEntitlementListSchema = z
  .array(guidanceEntitlementSchema)
  .max(GUIDANCE_ENTITLEMENT_KEYS.length)
  .superRefine((list, ctx) => {
    const seen = new Set<string>();
    list.forEach((item, index) => {
      const def = GUIDANCE_ENTITLEMENTS[item.key];
      if (seen.has(item.key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'key'], message: 'المفتاح مكرّر' });
      }
      seen.add(item.key);
      if (item.value > def.max) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'value'], message: `الحدّ الأعلى ${def.max}` });
      }
      if (def.kind === 'flag' && item.value > 1) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'value'], message: 'الميزة ٠ أو ١' });
      }
    });
  });

const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'حروف إنجليزية صغيرة وأرقام وشرطات فقط');

export const createGuidancePackageSchema = z.object({
  slug: slugSchema,
  name: z.string().trim().min(2).max(80),
  tier: z.enum(GUIDANCE_PACKAGE_TIERS),
  description: z.string().trim().max(500).optional(),
  sortOrder: z.number().int().min(0).max(100).default(0),
});
export type CreateGuidancePackageInput = z.infer<typeof createGuidancePackageSchema>;

export const updateGuidancePackageSchema = partialPatch(
  createGuidancePackageSchema.pick({ name: true, description: true, sortOrder: true }),
);
export type UpdateGuidancePackageInput = z.infer<typeof updateGuidancePackageSchema>;

/** سعر بالريال: ريال على الأقل (حدّ البوابة)، وهللتان على الأكثر. */
const sarPriceSchema = z
  .number()
  .min(1, 'أقل سعر ريال واحد')
  .max(100_000)
  .refine((v) => Math.round(v * 100) === v * 100, 'هللتان على الأكثر');

/**
 * سعر الباقة في مجال بعينه (مجال المسار: البرمجة، تحليل البيانات…). المجال بلا
 * سعر خاص يأخذ السعر الأساسي. جزء من الإصدار: تغييره إصدار جديد، ومن اشترك قبله
 * على سعره.
 */
export const guidanceDomainPriceSchema = z.object({
  family: z.enum(GUIDANCE_TRACK_FAMILIES),
  price: sarPriceSchema,
});
export type GuidanceDomainPrice = z.infer<typeof guidanceDomainPriceSchema>;

export const guidanceDomainPriceListSchema = z
  .array(guidanceDomainPriceSchema)
  .max(GUIDANCE_TRACK_FAMILIES.length)
  .superRefine((list, ctx) => {
    const seen = new Set<string>();
    list.forEach((item, index) => {
      if (seen.has(item.family)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'family'], message: 'المجال مكرّر' });
      }
      seen.add(item.family);
    });
  });

/** السعر الفعلي للباقة في مجال المسار — مصدر واحد للخادم والواجهة. */
export function effectivePackagePrice(
  basePrice: number,
  domainPrices: readonly GuidanceDomainPrice[] | null | undefined,
  family: GuidanceTrackFamily,
): number {
  return domainPrices?.find((d) => d.family === family)?.price ?? basePrice;
}

export const GUIDANCE_BILLING_MODELS = ['LEGACY_FIXED_TERM', 'MONTHLY'] as const;
export type GuidanceBillingModel = (typeof GUIDANCE_BILLING_MODELS)[number];
export const guidanceTrackPriceListSchema = z.array(z.object({ trackId: z.string().uuid(), price: sarPriceSchema })).max(500)
  .refine((items) => new Set(items.map((p) => p.trackId)).size === items.length, 'المسار مكرّر');
export type GuidanceTrackPrice = z.infer<typeof guidanceTrackPriceListSchema>[number];

export const guidanceTrackOfferSchema = z.object({
  trackId: z.string().uuid(), price: sarPriceSchema.optional(), entitlements: guidanceEntitlementListSchema.optional(),
}).strict();
export const guidanceTrackOfferListSchema = z.array(guidanceTrackOfferSchema).max(500)
  .refine((items) => new Set(items.map((p) => p.trackId)).size === items.length, 'المسار مكرّر في العروض');
export type GuidanceTrackOffer = z.infer<typeof guidanceTrackOfferSchema>;

/** Single source for the advertised and server-frozen per-track commercial offer. */
export function effectiveGuidanceTrackOffer(version: { price: number; domainPrices?: readonly GuidanceDomainPrice[]; perTrackPrices?: readonly GuidanceTrackPrice[]; perTrackOffers?: readonly GuidanceTrackOffer[]; entitlements: unknown }, trackId: string, family: GuidanceTrackFamily) {
  const override = version.perTrackOffers?.find((o) => o.trackId === trackId);
  return {
    price: override?.price ?? version.perTrackPrices?.find((p) => p.trackId === trackId)?.price ?? effectivePackagePrice(version.price, version.domainPrices, family),
    entitlements: override?.entitlements ?? guidanceEntitlementListSchema.parse(version.entitlements),
  };
}

/** محتوى إصدار الباقة — يُحرَّر مسودةً، ويُجمَّد بالنشر. */
export const guidancePackageVersionContentSchema = z.object({
  /** السعر الأساسي بالريال — لكل مجال بلا سعر خاص. */
  price: sarPriceSchema,
  domainPrices: guidanceDomainPriceListSchema.default([]),
  durationWeeks: z.number().int().min(1).max(52),
  billingModel: z.enum(GUIDANCE_BILLING_MODELS).optional(),
  perTrackPrices: guidanceTrackPriceListSchema.optional(),
  perTrackOffers: guidanceTrackOfferListSchema.optional(),
  creditRolloverPolicy: z.enum(['EXPIRE_UNUSED', 'CARRY_OVER']).nullable().optional(),
  summary: z.string().trim().min(10).max(500),
  /** المخرج المتوقع — «Mini Project أو Artifact يعالج فجوة محددة». */
  outcome: z.string().trim().min(5).max(300),
  entitlements: guidanceEntitlementListSchema,
});
export type GuidancePackageVersionContent = z.infer<typeof guidancePackageVersionContentSchema>;

export const setGuidanceTrackCapacitySchema = z.object({
  /** المقاعد المفتوحة للاشتراكات القائمة على المسار؛ `null` بلا حدّ. */
  capacity: z.number().int().min(0).max(10_000).nullable(),
});
export type SetGuidanceTrackCapacityInput = z.infer<typeof setGuidanceTrackCapacitySchema>;

/** نص عقد التنفيذ البديل؛ تغييره يستلزم إصداراً جديداً وقبولاً جديداً قبل الشراء. */
export const GUIDANCE_LAB_POLICY = {
  version: 'workspace-r1-2026-10-26',
  title: 'حدود تنفيذ اللابات في هذا الإصدار',
  paragraphs: [
    'تشمل الباقة مساحة لتحرير ملفات اللاب وحفظها وتسليمها ومراجعة المرشد أثناء مدة الإرشاد؛ نتيجة التنفيذ في المتصفح لا تمنح نجاحاً أو شهادة تلقائياً.',
    'مشاريع Backend تعمل على جهازك أو في بيئة خارجية تختارها وفق تعليمات المسار. دفاتر Python التي تحتاج مكتبات علمية تعمل في Colab أو Jupyter؛ تنقل آخر تعديلاتك بتنزيل الملف ورفعه يدوياً، ولا توجد مزامنة تلقائية مع Google.',
    'تشغيل JavaScript وTypeScript وPython الأساسي وSQLite داخل المتصفح محدود بالبيئة والموارد المتاحة. طرفية Linux ومحاكي الشبكات أدوات تدريبية وليسا Linux أو أجهزة شبكات حقيقية. لا تشمل الباقة خادم Backend أو GPU أو موارد سحابية محجوزة.',
    'معاينات الواجهات الخارجية اختيارية وتطلب موافقتك قبل إرسال الكود إلى مزودها. قد تحتاج الأدوات الخارجية إلى إنترنت وحساب خاص بك؛ لا تضع أسراراً أو بيانات خاصة في ملفات التدريب.',
    'الوصول الإضافي لمساحة اللابات بعد نهاية المسار، إن ظهر في استحقاقات الباقة، لا يمدد الجلسات أو المراسلات أو مهلة رد المرشد. تبقى أدلة التسليم والتقارير وفق سياسة الاحتفاظ المعلنة.',
  ],
} as const;

export function hasGuidanceWorkspaceAccess(entitlements: unknown): boolean {
  const parsed = guidanceEntitlementListSchema.safeParse(entitlements);
  return parsed.success && parsed.data.some((e) => e.key === 'labs.workspace_access' && e.value === 1);
}

export const guidanceCheckoutSchema = z.object({
  packageId: z.string().uuid(),
  trackId: z.string().uuid(),
  /** مفتاح منع التكرار من المتصفّح — نقرتان على «ادفع» دفعة واحدة. */
  checkoutKey: z.string().uuid(),
  /** الإقرار الصريح بالنسخة المعروضة، مطلوب خادمياً إذا شملت الباقة مساحة اللابات. */
  labPolicyVersion: z.literal(GUIDANCE_LAB_POLICY.version).optional(),
});
export type GuidanceCheckoutInput = z.infer<typeof guidanceCheckoutSchema>;

export const joinGuidanceWaitlistSchema = z.object({
  trackId: z.string().uuid(),
  packageId: z.string().uuid().optional(),
});
export type JoinGuidanceWaitlistInput = z.infer<typeof joinGuidanceWaitlistSchema>;

export const GUIDANCE_ENROLLMENT_STATUSES = [
  'PENDING_PAYMENT',
  'PENDING_MATCH',
  'DIAGNOSIS',
  'ACTIVE',
  'PAUSED',
  'COMPLETED',
  'EXPIRED',
  'CANCELLED',
] as const;
export type GuidanceEnrollmentStatus = (typeof GUIDANCE_ENROLLMENT_STATUSES)[number];

export const GUIDANCE_ENROLLMENT_STATUS_LABELS: Record<GuidanceEnrollmentStatus, string> = {
  PENDING_PAYMENT: 'بانتظار الدفع',
  PENDING_MATCH: 'بانتظار تعيين المرشد',
  DIAGNOSIS: 'التشخيص',
  ACTIVE: 'نشط',
  PAUSED: 'موقوف مؤقتاً',
  COMPLETED: 'مكتمل',
  EXPIRED: 'انتهت المدة',
  CANCELLED: 'ملغى',
};
