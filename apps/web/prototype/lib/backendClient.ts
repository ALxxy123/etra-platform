import { useEffect, useState } from 'react'
import {
  dashboardPathForRole,
  ETRA_AUTH_CHANGED,
  hadEtraSession,
  readEtraRole,
  logoutEtraSession,
  readBackendAccessToken,
  readBackendUser,
  saveBackendSession,
  type BackendSessionUser,
} from './cartStorage'

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api'

type Wrapped<T> = { success: boolean; data: T }

/**
 * خطأ يحمل رسالة الخادم العربية كما هي. الواجهة تعرضها للمستخدم مباشرة —
 * رسائل رفض الكوبون مثلاً تُصاغ في الـAPI ولا معنى لإعادة صياغتها هنا.
 */
export class BackendError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** تفاصيل التحقق حين يعيدها الخادم (`error.issues`) — مثل نواقص إصدار مسار. */
    readonly issues: string[] = [],
    readonly paymentId?: string,
    /**
     * رمز الخطأ الثابت حين يرسله الخادم (`error.code`، مثل `TABBY_PHONE_REQUIRED`).
     * القرار في الواجهة بالرمز لا برقم الحالة: ٤٠٠ وحده لا يدلّ على سببه.
     */
    readonly code?: string,
  ) {
    super(message)
    this.name = 'BackendError'
  }
}

const STATUS_FALLBACK: Record<number, string> = {
  401: 'انتهت الجلسة — سجّل الدخول من جديد',
  403: 'لا تملك صلاحية لهذا الإجراء',
  404: 'العنصر غير موجود',
  429: 'محاولات كثيرة — انتظر قليلاً ثم أعد المحاولة',
}

/** رسائل حقول zod بلا تكرار — ثلاث على الأكثر كي يبقى التنبيه مقروءاً. */
function validationMessages(errors: unknown): string[] {
  if (!Array.isArray(errors)) return []
  const messages = errors
    .map((item) => (item && typeof item === 'object' ? (item as { message?: unknown }).message : null))
    .filter((text): text is string => typeof text === 'string' && text.trim() !== '')
  return [...new Set(messages)].slice(0, 3)
}

/** يستخرج نص الخطأ من مغلّف AllExceptionsFilter: `{ error }` نصاً أو كائناً. */
async function toBackendError(res: Response): Promise<BackendError> {
  let message = ''
  let issues: string[] = []
  let paymentId: string | undefined
  let code: string | undefined
  try {
    const body = (await res.json()) as {
      error?: string | { message?: string | string[]; issues?: unknown; errors?: unknown; paymentId?: unknown; code?: unknown }
    }
    const error = body.error
    if (typeof error === 'string') {
      message = error
    } else if (error && typeof error === 'object') {
      message = Array.isArray(error.message)
        ? error.message.join('، ')
        : (error.message ?? '')
      if (Array.isArray(error.issues)) {
        issues = error.issues.filter((item): item is string => typeof item === 'string')
      }
      if (typeof error.paymentId === 'string') paymentId = error.paymentId
      if (typeof error.code === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(error.code)) code = error.code
      // فشل تحقق zod: الخادم يرسل «Validation failed» ورسائل الحقول العربية في `errors`.
      // تُعرض هي — المستخدم يحتاج أن يعرف أي حقل يصحّح.
      const fields = validationMessages(error.errors)
      if (fields.length > 0) message = fields.join('، ')
    }
  } catch {
    // جسم غير JSON (وسيط أو خطأ شبكة) — نكتفي بالرسالة الافتراضية
  }
  const fallback =
    STATUS_FALLBACK[res.status] ?? 'تعذّر إتمام الطلب — حاول مجدداً'
  return new BackendError(message || fallback, res.status, issues, paymentId, code)
}

/**
 * تجديد الجلسة عند انتهاء رمز الوصول (15 دقيقة): نداء واحد مشترك
 * (single-flight) مهما تزامنت الطلبات، ثم تُعاد محاولة الطلب الأصلي.
 * مسارات `/auth/` مستثناة — فشل الدخول 401 لا يعني انتهاء جلسة.
 *
 * **كل** تجديد في الواجهة يمرّ من هنا: الخادم يدوّر الكوكي عند كل نداء،
 * فنداءان متزامنان بالكوكي نفسه يُرفض ثانيهما بـ401.
 */
let refreshInFlight: Promise<boolean> | null = null

export function tryRefreshSession(): Promise<boolean> {
  refreshInFlight ??= (async () => {
    const originalToken = readBackendAccessToken()
    const originalUserId = readBackendUser()?.id
    let superseded = false
    const checkSession = () => {
      if (readBackendAccessToken() !== originalToken || readBackendUser()?.id !== originalUserId) superseded = true
    }
    const onSessionChanged = () => { superseded = true }
    if (typeof window !== 'undefined') window.addEventListener(ETRA_AUTH_CHANGED, onSessionChanged)
    try {
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      })
      if (!res.ok) return false
      const payload = (await res.json()) as Partial<
        Wrapped<{
          accessToken?: unknown
          user?: { id: string; email: string; fullName: string; role: string }
        }>
      >
      const session = payload.data
      // A late refresh must never restore a logged-out or replaced account.
      checkSession()
      if (superseded) return Boolean(readBackendAccessToken())
      // ردّ ناقص لا يُحفظ: `saveBackendSession` يعلّم الجلسة «مسجّلة» قبل أن
      // يقرأ الدور، فكان يترك نصف جلسة بلا رمز.
      if (typeof session?.accessToken !== 'string' || !session.user?.role) {
        return false
      }
      saveBackendSession({ accessToken: session.accessToken, user: session.user })
      return true
    } catch {
      return false
    } finally {
      if (typeof window !== 'undefined') window.removeEventListener(ETRA_AUTH_CHANGED, onSessionChanged)
      refreshInFlight = null
    }
  })()
  return refreshInFlight
}

/**
 * استعادة الجلسة عند إقلاع التطبيق — قبل الحكم بأن المستخدم غير مسجَّل.
 *
 * رمز الوصول يعيش في `sessionStorage` فيموت بإغلاق التبويب، بينما كعكة
 * التحديث صالحة أسبوعاً. فكان الطالب العائد في تبويب جديد يُطرد إلى `/login`
 * وجلسته حيّة على الخادم — يُطلب منه تسجيل الدخول كل مرة يفتح فيها المنصّة.
 *
 * نداء واحد لكل إقلاع (`sessionChecked`)، ويشارك `tryRefreshSession` قفلها
 * فلا يزدوج مع طلب متزامن.
 */
let sessionRestore: Promise<boolean> | null = null

export function ensureSessionRestored(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false)
  if (readBackendAccessToken()) return Promise.resolve(true)
  sessionRestore ??= tryRefreshSession()
  return sessionRestore
}

/** هامش قبل انتهاء الرمز: طلب يخرج قبل الانتهاء بثوانٍ قد يصل بعده. */
const EXPIRY_SKEW_MS = 30_000

/**
 * هل انتهى رمز الوصول؟ يُقرأ `exp` من حمولة JWT للقرار في المتصفّح فقط —
 * التحقق من التوقيع شأن الخادم. رمز لا تُقرأ حمولته يُعامل صالحاً ويقرّر
 * الخادم.
 */
function accessTokenExpired(token: string): boolean {
  const payload = token.split('.')[1]
  if (!payload) return false
  try {
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as {
      exp?: unknown
    }
    return typeof claims.exp === 'number' && claims.exp * 1000 <= Date.now() + EXPIRY_SKEW_MS
  } catch {
    return false
  }
}

/**
 * جلسة صالحة **قبل** طلب يتغيّر ردّه بهويّة القارئ على صفحة عامة.
 *
 * المسارات العامة (`OptionalJwtAuthGuard`) لا تردّ ٤٠١ على رمز منتهٍ بل تعامل
 * صاحبه زائراً، فلا يُطلق `withSessionRetry` تجديداً — والردّ المجهول يبقى.
 * وهذا ما رأته تابي: تحديث الصفحة بعد ربع ساعة (الرمز انتهى) أو فتحها في
 * تبويب جديد (`sessionStorage` فارغ) ⇒ `/payments/methods` يُطلب قبل
 * `/auth/refresh` ويردّ «تابي مطفأ» لحساب الفحص.
 *
 * - رمز صالح ⇒ لا شيء.
 * - رمز منتهٍ ⇒ تجديد عبر القفل المشترك.
 * - لا رمز ومن هذا المتصفّح دخول سابق ⇒ استعادة الإقلاع (مرّة لكل إقلاع).
 *
 * لا تحويل إلى `/login` هنا أبداً: فشل التجديد على صفحة عامة يعني «زائر».
 */
export async function ensureFreshSession(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  const token = readBackendAccessToken()
  if (token) return accessTokenExpired(token) ? tryRefreshSession() : true
  if (!hadEtraSession()) return false
  return ensureSessionRestored()
}

/**
 * وجهة من عاد وجلسته حيّة، أو `null` لمن لا جلسة له.
 *
 * التطبيق المثبّت (PWA) يُقلع على `/` بعد كل إغلاق، و`sessionStorage` فارغ
 * فيه دائماً. فكان يعرض «تسجيل الدخول» ويطلب كلمة المرور وكعكة التجديد صالحة
 * أسبوعاً — بينما في المتصفّح يبقى التبويب حيّاً فلا يظهر العيب.
 * يستعملها الإقلاع وصفحة الدخول: «لا تطلب الدخول ممن هو داخل».
 */
export async function resumableSessionPath(next?: string | null): Promise<string | null> {
  if (!(await ensureFreshSession())) return null
  return next ?? dashboardPathForRole(readEtraRole())
}

/** انتهت الجلسة نهائياً: تنظيف وتحويل لصفحة الدخول مع حفظ الوجهة. */
function expireSession(): never {
  // Recoverable, user-scoped lab work survives an expired login. Explicit logout
  // still removes that account's local drafts on shared computers.
  logoutEtraSession({ preserveLabDrafts: true })
  const here = `${window.location.pathname}${window.location.search}`
  const inDashboard = /^\/(student|mentor|admin|ambassador)(\/|$)/.test(here)
  const target = inDashboard || window.location.pathname === '/payment/resume'
    ? `/login?next=${encodeURIComponent(here)}`
    : '/login'
  window.location.assign(target)
  throw new BackendError(STATUS_FALLBACK[401] ?? 'انتهت الجلسة', 401)
}

/** يغلّف الطلب: عند 401 من مسار غير auth يجدّد الجلسة ويعيد المحاولة مرة. */
async function withSessionRetry(
  path: string,
  run: (token: string | null) => Promise<Response>,
  auth: boolean,
): Promise<Response> {
  let token = readBackendAccessToken()
  if (auth && !token) throw new Error('missing_session')

  let res = await run(token)
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (!(await tryRefreshSession())) expireSession()
    token = readBackendAccessToken()
    res = await run(token)
    if (res.status === 401) expireSession()
  }
  return res
}

export async function backendGet<T>(path: string, auth = true): Promise<T> {
  const res = await withSessionRetry(
    path,
    (token) => {
      const headers: Record<string, string> = {}
      if (token) headers.Authorization = `Bearer ${token}`
      return fetch(`${API_URL}${path}`, { credentials: 'include', headers })
    },
    auth,
  )
  if (!res.ok) throw await toBackendError(res)
  const payload = (await res.json()) as Wrapped<T>
  return payload.data
}

export async function backendPost<T>(
  path: string,
  body: unknown,
  auth = true,
  options: { keepalive?: boolean; idempotencyKey?: string } = {},
): Promise<T> {
  return backendWrite<T>('POST', path, body, auth, options)
}

export async function backendPatch<T>(
  path: string,
  body: unknown,
  auth = true,
): Promise<T> {
  return backendWrite<T>('PATCH', path, body, auth)
}

export async function backendPut<T>(
  path: string,
  body: unknown,
  auth = true,
): Promise<T> {
  return backendWrite<T>('PUT', path, body, auth)
}

export async function backendDelete<T>(path: string, auth = true): Promise<T> {
  return backendWrite<T>('DELETE', path, undefined, auth)
}

export async function backendPostBlob(
  path: string,
  body: unknown,
): Promise<Blob> {
  const res = await withSessionRetry(
    path,
    (token) =>
      fetch(`${API_URL}${path}`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      }),
    true,
  )
  if (!res.ok) throw await toBackendError(res)
  return res.blob()
}

async function backendWrite<T>(
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body: unknown,
  auth: boolean,
  options: { keepalive?: boolean; idempotencyKey?: string } = {},
): Promise<T> {
  const res = await withSessionRetry(
    path,
    (token) => {
      const headers: Record<string, string> = {}
      if (body !== undefined) headers['Content-Type'] = 'application/json'
      if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey
      if (token) headers.Authorization = `Bearer ${token}`
      return fetch(`${API_URL}${path}`, {
        method,
        keepalive: options.keepalive,
        credentials: 'include',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    },
    auth,
  )
  if (!res.ok) throw await toBackendError(res)
  // 204 بلا جسم (إلغاء، أرشفة، خروج من قائمة) — `res.json()` كان يرمي فتُعرض
  // العملية الناجحة فشلاً.
  if (res.status === 204) return undefined as T
  const payload = (await res.json()) as Wrapped<T>
  return payload.data
}

/**
 * خروج كامل: يُبطل الجلسة على الخادم ثم ينظّف المتصفّح.
 *
 * **لماذا لا يكفي `logoutEtraSession` وحده:** هو يمسح التخزين المحلي فقط، بينما
 * كعكة التحديث `httpOnly` لا تراها الجافاسكربت، وصفّ التوكن في القاعدة يبقى
 * صالحاً سبعة أيام (`AUTH.REFRESH_TOKEN_TTL`). فمن يجلس على الجهاز بعد «تسجيل
 * الخروج» يستطيع نداء `POST /auth/refresh` والحصول على توكن وصول جديد.
 * و`POST /auth/logout` هو ما يمسح الكعكة ويُبطل الصفّ.
 *
 * `credentials: 'include'` إلزامي — بدونه لا تُرسل الكعكة ولا تُمسح.
 *
 * والتنظيف المحلي في `finally`: لو منع عطلُ شبكة النداءَ، فحبس المستخدم داخل
 * جلسة يريد الخروج منها أسوأ من ترك صفّ توكن حيّاً على الخادم.
 */
export async function logoutEverywhere(): Promise<void> {
  try {
    const token = readBackendAccessToken()
    const subscription = await import('./pwa').then(({ browserPushSubscription }) => browserPushSubscription()).catch(() => null)
    if (subscription) {
      if (token) await fetch(`${API_URL}/notifications/browser-push/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
        signal: AbortSignal.timeout(1500),
      }).catch(() => undefined)
      await subscription.unsubscribe().catch(() => false)
    }
    await fetch(`${API_URL}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
  } catch {
    // الشبكة ليست شرطاً للخروج محلياً — يُكمَّل في `finally`
  } finally {
    logoutEtraSession()
  }
}

/** نص صالح للعرض من أي خطأ ملتقَط. */
export function backendErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof BackendError) return error.message
  if (error instanceof Error && error.message === 'missing_session') {
    return 'سجّل الدخول أولاً'
  }
  return fallback
}

export function useBackendData<T>(
  path: string | null,
  initial: T,
  auth = true,
  reloadKey?: unknown,
): T {
  const [data, setData] = useState<T>(initial)

  useEffect(() => {
    let cancelled = false
    if (!path) {
      setData(initial)
      return () => {
        cancelled = true
      }
    }

    backendGet<T>(path, auth)
      .then((value) => {
        if (!cancelled) setData(value)
      })
      .catch(() => {
        if (!cancelled) setData(initial)
      })

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth, path, reloadKey])

  return data
}

export function useBackendUser(): BackendSessionUser | null {
  const [user, setUser] = useState<BackendSessionUser | null>(() =>
    readBackendUser(),
  )

  useEffect(() => {
    const sync = () => setUser(readBackendUser())
    window.addEventListener('etra-auth-changed', sync)
    return () => window.removeEventListener('etra-auth-changed', sync)
  }, [])

  return user
}

export function firstName(fullName?: string | null): string {
  const name = fullName?.trim()
  if (!name) return 'المستخدم'
  return name.split(/\s+/)[0] ?? name
}

/** Upload form fields and a file without replacing the multipart boundary. */
export async function backendPostForm<T>(
  path: string,
  body: FormData,
  auth = false,
): Promise<T> {
  const res = await withSessionRetry(
    path,
    (token) =>
      fetch(`${API_URL}${path}`, {
        method: 'POST',
        body,
        credentials: 'include',
        // بلا `Content-Type`: المتصفح يضعه مع حدّ الأجزاء (boundary).
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }),
    auth,
  )
  if (!res.ok) throw await toBackendError(res)
  return ((await res.json()) as Wrapped<T>).data
}

export async function backendGetBlob(path: string): Promise<Blob> {
  const res = await withSessionRetry(
    path,
    (token) =>
      fetch(`${API_URL}${path}`, {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }),
    true,
  )
  if (!res.ok) throw await toBackendError(res)
  return res.blob()
}
