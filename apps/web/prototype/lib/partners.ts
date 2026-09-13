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
