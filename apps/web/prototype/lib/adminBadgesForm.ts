import { TEXT_CONDITION_TYPES } from '@etra/validators'
import type { BadgeRarity } from './badgesData'

/**
 * منطق نماذج إدارة الأوسمة — مستخرَج من `pages/adminBadges.tsx` ليكون قابلاً
 * للاختبار: `vitest` هنا يطابق `.ts` دون `.tsx`، فما يبقى في المكوّن لا
 * يغطّيه اختبار.
 *
 * وما يُختبر هنا هو بالضبط ما يُفسد وساماً بصمت: قيمة شرط غير رقمية على
 * مقياس عددي تجعل الوسام لا يُمنح أبداً بلا رسالة خطأ في أي مكان.
 */

export type AdminBadge = {
  id: string
  name: string
  slug: string
  description?: string | null
  icon?: string | null
  category?: string | null
  rarity: BadgeRarity
  active: boolean
  _count?: { rules: number; awards: number }
}

export type AdminBadgeRule = {
  id: string
  badgeId: string
  eventType: string
  conditionType: string
  operator: string
  conditionValue: string
  active: boolean
}

export type BadgeForm = {
  name: string
  slug: string
  description: string
  icon: string
  category: string
  rarity: BadgeRarity
  active: boolean
}

export type RuleForm = {
  eventType: string
  conditionType: string
  operator: string
  conditionValue: string
  active: boolean
}

export const EVENT_LABEL: Record<string, string> = {
  ACCOUNT_CREATED: 'إنشاء الحساب',
  COURSE_COMPLETED: 'إكمال دورة',
  MULTIPLE_COURSES: 'إكمال عدة دورات',
  BOOTCAMP_COMPLETED: 'إكمال معسكر',
  PROJECT_COMPLETED: 'إنجاز مشروع',
  CERTIFICATE_EARNED: 'نيل شهادة',
  FIRST_PURCHASE: 'أول عملية شراء',
  PURCHASE_COUNT: 'عدد المشتريات',
  EARLY_REGISTRATION: 'التسجيل المبكر',
  ADMIN_CUSTOM: 'منح يدوي من الإدارة',
}

export const CONDITION_LABEL: Record<string, string> = {
  ALWAYS: 'بمجرّد وقوع الحدث',
  COMPLETED_COURSES_COUNT: 'عدد الدورات المكتملة',
  COMPLETED_BOOTCAMPS_COUNT: 'عدد المعسكرات المكتملة',
  CERTIFICATES_COUNT: 'عدد الشهادات',
  APPROVED_SUBMISSIONS_COUNT: 'عدد المشاريع المصحَّحة',
  PAID_PAYMENTS_COUNT: 'عدد المشتريات المدفوعة',
  TOTAL_SPEND_SAR: 'إجمالي الإنفاق (ريال)',
  REGISTRATION_ORDER: 'ترتيب التسجيل في المنصة',
  EVENT_COURSE_KIND: 'نوع الدورة في الحدث',
}

export const OPERATOR_LABEL: Record<string, string> = {
  EQ: 'يساوي',
  NEQ: 'لا يساوي',
  GT: 'أكبر من',
  GTE: 'أكبر من أو يساوي',
  LT: 'أصغر من',
  LTE: 'أصغر من أو يساوي',
  IN: 'ضمن القائمة',
}

/** هل هذا المقياس نصّي؟ عليه المساواة وحدها لها معنى. */
export function isTextCondition(conditionType: string): boolean {
  return (TEXT_CONDITION_TYPES as readonly string[]).includes(conditionType)
}

/** تلميح تحت حقل القيمة يشرح ما يُكتب فيه. */
export function conditionHint(conditionType: string): string {
  if (conditionType === 'ALWAYS') return 'أي قيمة — الشرط يمرّ دائماً. اكتب ١.'
  if (conditionType === 'EVENT_COURSE_KIND') {
    return 'COURSE أو BOOTCAMP أو WORKSHOP'
  }
  if (conditionType === 'REGISTRATION_ORDER') {
    return 'مثال: ٥٠ مع «أصغر من أو يساوي» = أول ٥٠ مشتركاً'
  }
  if (conditionType === 'TOTAL_SPEND_SAR') return 'المبلغ بالريال، مثال: 1000'
  return 'رقم، مثال: 5'
}

/** يشتقّ معرّفاً لاتينياً من الاسم — العربي لا يمرّ من `^[a-z0-9-]+$`. */
export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

export function validateBadgeForm(form: BadgeForm): string | null {
  if (form.name.trim().length < 2) return 'اسم الوسام مطلوب (حرفان على الأقل).'
  if (!/^[a-z0-9-]{2,64}$/.test(form.slug.trim())) {
    return 'المعرّف يجب أن يكون أحرفاً إنجليزية صغيرة وأرقاماً وشرطات.'
  }
  if (form.icon.trim() && !/^https?:\/\//i.test(form.icon.trim())) {
    return 'رابط الأيقونة يجب أن يبدأ بـ http أو https.'
  }
  return null
}

export function badgePayload(form: BadgeForm) {
  return {
    name: form.name.trim(),
    slug: form.slug.trim(),
    // النصّ الفارغ يُرسَل undefined لا '' — الخادم يرفض '' كرابط غير صالح.
    description: form.description.trim() || undefined,
    icon: form.icon.trim() || undefined,
    category: form.category.trim() || undefined,
    rarity: form.rarity,
    active: form.active,
  }
}

export function validateRuleForm(form: RuleForm): string | null {
  const value = form.conditionValue.trim()
  if (!value) return 'قيمة الشرط مطلوبة.'

  if (form.operator === 'IN') {
    const parts = value.split(',').map((p) => p.trim()).filter(Boolean)
    if (parts.length === 0) return 'اكتب قيمة واحدة على الأقل مفصولة بفواصل.'
    return null
  }

  if (isTextCondition(form.conditionType)) {
    // «أكبر من» بين نصّين بلا معنى — القاعدة تُحفظ ولا تمرّ أبداً، وهو عطب
    // صامت لا يظهر إلا بسؤال «لماذا لا يُمنح هذا الوسام؟».
    if (!['EQ', 'NEQ'].includes(form.operator)) {
      return 'هذا المقياس نصّي — استخدم «يساوي» أو «لا يساوي» أو «ضمن القائمة».'
    }
    return null
  }

  // مقياس عددي: قيمة غير رقمية تجعل الشرط يسقط دائماً بلا إنذار.
  if (!Number.isFinite(Number(value))) {
    return 'هذا المقياس عددي — اكتب رقماً.'
  }
  if (Number(value) < 0) return 'القيمة لا تكون سالبة.'
  return null
}

export function rulePayload(form: RuleForm) {
  return {
    eventType: form.eventType,
    conditionType: form.conditionType,
    operator: form.operator,
    conditionValue: form.conditionValue.trim(),
    active: form.active,
  }
}
