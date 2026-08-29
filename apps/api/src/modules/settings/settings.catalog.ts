import { z } from 'zod';
import { BRAND } from '@etra/constants';

/**
 * كتالوج إعدادات المنصة — مصدر الحقيقة الوحيد.
 *
 * كل مفتاح يحمل مخطط zod وقيمة افتراضية ومجموعة، وعلامة `publicRead`
 * تحدّد ما يظهر للزوار (الأسعار واسم المتجر) مقابل ما يبقى للأدمن
 * (اسم البائع في الفاتورة). الجدول في القاعدة يحمل الفروق عن الافتراضي فقط،
 * فأي مفتاح جديد يعمل فوراً بلا هجرة.
 */

const sar = z.number().nonnegative().max(1_000_000);

export const SETTINGS_CATALOG = {
  // ⚠️ افتراضي فقط: الجدول في القاعدة يحمل الفروق، فإن كُتب صفّ لهذا المفتاح
  // فهو من يظهر في الإنتاج ولا يصله تعديل الكود.
  'store.name': {
    schema: z.string().trim().min(1).max(120),
    default: BRAND.legalName,
    group: 'store',
    publicRead: true,
    label: 'اسم المتجر',
  },
  'store.supportEmail': {
    schema: z.string().trim().email().or(z.literal('')),
    default: '',
    group: 'store',
    publicRead: true,
    label: 'بريد الدعم',
  },
  'plans.monthly.price': {
    schema: sar,
    default: 49,
    group: 'plans',
    publicRead: true,
    label: 'سعر الاشتراك الشهري (ر.س)',
  },
  'plans.monthly.name': {
    schema: z.string().trim().min(1).max(80),
    default: 'اشتراك شهري',
    group: 'plans',
    publicRead: true,
    label: 'اسم الخطة الشهرية',
  },
  'plans.yearly.price': {
    schema: sar,
    default: 499,
    group: 'plans',
    publicRead: true,
    label: 'سعر الاشتراك السنوي (ر.س)',
  },
  'plans.yearly.name': {
    schema: z.string().trim().min(1).max(80),
    default: 'اشتراك سنوي',
    group: 'plans',
    publicRead: true,
    label: 'اسم الخطة السنوية',
  },
  'auth.requireLoginOtp': {
    schema: z.boolean(),
    default: true,
    group: 'auth',
    publicRead: false,
    label: 'طلب رمز تحقق عند كل تسجيل دخول',
  },
  'finance.mentorSharePct': {
    schema: z.number().min(0).max(100),
    default: 40,
    group: 'finance',
    publicRead: false,
    label: 'حصة المرشد من إيراد دوراته (٪)',
  },
  'invoice.sellerName': {
    schema: z.string().trim().min(1).max(200),
    default: BRAND.legalName,
    group: 'invoice',
    publicRead: false,
    label: 'الاسم النظامي للبائع',
  },
} as const;

export type SettingKey = keyof typeof SETTINGS_CATALOG;

export type SettingValues = {
  [K in SettingKey]: z.infer<(typeof SETTINGS_CATALOG)[K]['schema']>;
};

export const SETTING_KEYS = Object.keys(SETTINGS_CATALOG) as SettingKey[];

export function isSettingKey(key: string): key is SettingKey {
  return Object.prototype.hasOwnProperty.call(SETTINGS_CATALOG, key);
}

/** مخطط جسم التحديث: كائن جزئي بمفاتيح الكتالوج فقط. */
export const updateSettingsSchema = z
  .object(
    Object.fromEntries(
      SETTING_KEYS.map((key) => [key, SETTINGS_CATALOG[key].schema.optional()]),
    ) as {
      [K in SettingKey]: z.ZodOptional<(typeof SETTINGS_CATALOG)[K]['schema']>;
    },
  )
  .strict()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'لا توجد إعدادات للتحديث',
  });

export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;
