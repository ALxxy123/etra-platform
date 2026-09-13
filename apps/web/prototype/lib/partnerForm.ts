/**
 * نموذج الشريك في لوحة الأدمن — التحقّق وبناء الحمولة.
 *
 * منفصل عن الشاشة لأن `vitest` هنا يطابق `.ts` دون `.tsx`، فما يُكتب في
 * الصفحة غير قابل للاختبار.
 */

import type { AdminPartner } from './partners'

export type PartnerFormValues = {
  name: string
  slug: string
  logoUrl: string
  websiteUrl: string
  bio: string
  published: boolean
}

export const EMPTY_PARTNER_FORM: PartnerFormValues = {
  name: '',
  slug: '',
  logoUrl: '',
  websiteUrl: '',
  bio: '',
  published: true,
}

export const PARTNER_BIO_MAX = 600

export function partnerToForm(partner: AdminPartner): PartnerFormValues {
  return {
    name: partner.name,
    slug: partner.slug,
    logoUrl: partner.logoUrl ?? '',
    websiteUrl: partner.websiteUrl ?? '',
    bio: partner.bio ?? '',
    published: partner.publishedAt !== null,
  }
}

/**
 * معرّف مقترح من الاسم. أسماء الجهات عربية غالباً فيخرج فارغاً — والأدمن
 * يكتبه حينها بنفسه؛ لا نخترع ترجمة صوتية قد تُحرج الجهة في رابطها.
 */
export function suggestPartnerSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

export function validatePartnerForm(form: PartnerFormValues): string | null {
  if (form.name.trim().length < 2) return 'اسم الجهة مطلوب (حرفان على الأقل).'
  if (!/^[a-z0-9-]{2,120}$/.test(form.slug.trim())) {
    return 'المعرّف يظهر في رابط صفحة الشريك: أحرف إنجليزية صغيرة وأرقام وشرطات.'
  }
  const website = form.websiteUrl.trim()
  if (website) {
    try {
      const url = new URL(website)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error()
    } catch {
      return 'رابط الموقع يجب أن يبدأ بـ https://'
    }
  }
  if (form.bio.trim().length > PARTNER_BIO_MAX) {
    return `النبذة لا تتجاوز ${PARTNER_BIO_MAX} حرف.`
  }
  return null
}

/**
 * الحمولة كما يقبلها `createPartnerSchema`. الفارغ يُرسل `null` لا نصّاً
 * فارغاً: الخادم يقرأ الغائب «لا تغيّره»، و`url()` يرفض النصّ الفارغ — فإزالة
 * شعار أو رابط لا تتمّ إلا بـ`null` صريحة.
 */
export function partnerPayload(form: PartnerFormValues) {
  const orNull = (value: string) => value.trim() || null
  return {
    name: form.name.trim(),
    slug: form.slug.trim(),
    logoUrl: orNull(form.logoUrl),
    websiteUrl: orNull(form.websiteUrl),
    bio: orNull(form.bio),
    published: form.published,
  }
}
