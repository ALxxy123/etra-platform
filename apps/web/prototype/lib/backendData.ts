import { replaceBlogPosts, type BlogPost } from '../fixtures/blogPosts'
import {
  formatArCurrency,
  formatArNumber,
  replaceCourses,
  setPublishedBlogCount,
  type PrototypeCourse,
} from '../fixtures/common'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api'

type Wrapped<T> = { success: boolean; data: T }

type ApiCourse = {
  id: string
  title: string
  slug: string
  shortDescription?: string | null
  description?: string | null
  price?: number | string | null
  isFree: boolean
  level: string
  durationMinutes?: number | null
  category?: { name?: string | null } | null
}

type ApiBlogPost = {
  id: string
  title: string
  slug: string
  excerpt?: string | null
  content?: string | null
  publishedAt?: string | null
  author?: { fullName?: string | null } | null
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { credentials: 'include' })
  if (!res.ok) throw new Error(`Backend request failed: ${res.status}`)
  const payload = (await res.json()) as Wrapped<T>
  return payload.data
}

export async function hydratePrototypeFromBackend() {
  const [coursePage, blogPage] = await Promise.all([
    get<{ items: ApiCourse[]; total: number }>('/courses?pageSize=24'),
    get<{ items: ApiBlogPost[]; total: number }>('/blog/posts?pageSize=24'),
  ])

  replaceCourses(coursePage.items.map(mapCourse))
  const posts = blogPage.items.map(mapBlogPost)
  replaceBlogPosts(posts)
  setPublishedBlogCount(blogPage.total)
}

/**
 * بحث خادمي حقيقي عبر كامل الكتالوج (وليس فقط الدورات المُحمّلة مسبقاً).
 * يعيد بطاقات بنفس شكل الـ fixtures عبر mapCourse.
 */
export async function searchCoursesFromBackend(query: string): Promise<PrototypeCourse[]> {
  const q = query.trim()
  if (q.length < 2) return []
  const page = await get<{ items: ApiCourse[]; total: number }>(
    `/courses?search=${encodeURIComponent(q)}&pageSize=48`,
  )
  return page.items.map(mapCourse)
}

/**
 * دورة واحدة بمعرّفها النصّي — يستدعيها الرابط العام `/courses/:slug`.
 * @returns الدورة، أو `null` إن لم تكن موجودة أو غير منشورة.
 */
export async function fetchCourseBySlug(slug: string): Promise<PrototypeCourse | null> {
  try {
    const course = await get<ApiCourse>(`/courses/slug/${encodeURIComponent(slug)}`)
    return mapCourse(course, 0)
  } catch {
    return null
  }
}

/** @returns جلسة جاهزة، أو تحدّي رمز تحقق حين يكون الدخول بخطوتين مفعّلاً. */
export async function loginToBackend(input: {
  email: string
  password: string
}): Promise<BackendSession | OtpChallenge> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const payload = (await res.json()) as
    | Wrapped<BackendSession | OtpChallenge>
    | { error?: string | { message?: string } }
  if (!res.ok) {
    throw new Error(
      readApiError(payload, 'تعذر تسجيل الدخول. تحقق من البريد وكلمة المرور.'),
    )
  }
  return (payload as Wrapped<BackendSession | OtpChallenge>).data
}

/**
 * يستعيد الجلسة من كوكي التجديد. تُستخدم بعد عودة المتصفح من قوقل: الخادم
 * يضع الكوكي فقط ولا يمرّر أي رمز في العنوان، فالواجهة تطلب رمز الوصول هنا.
 */
export async function refreshSessionFromCookie() {
  const res = await fetch(`${API_URL}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
  })
  if (!res.ok) throw new Error('refresh_failed')
  const payload = (await res.json()) as Wrapped<{
    accessToken: string
    user: { id: string; email: string; fullName: string; role: string }
  }>
  return payload.data
}

/** يبدأ تدفّق قوقل بمغادرة الصفحة إلى الخادم ثم إلى قوقل. */
export function startGoogleLogin(): void {
  window.location.href = `${API_URL}/auth/google`
}

export type OtpChallenge = {
  requiresOtp: true
  purpose: 'REGISTER' | 'LOGIN'
  email: string
  emailSent: boolean
}

export type BackendSession = {
  accessToken: string
  user: { id: string; email: string; fullName: string; role: string }
}

export function isOtpChallenge(
  result: BackendSession | OtpChallenge,
): result is OtpChallenge {
  return 'requiresOtp' in result
}

/** يتحقق من رمز البريد ويعيد الجلسة — نقطة إصدار الجلسة للتسجيل والدخول معاً. */
export async function verifyOtpInBackend(input: {
  email: string
  code: string
  purpose: 'REGISTER' | 'LOGIN'
}): Promise<BackendSession> {
  const res = await fetch(`${API_URL}/auth/verify-otp`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const payload = (await res.json()) as
    | Wrapped<BackendSession>
    | { error?: string | { message?: string } }
  if (!res.ok) throw new Error(readApiError(payload, 'تعذّر التحقق من الرمز'))
  return (payload as Wrapped<BackendSession>).data
}

export async function resendOtpInBackend(input: {
  email: string
  purpose: 'REGISTER' | 'LOGIN'
}): Promise<OtpChallenge> {
  const res = await fetch(`${API_URL}/auth/resend-otp`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const payload = (await res.json()) as
    | Wrapped<OtpChallenge>
    | { error?: string | { message?: string } }
  if (!res.ok) throw new Error(readApiError(payload, 'تعذّر إرسال رمز جديد'))
  return (payload as Wrapped<OtpChallenge>).data
}

/** رسائل الخادم عربية وجاهزة للعرض — نفضّلها على نص عام. */
function readApiError(payload: unknown, fallback: string): string {
  const error = (payload as { error?: string | { message?: string } })?.error
  if (typeof error === 'string') return error
  if (error && typeof error === 'object' && typeof error.message === 'string') {
    return error.message
  }
  return fallback
}

export async function registerInBackend(input: {
  fullName: string
  email: string
  password: string
  phone?: string
  role: 'STUDENT' | 'MENTOR' | 'AMBASSADOR'
}) {
  const res = await fetch(`${API_URL}/auth/register`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const payload = (await res.json()) as
    | Wrapped<OtpChallenge>
    | { error?: string | { message?: string } }
  if (!res.ok) throw new Error(readApiError(payload, 'تعذّر إنشاء الحساب'))
  // التسجيل يعيد تحدّي رمز لا جلسة — الجلسة بعد التحقق
  return (payload as Wrapped<OtpChallenge>).data
}

function mapCourse(course: ApiCourse, index: number): PrototypeCourse {
  const priceSar = Number(course.price ?? 0)
  const domain = course.category?.name ?? levelLabel(course.level)
  const gradient = (['a', 'b', 'c', 'd'] as const)[index % 4] ?? 'a'
  return {
    id: course.id,
    slug: course.slug,
    domain,
    title: course.title,
    instructor: 'منصة إترا',
    price: course.isFree || priceSar === 0 ? 'مجاناً' : formatArCurrency(priceSar),
    rating: '—',
    ratingValue: 0,
    reviews: '0',
    progress: 0,
    filterKey: course.isFree ? 'bit' : 'bootcamp',
    cardBadge: course.isFree ? 'مجاني' : 'دورة منشورة',
    org: 'منصة إترا',
    visualTitle: domain,
    gradient,
    priceSar,
    durationHours: Math.max(1, Math.round((course.durationMinutes ?? 60) / 60)),
    durationLabel: `${formatArNumber(Math.max(1, Math.round((course.durationMinutes ?? 60) / 60)))} ساعة`,
    summary: course.shortDescription ?? course.description ?? 'دورة منشورة في منصة إترا.',
    detailBullets: [course.shortDescription ?? 'محتوى مرتبط بقاعدة بيانات المنصة.'],
  }
}

function mapBlogPost(post: ApiBlogPost, index: number): BlogPost {
  const gradient = (['a', 'b', 'c', 'd'] as const)[index % 4] ?? 'a'
  const date = post.publishedAt
    ? new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(new Date(post.publishedAt))
    : ''
  return {
    slug: post.slug,
    title: post.title,
    topic: 'تقنية',
    gradient,
    date,
    readMin: '٥',
    excerpt: post.excerpt ?? '',
    seoTitle: `${post.title} | مدونة إترا`,
    seoDescription: post.excerpt ?? post.title,
    isFeatured: index === 0,
    author: {
      name: post.author?.fullName ?? 'منصة إترا',
      role: 'فريق إترا',
      bio: 'محتوى منشور من لوحة إدارة إترا.',
    },
    content: [{ type: 'p', text: post.content ?? post.excerpt ?? post.title }],
  }
}

function levelLabel(level: string): string {
  if (level === 'BEGINNER') return 'مبتدئ'
  if (level === 'INTERMEDIATE') return 'متوسط'
  if (level === 'ADVANCED') return 'متقدم'
  return 'تعليم'
}
