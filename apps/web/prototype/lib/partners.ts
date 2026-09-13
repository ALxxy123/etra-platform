/**
 * شركاء المعسكرات كما يعيدهم الخادم.
 *
 * الصياغة («بالشراكة مع»، «برعاية»…) من `@etra/validators` لا نصّاً هنا:
 * هي نفسها في وسوم المشاركة وفي الشهادة، وافتراقها يعني معسكراً «بالتعاون
 * مع» في صفحته و«برعاية» في شهادته.
 */

import {
  MAX_BOOTCAMP_PARTNERS,
  PARTNERSHIP_LABELS,
  PARTNERSHIP_TYPE_NAMES,
  PARTNERSHIP_TYPES,
  partnershipLine,
  type PartnershipType,
} from '@etra/validators'

export {
  MAX_BOOTCAMP_PARTNERS,
  PARTNERSHIP_LABELS,
  PARTNERSHIP_TYPE_NAMES,
  PARTNERSHIP_TYPES,
  partnershipLine,
}
export type { PartnershipType }

/** شريك على معسكر — `BootcampPartnerView` في الخادم. */
export type BootcampPartner = {
  id: string
  slug: string
  name: string
  logoUrl: string | null
  websiteUrl: string | null
  bio: string | null
  type: PartnershipType
  /** له صفحة عامة تُربط. المؤرشف يُعرض بلا رابط. */
  hasPage: boolean
}

/** الشريك في لوحة الأدمن — صفّ `partners` كاملاً ومعه عدد معسكراته. */
export type AdminPartner = {
  id: string
  slug: string
  name: string
  logoUrl: string | null
  websiteUrl: string | null
  bio: string | null
  publishedAt: string | null
  archivedAt: string | null
  bootcampCount: number
}

/** الحرفان الأولان لشريك بلا شعار — بلاطة لا صورة مكسورة. */
export function partnerInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = words.length > 1 ? [words[0]![0], words[1]![0]] : [...(words[0] ?? '')].slice(0, 2)
  return letters.join('')
}

/**
 * `rel` رابط موقع الشريك. `sponsored` للرعاية كما تطلبه محرّكات البحث للروابط
 * المدفوعة، و`noopener` دائماً لأن الرابط يُفتح في نافذة جديدة.
 */
export function partnerLinkRel(type: PartnershipType): string {
  return type === 'SPONSORSHIP' ? 'noopener noreferrer sponsored' : 'noopener noreferrer'
}

/** الشريك في القائمة العامة `GET /partners` — `PublicPartnerListItem` في الخادم. */
export type PublicPartner = {
  id: string
  slug: string
  name: string
  logoUrl: string | null
  websiteUrl: string | null
  bio: string | null
  bootcampCount: number
}

/** شريك في معرض الشركاء — من الخادم أو من القائمة الثابتة. */
export type ShowcasePartner = {
  key: string
  name: string
  logoUrl: string | null
  bio: string | null
  websiteUrl: string | null
  /** صفحة الشريك داخل إترا — للشركاء المُدارين من اللوحة وحدهم. */
  pagePath: string | null
  /** `null` للشريك الثابت: لا يعرف الخادم معسكراته فلا يُدّعى له عدد. */
  bootcampCount: number | null
  /** شعار فاتح يختفي على البلاطة البيضاء — يُعرض على أرضية داكنة. */
  logoOnDark: boolean
}

/**
 * شركاء إترا الثابتون — شعاراتهم أصول تحت `apps/web/public/`.
 *
 * كانوا قائمة «شركاء النجاح» في صفحة «عن إترا» قبل سجلّ الشركاء. يبقون هنا
 * كي لا تختفي شعاراتهم من الموقع لحظة النشر قبل أن يُضافوا من اللوحة؛ ومتى
 * أُضيف أحدهم باسمه نفسه حلّت نسخة اللوحة محلّه (`showcasePartners`).
 */
export const FEATURED_PARTNERS: ShowcasePartner[] = [
  { key: 'featured-jada30', name: 'جادة ٣٠', logoUrl: '/partner-jada30.jpeg' },
  { key: 'featured-maia', name: 'مايا — تحالف المدينة للذكاء الاصطناعي', logoUrl: '/partner-maia.jpeg' },
  { key: 'featured-bank', name: 'بنك التنمية الاجتماعية', logoUrl: '/partner-bank.jpeg' },
  // شعار CranL أبيض — كان على رقاقة داكنة في «عن إترا» وإلا لا يُرى.
  { key: 'featured-cranl', name: 'CranL', logoUrl: '/cranl-light.png', logoOnDark: true },
].map((partner) => ({
  logoOnDark: false,
  ...partner,
  bio: null,
  websiteUrl: null,
  pagePath: null,
  bootcampCount: null,
}))

/** توحيد الاسم للمطابقة: الهمزات والتاء المربوطة والتشكيل والمسافات. */
export function normalizePartnerName(name: string): string {
  return name
    .split('—')[0]!
    .trim()
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ً-ْ]/g, '')
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/\s+/g, ' ')
}

/**
 * معرض الشركاء: الثابتون أوّلاً ثم المُدارون من اللوحة، بلا ازدواج.
 *
 * الشريك المُضاف من اللوحة باسم شريك ثابت يحلّ محلّه في موضعه — نسخته هي
 * التي يحرّرها الأدمن ولها صفحة ومعسكرات.
 */
export function showcasePartners(fromBackend: readonly PublicPartner[]): ShowcasePartner[] {
  const managed = fromBackend.map<ShowcasePartner>((partner) => ({
    key: partner.id,
    name: partner.name,
    logoUrl: partner.logoUrl,
    bio: partner.bio,
    websiteUrl: partner.websiteUrl,
    pagePath: `/partners/${partner.slug}`,
    bootcampCount: partner.bootcampCount,
    logoOnDark: false,
  }))
  const byName = new Map(managed.map((partner) => [normalizePartnerName(partner.name), partner]))
  const used = new Set<string>()
  const featured = FEATURED_PARTNERS.map((partner) => {
    const replacement = byName.get(normalizePartnerName(partner.name))
    if (!replacement) return partner
    used.add(replacement.key)
    return replacement
  })
  return [...featured, ...managed.filter((partner) => !used.has(partner.key))]
}
