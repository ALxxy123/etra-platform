import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * فحص تابي (QA round 1، الملاحظة ٢): حساب الفحص المسجّل يفتح صفحة معسكر
 * مباشرة أو يحدّثها ⇒ `/payments/methods` يُطلب قبل `/auth/refresh` ويردّ
 * «تابي مطفأ»، ويبقى الردّ المجهول محفوظاً.
 *
 * هنا منطق الجلسة وحده بلا متصفّح: متى يُجدَّد الرمز قبل الطلب، وبأي هويّة
 * يُطلب، ومتى يُبطَل الردّ المحفوظ. رحلة المتصفّح الكاملة في
 * `apps/web/e2e/tabby-session.e2e.ts`.
 */

const FRESH = jwt(Date.now() / 1000 + 900)
const EXPIRED = jwt(Date.now() / 1000 - 60)
const QA_USER = { id: 'qa-1', email: 'qa@example.test', fullName: 'حساب الفحص', role: 'STUDENT' }

function jwt(exp: number): string {
  const claims = Buffer.from(JSON.stringify({ sub: 'qa-1', exp: Math.floor(exp) })).toString(
    'base64url',
  )
  return `e30.${claims}.signature`
}

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, String(value)),
    removeItem: (key: string) => void items.delete(key),
    clear: () => items.clear(),
  }
}

type Call = { path: string; authorization: string | null }

let calls: Call[]
let refreshOk: boolean
let assign: ReturnType<typeof vi.fn>

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify({ success: status < 400, data }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

beforeEach(() => {
  vi.resetModules()
  calls = []
  refreshOk = true
  assign = vi.fn()
  const events = new EventTarget()
  vi.stubGlobal(
    'window',
    Object.assign(events, { location: { pathname: '/bootcamps/web', search: '', assign } }),
  )
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname.replace(/^\/api/, '')
      const headers = (init.headers ?? {}) as Record<string, string>
      calls.push({ path, authorization: headers.Authorization ?? null })
      if (path === '/auth/refresh') {
        return refreshOk
          ? reply({ accessToken: FRESH, user: QA_USER })
          : reply({ error: 'جلسة منتهية' }, 401)
      }
      if (path === '/payments/methods') {
        // كـ`OptionalJwtAuthGuard` + قائمة الفحص: الرمز الصالح وحده يرى تابي،
        // والرمز المنتهي يُعامل زائراً بـ٢٠٠ لا ٤٠١.
        const enabled = headers.Authorization === `Bearer ${FRESH}`
        return reply({
          tabby: enabled
            ? { enabled: true, publicKey: 'pk_test_fixture', merchantCode: 'ETRA' }
            : { enabled: false, publicKey: null, merchantCode: null },
        })
      }
      return reply([])
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function signedInWith(token: string) {
  sessionStorage.setItem('etra-auth', '1')
  sessionStorage.setItem('etra-access-token', token)
  sessionStorage.setItem('etra-user', JSON.stringify(QA_USER))
  localStorage.setItem('etra-role', 'student')
}

const paths = () => calls.map((call) => call.path)

describe('تابي بعد استعادة الجلسة', () => {
  it('تحديث الصفحة بعد انتهاء الرمز: تجديد أولاً ثم طرق الدفع بالرمز الجديد', async () => {
    signedInWith(EXPIRED)
    const { loadPaymentMethods } = await import('./tabby')

    const methods = await loadPaymentMethods()

    expect(paths()).toEqual(['/auth/refresh', '/payments/methods'])
    expect(calls[1]?.authorization).toBe(`Bearer ${FRESH}`)
    expect(methods.tabby.enabled).toBe(true)
  })

  it('تبويب جديد (لا جلسة في sessionStorage) لمن دخل سابقاً: استعادة ثم طرق الدفع', async () => {
    localStorage.setItem('etra-role', 'student')
    const { loadPaymentMethods } = await import('./tabby')

    const methods = await loadPaymentMethods()

    expect(paths()).toEqual(['/auth/refresh', '/payments/methods'])
    expect(calls[1]?.authorization).toBe(`Bearer ${FRESH}`)
    expect(methods.tabby.enabled).toBe(true)
  })

  it('رمز صالح: لا تجديد', async () => {
    signedInWith(FRESH)
    const { loadPaymentMethods } = await import('./tabby')

    expect((await loadPaymentMethods()).tabby.enabled).toBe(true)
    expect(paths()).toEqual(['/payments/methods'])
  })

  it('زائر لم يدخل قط: لا نداء تجديد ولا رمز — وتابي التجريبي مخفيّ', async () => {
    const { loadPaymentMethods } = await import('./tabby')

    const methods = await loadPaymentMethods()

    expect(paths()).toEqual(['/payments/methods'])
    expect(calls[0]?.authorization).toBeNull()
    expect(methods.tabby.enabled).toBe(false)
  })

  it('فشل التجديد على صفحة عامة: زائر بلا تحويل إلى /login', async () => {
    refreshOk = false
    localStorage.setItem('etra-role', 'student')
    const { loadPaymentMethods } = await import('./tabby')

    const methods = await loadPaymentMethods()

    expect(methods.tabby.enabled).toBe(false)
    expect(assign).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('etra-auth')).toBeNull()
  })

  it('ردّ تجديد ناقص لا يترك نصف جلسة', async () => {
    localStorage.setItem('etra-role', 'student')
    vi.mocked(fetch).mockImplementationOnce(async () => reply({ user: QA_USER }))
    const { ensureFreshSession } = await import('./backendClient')

    expect(await ensureFreshSession()).toBe(false)
    expect(sessionStorage.getItem('etra-auth')).toBeNull()
  })
})

describe('الردّ المحفوظ ملك الجلسة التي طلبته', () => {
  it('ردّ الزائر لا يبقى بعد الدخول، وردّ الحساب لا يبقى بعد الخروج', async () => {
    const { loadPaymentMethods } = await import('./tabby')
    const { saveBackendSession, logoutEtraSession } = await import('./cartStorage')

    expect((await loadPaymentMethods()).tabby.enabled).toBe(false)

    saveBackendSession({ accessToken: FRESH, user: QA_USER })
    expect((await loadPaymentMethods()).tabby.enabled).toBe(true)

    logoutEtraSession()
    expect((await loadPaymentMethods()).tabby.enabled).toBe(false)
    expect(calls.filter((call) => call.path === '/payments/methods')).toHaveLength(3)
  })

  it('الجلسة نفسها: طلب واحد مشترك مهما تعدّد المستهلكون', async () => {
    signedInWith(FRESH)
    const { loadPaymentMethods } = await import('./tabby')

    await Promise.all([loadPaymentMethods(), loadPaymentMethods(), loadPaymentMethods()])
    await loadPaymentMethods()

    expect(paths()).toEqual(['/payments/methods'])
  })

  it('تبديل الحساب: طلب جديد بهويّة الحساب الجديد', async () => {
    signedInWith(FRESH)
    const { loadPaymentMethods } = await import('./tabby')
    const { saveBackendSession } = await import('./cartStorage')

    await loadPaymentMethods()
    const other = jwt(Date.now() / 1000 + 900).replace('signature', 'other')
    saveBackendSession({ accessToken: other, user: { ...QA_USER, id: 'someone-else' } })

    // حساب خارج قائمة الفحص ⇒ مطفأ، ولا يرث ردّ حساب الفحص.
    expect((await loadPaymentMethods()).tabby.enabled).toBe(false)
    expect(calls.at(-1)?.authorization).toBe(`Bearer ${other}`)
  })
})

describe('كاش طرق الدفع: مدة صلاحية، إعادة تحقق، وردود متأخرة', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('حديث ⇒ بلا طلب؛ بعد انتهاء الصلاحية ⇒ طلب واحد جديد (لا حفظ طوال الجلسة)', async () => {
    signedInWith(FRESH)
    vi.useFakeTimers({ toFake: ['Date'] })
    const { loadPaymentMethods, METHODS_TTL_MS } = await import('./tabby')

    await loadPaymentMethods()
    vi.setSystemTime(Date.now() + METHODS_TTL_MS - 1000)
    await loadPaymentMethods()
    expect(paths()).toEqual(['/payments/methods'])

    vi.setSystemTime(Date.now() + 2000)
    await Promise.all([loadPaymentMethods(), loadPaymentMethods()])
    expect(paths()).toEqual(['/payments/methods', '/payments/methods'])
  })

  it('الإبطال الصريح (حفظ الإعدادات) يجعل الطلب التالي يذهب للخادم ويُبلغ المشتركين', async () => {
    signedInWith(FRESH)
    const { loadPaymentMethods, invalidatePaymentMethods } = await import('./tabby')
    await loadPaymentMethods()
    invalidatePaymentMethods()
    await loadPaymentMethods()
    expect(paths()).toEqual(['/payments/methods', '/payments/methods'])
  })

  it('الحدّ الجديد يصل بعد الإبطال: يُعرض ما أعلنه الخادم الآن لا المحفوظ', async () => {
    signedInWith(FRESH)
    let min = 10_100
    vi.mocked(fetch).mockImplementation(async (url) => {
      const path = new URL(String(url)).pathname.replace(/^\/api/, '')
      calls.push({ path, authorization: null })
      return reply({ tabby: { enabled: true, publicKey: 'pk', merchantCode: 'ETRA', minAmountMinor: min } })
    })
    const { loadPaymentMethods, invalidatePaymentMethods } = await import('./tabby')
    expect((await loadPaymentMethods()).tabby.minAmountMinor).toBe(10_100)
    min = 20_000
    expect((await loadPaymentMethods()).tabby.minAmountMinor).toBe(10_100)
    invalidatePaymentMethods()
    expect((await loadPaymentMethods()).tabby.minAmountMinor).toBe(20_000)
  })

  it('ردٌّ متأخر لطلب أقدم لا يُحفظ فوق ردّ أحدث منه', async () => {
    signedInWith(FRESH)
    const resolvers: Array<(value: Response) => void> = []
    vi.mocked(fetch).mockImplementation(async (url) => {
      calls.push({ path: new URL(String(url)).pathname.replace(/^\/api/, ''), authorization: null })
      return new Promise<Response>((resolve) => resolvers.push(resolve))
    })
    const { loadPaymentMethods } = await import('./tabby')
    const older = loadPaymentMethods()
    await vi.waitFor(() => expect(resolvers).toHaveLength(1))
    const newer = loadPaymentMethods({ force: true })
    await vi.waitFor(() => expect(resolvers).toHaveLength(2))

    resolvers[1]!(reply({ tabby: { enabled: true, publicKey: 'pk', merchantCode: 'ETRA', minAmountMinor: 20_000 } }))
    await newer
    resolvers[0]!(reply({ tabby: { enabled: true, publicKey: 'pk', merchantCode: 'ETRA', minAmountMinor: 10_100 } }))
    await older

    // المحفوظ هو الأحدث: الطلب التالي يعيده بلا شبكة.
    expect((await loadPaymentMethods()).tabby.minAmountMinor).toBe(20_000)
    expect(resolvers).toHaveLength(2)
  })

  it('فشل الشبكة لا يُحفظ ولا يعرض تابي (fail closed)، والطلب التالي يحاول', async () => {
    signedInWith(FRESH)
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'))
    const { loadPaymentMethods } = await import('./tabby')
    expect((await loadPaymentMethods()).tabby.enabled).toBe(false)
    expect((await loadPaymentMethods()).tabby.enabled).toBe(true)
  })
})
