/**
 * أنواع الأوسمة ودوال عرضها — خالصة بلا نداء شبكة، فهي وحدها القابلة
 * للاختبار (vitest هنا يطابق `.ts` دون `.tsx`).
 *
 * ⚠️ **تنبيه تسمية:** `components/Badge/Badge.tsx` في هذا المستودع هو **شارة
 * الحالة** (نجح/معلّق/مرفوض) لا وسام الإنجاز. لذلك يحمل هذا الملف ومكوّناته
 * اسم `AchievementBadge`، وإلا التبس الاستيراد في كل شاشة.
 */

export type BadgeRarity =
  | 'COMMON'
  | 'RARE'
  | 'EPIC'
  | 'LEGENDARY'
  | 'FOUNDERS'

export type ApiBadge = {
  id: string
  name: string
  slug: string
  description?: string | null
  icon?: string | null
  category?: string | null
  rarity: BadgeRarity
}

export type ApiUserBadge = {
  id: string
  badgeId: string
  awardedAt: string
  awardReason?: string | null
  badge: ApiBadge
}

/** ثابت على مستوى الوحدة لا `[]` مضمّنة — مرجع ثابت يمنع إعادة الجلب. */
export const NO_BADGES: ApiUserBadge[] = []
export const NO_CATALOGUE: ApiBadge[] = []

export const RARITY_LABEL: Record<BadgeRarity, string> = {
  COMMON: 'شائع',
  RARE: 'نادر',
  EPIC: 'ملحمي',
  LEGENDARY: 'أسطوري',
  FOUNDERS: 'المؤسِّسون',
}

/** درجات الشارة في نظام التصميم القائم — لا ألوان جديدة. */
export type BadgeTone = 'gray' | 'info' | 'brand' | 'warning' | 'success'

const RARITY_TONE: Record<BadgeRarity, BadgeTone> = {
  COMMON: 'gray',
  RARE: 'info',
  EPIC: 'brand',
  LEGENDARY: 'warning',
  FOUNDERS: 'success',
}

/**
 * درجة لون الندرة. الندرة المجهولة (أُضيفت في الخادم ولم تُعرَف هنا) تُعرض
 * رمادية بدل الانهيار — عرض وسام بلون خاطئ أهون من شاشة فارغة.
 */
export function rarityTone(rarity: string): BadgeTone {
  return RARITY_TONE[rarity as BadgeRarity] ?? 'gray'
}

export function rarityLabel(rarity: string): string {
  return RARITY_LABEL[rarity as BadgeRarity] ?? rarity
}

/**
 * تاريخ نيل الوسام بالعربية بتقويم ميلادي وتوقيت الرياض — نفس إعدادات بقيّة
 * المنصة، فلا يظهر تاريخان بصيغتين في شاشة واحدة.
 *
 * التاريخ غير الصالح يُرجع نصاً فارغاً لا «Invalid Date»: الوسام يبقى ظاهراً
 * بلا تاريخ، وهو أهون من عبارة إنجليزية مكسورة وسط واجهة عربية.
 */
export function formatAwardedAt(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('ar-SA', {
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
    numberingSystem: 'arab',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date)
}

/**
 * يجمع الأوسمة حسب التصنيف. ما لا تصنيف له يقع تحت «أوسمة عامة» بدل أن
 * يُخفى — الوسام الذي ناله المستخدم يجب أن يراه مهما كان إعداده ناقصاً.
 */
export function groupByCategory(
  awards: ApiUserBadge[],
): { category: string; awards: ApiUserBadge[] }[] {
  const groups = new Map<string, ApiUserBadge[]>()
  for (const award of awards) {
    const key = award.badge.category?.trim() || 'أوسمة عامة'
    const existing = groups.get(key)
    if (existing) existing.push(award)
    else groups.set(key, [award])
  }
  return [...groups].map(([category, list]) => ({ category, awards: list }))
}

/**
 * الحروف الظاهرة حين لا أيقونة للوسام.
 *
 * مشتقّة من الاسم لا عشوائية: العشوائية تعطي الوسام الواحد شكلاً مختلفاً في
 * كل تحميل، فيبدو كأنه وسام آخر.
 */
export function badgeInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '؟'
  if (words.length === 1) return words[0]!.slice(0, 2)
  return `${words[0]![0]}${words[1]![0]}`
}

/** أوسمة الكتالوج التي لم ينلها المستخدم بعد — يراها هدفاً لا فراغاً. */
export function lockedBadges(
  catalogue: ApiBadge[],
  awards: ApiUserBadge[],
): ApiBadge[] {
  const owned = new Set(awards.map((award) => award.badgeId))
  return catalogue.filter((badge) => !owned.has(badge.id))
}
