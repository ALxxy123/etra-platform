import { formatArNumber, type PrototypeCourse } from '../fixtures/common'
import { tryRefreshSession } from './backendClient'
import { readBackendAccessToken, readBackendUser } from './cartStorage'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api'

type Wrapped<T> = { success: boolean; data: T }

type ApiCourse = {
  id: string
  createdAt?: string | null
  title: string
  slug: string
  shortDescription?: string | null
  description?: string | null
  price?: number | string | null
  compareAtPrice?: number | string | null
  isFree: boolean
  level: string
  /** `COURSE` أو `BOOTCAMP` — مصدر التصنيف الحقيقي في المتجر. */
  kind?: string | null
  durationMinutes?: number | null
  thumbnailUrl?: string | null
  category?: { name?: string | null } | null
  /** يأتي في مسار الدورة المفردة وحده — القائمة لا تجلب المرشد. */
  mentor?: { fullName?: string | null } | null
}

/*
 * حُذف `ApiBlogPost`: كان لعدّاد «مقال منشور» في صفحة «عن إترا» وقد أُزيل
 * العدّاد. وصفحة المدوّنة تعرّف شكلها في `lib/blogData.ts`.
 */

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { credentials: 'include' })
  if (!res.ok) throw new Error(`Backend request failed: ${res.status}`)
  const payload = (await res.json()) as Wrapped<T>
  return payload.data
}

/*
 * حُذفت `hydratePrototypeFromBackend`: كانت تجلب `/courses?pageSize=24` عند
 * كل إقلاع وتملأ مصفوفتين (`sampleCourses` و`domains`) لم تعد تقرؤهما أي
 * شاشة — والتطبيق كلّه ينتظر انتهاءها قبل أول رسم. كل شاشة تحتاج الكتالوج
 * تجلبه بنفسها (`fetchStoreCatalogue`) بترقيم وتصفية على الخادم.
 */

/*
 * حُذفت `searchCoursesFromBackend`: كانت مسار البحث المنفصل في المتجر —
 * تُستدعى عند الكتابة وحدها، وتُعيد قائمةً تحلّ محلّ لقطة الإقلاع. وصار
 * `fetchStoreCatalogue` يمرّر البحث ضمن بقيّة المرشّحات في نداءٍ واحد
 * مرقَّم، فلم يبق للمسار الثاني عمل — ومسارا جلبٍ لشاشة واحدة يتباعدان.
 */

export type StoreCatalogue = {
  items: PrototypeCourse[]
  total: number
  page: number
  pageSize: number
}

/** حجم صفحة المتجر — ثابت واحد تقرؤه الصفحة والاختبار معاً. */
export const STORE_PAGE_SIZE = 24

/**
 * كتالوج المتجر: **كل ما يُباع** بترقيم خادمي.
 *
 * كانت صفحة المتجر تقرأ `sampleCourses` — لقطةً واحدة من ٢٤ منتجاً تُجلب مرّة
 * عند إقلاع التطبيق، فالمنتج الخامس والعشرون لا يُبلَغ أبداً مهما صُفِّي أو
 * رُتِّب.
 *
 * ولا مُعامل `kind` بعد حذف الدورات: كل ما في `courses` معسكر.
 *
 * والتصفية والترتيب صارا على الخادم أيضاً: تصفية ٢٤ صفاً في المتصفّح تُخفي
 * ما لم يُحمَّل — «أرخص منتج» تعني أرخص ما في الصفحة الأولى لا في المتجر.
 */
export async function fetchStoreCatalogue(params: {
  page?: number
  pageSize?: number
  search?: string
  categoryId?: string | null
  /** مفاتيح `CATALOG_PRICE_BANDS` في الباكند. */
  priceBand?: string | null
  /** مفاتيح `CATALOG_DURATION_BANDS` في الباكند. */
  durationBand?: string | null
  /** مفاتيح `CATALOG_SORTS` في الباكند. */
  sort?: string | null
}): Promise<StoreCatalogue> {
  const page = Math.max(1, params.page ?? 1)
  const pageSize = params.pageSize ?? STORE_PAGE_SIZE
  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  })
  const search = params.search?.trim()
  if (search) query.set('search', search)
  if (params.categoryId) query.set('categoryId', params.categoryId)
  if (params.priceBand) query.set('price', params.priceBand)
  if (params.durationBand) query.set('duration', params.durationBand)
  if (params.sort) query.set('sort', params.sort)

  const result = await get<{ items: ApiCourse[]; total: number }>(
    `/courses?${query.toString()}`,
  )
  return {
    items: result.items.map(mapCourse),
    total: result.total,
    page,
    pageSize,
  }
}

/*
 * `fetchCourseBySlug` حُذفت مع الدورات: كانت تنادي `GET /courses/slug/:slug`
 * وقد حُذف هو الآخر من الخادم. صفحة المنتج العامة الوحيدة اليوم هي المعسكر،
 * وتُجلب بـ`fetchBootcampBySlug`.
 */

/**
 * @returns جلسة جاهزة، أو تحدّي رمز البريد، أو تحدّي تطبيق المصادقة حين يكون
 * مفعّلاً على الحساب.
 */
export async function loginToBackend(input: {
  email: string
  password: string
}): Promise<LoginOutcome> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const payload = (await res.json()) as
    | Wrapped<LoginOutcome>
    | { error?: string | { message?: string } }
  if (!res.ok) {
    throw new Error(
      readApiError(payload, 'تعذر تسجيل الدخول. تحقق من البريد وكلمة المرور.'),
    )
  }
  return (payload as Wrapped<LoginOutcome>).data
}

/**
 * يستعيد الجلسة من كوكي التجديد. تُستخدم بعد عودة المتصفح من قوقل: الخادم
 * يضع الكوكي فقط ولا يمرّر أي رمز في العنوان، فالواجهة تطلب رمز الوصول هنا.
 *
 * عبر قفل `tryRefreshSession` لا بنداء مستقل: الكوكي يُدوَّر عند كل تجديد،
 * فنداء موازٍ بالكوكي نفسه يُرفض ويُظهر «انتهت جلسة قوقل» ودخوله ناجح.
 */
export async function refreshSessionFromCookie() {
  if (!(await tryRefreshSession())) throw new Error('refresh_failed')
  const accessToken = readBackendAccessToken()
  const user = readBackendUser()
  if (!accessToken || !user) throw new Error('refresh_failed')
  return { accessToken, user }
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

/**
 * الخطوة الأولى اجتيزت والحساب عليه تطبيق مصادقة. لا يحمل شيئاً غير الإشارة:
 * إثبات الخطوة الأولى في كوكي `httpOnly` لا يراها السكربت.
 */
export type TotpChallenge = { requiresTotp: true }

export type LoginOutcome = BackendSession | OtpChallenge | TotpChallenge

export function isOtpChallenge(result: LoginOutcome): result is OtpChallenge {
  return 'requiresOtp' in result
}

export function isTotpChallenge(result: LoginOutcome): result is TotpChallenge {
  return 'requiresTotp' in result
}

/** الخطوة الثانية: رمز تطبيق المصادقة أو رمز استرداد ⇒ الجلسة. */
export async function verifyTotpInBackend(code: string): Promise<BackendSession> {
  const res = await fetch(`${API_URL}/auth/verify-totp`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  const payload = (await res.json()) as
    Wrapped<BackendSession> | { error?: string | { message?: string } }
  if (!res.ok) throw new Error(readApiError(payload, 'تعذّر التحقق من الرمز'))
  return (payload as Wrapped<BackendSession>).data
}

/**
 * يتحقق من رمز البريد ويعيد الجلسة — نقطة إصدار الجلسة للتسجيل والدخول معاً.
 * حسابٌ عليه تطبيق مصادقة يعود بتحدّيه بدل الجلسة.
 */
export async function verifyOtpInBackend(input: {
  email: string
  code: string
  purpose: 'REGISTER' | 'LOGIN'
}): Promise<BackendSession | TotpChallenge> {
  const res = await fetch(`${API_URL}/auth/verify-otp`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const payload = (await res.json()) as
    | Wrapped<BackendSession | TotpChallenge>
    | { error?: string | { message?: string } }
  if (!res.ok) throw new Error(readApiError(payload, 'تعذّر التحقق من الرمز'))
  return (payload as Wrapped<BackendSession | TotpChallenge>).data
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
    Wrapped<OtpChallenge> | { error?: string | { message?: string } }
  if (!res.ok) throw new Error(readApiError(payload, 'تعذّر إرسال رمز جديد'))
  return (payload as Wrapped<OtpChallenge>).data
}

/** يطلب رابط إعادة تعيين كلمة المرور. الخادم يعيد رسالة موحّدة لعدم كشف البريد. */
export async function requestPasswordResetInBackend(
  email: string,
  next?: string,
): Promise<string> {
  const res = await fetch(`${API_URL}/auth/request-reset`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, ...(next ? { next } : {}) }),
  })
  const payload = (await res.json()) as
    Wrapped<{ message: string }> | { error?: string | { message?: string } }
  if (!res.ok)
    throw new Error(
      readApiError(payload, 'تعذّر إرسال رابط الاستعادة. حاول مجدداً.'),
    )
  return (payload as Wrapped<{ message: string }>).data.message
}

/** يعيّن كلمة المرور الجديدة عبر رمز الرابط القادم من البريد. */
export async function resetPasswordInBackend(input: {
  token: string
  password: string
}): Promise<string> {
  const res = await fetch(`${API_URL}/auth/reset-password`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const payload = (await res.json()) as
    Wrapped<{ message: string }> | { error?: string | { message?: string } }
  if (!res.ok)
    throw new Error(
      readApiError(payload, 'تعذّر تغيير كلمة المرور. الرمز قد يكون منتهياً.'),
    )
  return (payload as Wrapped<{ message: string }>).data.message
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
    Wrapped<OtpChallenge> | { error?: string | { message?: string } }
  if (!res.ok) throw new Error(readApiError(payload, 'تعذّر إنشاء الحساب'))
  // التسجيل يعيد تحدّي رمز لا جلسة — الجلسة بعد التحقق
  return (payload as Wrapped<OtpChallenge>).data
}

/**
 * تحويل دورة الباكند إلى بطاقة عرض. **القاعدة: ما لا يعرفه الباكند لا
 * يُختلق هنا** — الحقل الناقص يُترك `undefined` فتُخفيه الواجهة.
 *
 * قبل ذلك كانت هذه الدالة تلفّق: مدّة ساعة لكل دورة بلا مدة، واسم المنصّة
 * كمدرّب، ونصوص حشو للوصف، وتصنّف **كل دورة مدفوعة على أنها «معسكر»**.
 */
export function mapCourse(course: ApiCourse, index: number): PrototypeCourse {
  const priceSar = Number(course.price ?? 0)
  // خصم حقيقي فقط: «قبل» أقلّ من الحالي أو مساوٍ له خطأ إدخال لا خصم.
  const compareAt = Number(course.compareAtPrice ?? 0)
  const compareAtPriceSar =
    Number.isFinite(compareAt) && compareAt > priceSar ? compareAt : undefined
  const gradient = (['a', 'b', 'c', 'd'] as const)[index % 4] ?? 'a'
  const isBootcamp = course.kind === 'BOOTCAMP'
  // صفر أو غياب = «غير محدّدة». لا تقريب لأعلى: كان `Math.max(1, …)` يحوّل
  // كل دورة بلا مدة إلى «١ ساعة».
  const minutes = course.durationMinutes ?? 0
  const hours = minutes > 0 ? Math.round(minutes / 60) : undefined
  const summary = course.shortDescription ?? course.description ?? undefined
  return {
    id: course.id,
    createdAt: course.createdAt ?? undefined,
    slug: course.slug,
    domain: course.category?.name ?? undefined,
    title: course.title,
    progress: 0,
    filterKey: isBootcamp ? 'bootcamp' : 'course',
    cardBadge: course.isFree
      ? 'مجاني'
      : isBootcamp
        ? 'معسكر'
        : levelLabel(course.level),
    thumbnailUrl: course.thumbnailUrl ?? undefined,
    gradient,
    priceSar,
    compareAtPriceSar,
    durationHours: hours,
    durationLabel: hours ? `${formatArNumber(hours)} ساعة` : undefined,
    summary,
    description: course.description ?? undefined,
    levelLabel: isBootcamp ? undefined : levelLabel(course.level),
    mentorName: course.mentor?.fullName ?? undefined,
    detailBullets: summary ? [summary] : [],
  }
}

/**
 * تحويل جسم `/courses/slug/:slug` لصفحة الدورة.
 *
 * يُمرَّر كـ`select` إلى `useBackendResource` فتبقى حالات التحميل و٤٠٤
 * والخطأ مفصولة — بخلاف `fetchCourseBySlug` التي تبتلع كل فشل في `null`
 * فلا تفرّق بين «دورة غير موجودة» و«انقطع الاتصال».
 */
export function selectCourseDetail(raw: unknown): PrototypeCourse {
  return mapCourse(raw as ApiCourse, 0)
}


function levelLabel(level: string): string {
  if (level === 'BEGINNER') return 'مبتدئ'
  if (level === 'INTERMEDIATE') return 'متوسط'
  if (level === 'ADVANCED') return 'متقدم'
  return 'تعليم'
}
