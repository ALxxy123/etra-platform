/**
 * مقالات المدوّنة كما يعيدها الخادم.
 *
 * ## العطل الذي عالجه هذا الملف
 *
 * كانت المدوّنة العامة تقرأ `BLOG_POSTS` من `fixtures/` — مقالات تجريبية
 * مكتوبة في الشيفرة. فالأدمن يكتب مقالاً من `/admin/blog` وينشره **ولا يراه
 * زائر واحد**؛ يرى مقالات لم تُكتب له.
 *
 * ## ما لا يعرفه الخادم لا يُعرض
 *
 * البيانات الثابتة كانت أغنى: كتل محتوى مبنيّة، وعنوان SEO ووصفه، ووقت
 * قراءة، وسمة تمييز، ونبذة عن الكاتب. والمخطط لا يحمل منها شيئاً.
 *
 * فما يمكن **اشتقاقه بصدق** يُشتقّ (وقت القراءة من عدد الكلمات)، وما لا
 * يُعرف يُترك: لا عنوان SEO مختلقاً، ولا نبذة كاتب مؤلَّفة. وهذه القاعدة
 * نفسها التي منعت تلفيق «منصة إترا» مدرّباً لكل دورة.
 */

export type BlogAuthor = {
  fullName?: string | null
  avatarUrl?: string | null
}

export type BlogCategory = {
  id: string
  name: string
  slug?: string | null
}

export type ApiBlogPost = {
  id: string
  title: string
  slug: string
  excerpt?: string | null
  content: string
  coverImageUrl?: string | null
  publishedAt?: string | null
  viewCount?: number
  author?: BlogAuthor | null
  category?: BlogCategory | null
}

export type BlogPage = {
  items: ApiBlogPost[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export const EMPTY_BLOG_PAGE: BlogPage = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 10,
  totalPages: 0,
}

/**
 * وقت القراءة — **مشتقّ لا مخزَّن**.
 *
 * ٢٠٠ كلمة في الدقيقة متوسّط شائع للقراءة العربية الصامتة. والاشتقاق أصدق من
 * حقل يكتبه الأدمن ثم ينسى تحديثه حين يوسّع المقال، وأصدق من رقم ثابت.
 *
 * ويُقرَّب لأعلى بحدّ أدنى دقيقة: «٠ دقيقة قراءة» عبارة بلا معنى.
 */
export function readingMinutes(content: string): number {
  const words = content.trim().split(/\s+/).filter(Boolean).length
  if (words === 0) return 1
  return Math.max(1, Math.round(words / 200))
}

/** «٨ ديسمبر ٢٠٢٦» بتوقيت الرياض — التاريخ واحد لا يتغيّر بجهاز القارئ. */
export function formatPostDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('ar-SA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
    numberingSystem: 'arab',
  }).format(date)
}

/** أغلفة إترا المنسَّقة — تُستعمل حين لا غلاف مرفوعاً، كأغلفة المعسكرات. */
const CURATED = [
  '/editorial/etra-code-fallback.webp',
  '/editorial/etra-data-fallback.webp',
  '/editorial/etra-product-fallback.webp',
  '/editorial/etra-interface-fallback.webp',
] as const

/**
 * غلاف المقال — المرفوع أوّلاً دائماً.
 *
 * والاحتياط يُختار بمعرّف المقال لا عشوائياً: العشوائية تغيّر الصورة عند كل
 * تصيير فتومض القائمة، والثبات يجعل المقال يُعرف بصورته.
 */
export function postCover(post: ApiBlogPost): string {
  const uploaded = post.coverImageUrl?.trim()
  if (uploaded) return uploaded

  let hash = 0
  for (const char of post.id) hash = (hash + char.charCodeAt(0)) % 997
  return CURATED[hash % CURATED.length] ?? CURATED[0]
}

/**
 * ملخّص المقال للبطاقة.
 *
 * `excerpt` إن وُجد، وإلا أوّل ما يُقرأ من المتن. ولا يُقتطع في منتصف كلمة:
 * «تعلّم البرمجة من الصف…» أفضل من «تعلّم البرمجة من الص…».
 */
export function postSummary(post: ApiBlogPost, limit = 180): string {
  const excerpt = post.excerpt?.trim()
  if (excerpt) return excerpt

  const flat = post.content.replace(/\s+/g, ' ').trim()
  if (flat.length <= limit) return flat

  const cut = flat.slice(0, limit)
  const lastSpace = cut.lastIndexOf(' ')
  return `${lastSpace > 40 ? cut.slice(0, lastSpace) : cut}…`
}
