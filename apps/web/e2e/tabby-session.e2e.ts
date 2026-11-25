import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  COURSE_ID,
  bootcampFixture,
  collectPageErrors,
  mockApi,
  stubTabbyWidgets,
  type ApiCall,
} from './fixtures'

/*
 * فحص تابي (QA round 1، الملاحظة ٢) — حساب الفحص المسجّل يفتح صفحة معسكر
 * مباشرة أو يحدّثها، فلا يظهر إعلان تابي ولا خياره (٣ من ٤ تحميلات مباشرة).
 *
 * السبب كما رُصد: `/payments/methods` مسار عام (`OptionalJwtAuthGuard`)، فرمز
 * منتهٍ (تحديث بعد ربع ساعة) أو غائب (تبويب جديد) يُعامل زائراً بـ٢٠٠ لا ٤٠١،
 * فيُحفظ «تابي مطفأ» ولا يُطلب ثانيةً حتى بعد أن يُستعاد الدخول.
 *
 * الخادم هنا يتصرّف كالحقيقي في الوضع التجريبي: الرمز الصالح لحساب الفحص
 * وحده يرى تابي، وأي رمز آخر (منتهٍ، غائب، حساب خارج القائمة) يراه مطفأ.
 */

const FRESH = 'qa-fresh-access-token'
const OTHER = 'not-allowlisted-access-token'
const QA_USER = { id: 'qa-1', email: 'qa@example.test', fullName: 'حساب الفحص', role: 'STUDENT' }

/** JWT منتهٍ منذ دقيقة — ما يبقى في `sessionStorage` بعد ربع ساعة. */
const EXPIRED = [
  'e30',
  Buffer.from(JSON.stringify({ sub: QA_USER.id, exp: Math.floor(Date.now() / 1000) - 60 })).toString(
    'base64url',
  ),
  'signature',
].join('.')

/*
 * مهلة ظهور تابي بعد التجديد. الواجهة تنتظر `/auth/refresh` **عمداً** قبل طلب
 * طرق الدفع، والتجديد المُعترَض يمرّ بعامل Playwright الذي يمرّر كل أصول الصفحة
 * أيضاً (`mockApi` على `**\/*`) — تحت الحمل المتوازي رُصد وصول ردّه بعد ٧٫٥ ث
 * من طلبه والصفحة تطلب طرق الدفع بعده بأقلّ من ١ مللي ث. المهلة للتجديد وحده؛
 * «لا طلب مجهول» و«كل تحميل» يبقيان مفحوصَين كما هما.
 */
const AFTER_RESTORE = { timeout: 20_000 }

const ENABLED = { tabby: { enabled: true, publicKey: 'pk_test_fixture', merchantCode: 'ETRA', minAmountMinor: 10100 } }
const DISABLED = { tabby: { enabled: false, publicKey: null, merchantCode: null } }

function bearer(call: ApiCall): string | null {
  return call.request.headers().authorization ?? null
}

async function qaServer(context: BrowserContext, options: { refresh?: 'ok' | 'fail' } = {}) {
  const calls = await mockApi(context, (call) => {
    if (call.path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (call.path === '/payments/methods') {
      return bearer(call) === `Bearer ${FRESH}` ? ENABLED : DISABLED
    }
    return undefined
  })
  // بعد `mockApi` عمداً: المسار الأحدث تسجيلاً يُسأل أولاً.
  await context.route('**/api/auth/refresh', async (route) => {
    calls.push({ method: 'POST', path: '/auth/refresh', body: null, request: route.request() })
    if (options.refresh === 'fail') {
      await route.fulfill({ status: 401, json: { success: false, error: 'جلسة منتهية' } })
      return
    }
    // زمن استعلامات الخادم: ما يكفي ليسبقه `/payments/methods` لو لم ينتظره.
    await new Promise((resolve) => setTimeout(resolve, 400))
    await route.fulfill({ json: { success: true, data: { accessToken: FRESH, user: QA_USER } } })
  })
  const widgets = await stubTabbyWidgets(context)
  return { calls, widgets }
}

/** جلسة كما يتركها المتصفّح بعد ربع ساعة من الدخول: الرمز منتهٍ والكعكة حيّة. */
async function staleSession(context: BrowserContext) {
  await context.addInitScript(
    ({ token, user }) => {
      sessionStorage.setItem('etra-auth', '1')
      sessionStorage.setItem('etra-access-token', token)
      sessionStorage.setItem('etra-user', JSON.stringify(user))
      localStorage.setItem('etra-role', 'student')
    },
    { token: EXPIRED, user: QA_USER },
  )
}

async function expectTabbyVisible(page: Page) {
  await expect(page.getByTestId('tabby-promo')).toBeVisible(AFTER_RESTORE)
  await expect(page.getByTestId('tabby-promo-rendered')).toHaveText('330.00')
  await page.getByRole('button', { name: 'سجّل الآن' }).first().click()
  await expect(page.getByTestId('tabby-option')).toBeVisible()
}

const methodsCalls = (calls: ApiCall[]) => calls.filter((c) => c.path === '/payments/methods')

test('تحميل مباشر بعد استعادة الجلسة: تابي ظاهر، وطرق الدفع تُطلب بعد التجديد', async ({
  page,
  context,
}) => {
  const errors = collectPageErrors(page)
  await staleSession(context)
  const { calls } = await qaServer(context)

  await page.goto('/bootcamps/web-bootcamp')
  await expectTabbyVisible(page)

  const order = calls.map((c) => c.path).filter((p) => p === '/auth/refresh' || p === '/payments/methods')
  expect(order[0], 'التجديد يسبق طرق الدفع').toBe('/auth/refresh')
  for (const call of methodsCalls(calls)) expect(bearer(call)).toBe(`Bearer ${FRESH}`)
  expect(errors).toEqual([])
})

test('تحديث الصفحة عشر مرات بجلسة منتهية الرمز: تابي في كل مرة', async ({ page, context }) => {
  test.slow()
  const errors = collectPageErrors(page)
  await staleSession(context)
  const { calls, widgets } = await qaServer(context)

  for (let attempt = 1; attempt <= 10; attempt += 1) {
    if (attempt === 1) await page.goto('/bootcamps/web-bootcamp')
    else await page.reload()
    await expect(page.getByTestId('tabby-promo'), `المحاولة ${attempt}`).toBeVisible(AFTER_RESTORE)
    await expect(page.getByTestId('tabby-promo-rendered')).toHaveText('330.00')
  }
  // لا ردّ مجهول لحساب الفحص في أي تحميل.
  expect(methodsCalls(calls).every((call) => bearer(call) === `Bearer ${FRESH}`)).toBe(true)
  // سكربت الإعلان مرّة لكل تحميل صفحة لا أكثر.
  expect(widgets.promo).toBe(10)
  expect(errors).toEqual([])
})

test('تبويب جديد (لا جلسة في التبويب) لمن دخل سابقاً: تُستعاد الجلسة ثم يظهر تابي', async ({
  page,
  context,
}) => {
  await context.addInitScript(() => localStorage.setItem('etra-role', 'student'))
  const { calls } = await qaServer(context)

  await page.goto('/bootcamps/web-bootcamp')
  await expectTabbyVisible(page)
  expect(calls.filter((c) => c.path === '/auth/refresh')).toHaveLength(1)
})

test('ردّ مجهول سبق الجلسة: يُطلب من جديد حين تُستعاد، ولا يبقى «تابي مطفأ»', async ({
  page,
  context,
}) => {
  const { calls } = await qaServer(context)

  await page.goto('/bootcamps/web-bootcamp')
  await expect(page.getByRole('heading', { level: 1, name: 'معسكر تطوير الويب' })).toBeVisible()
  await expect.poll(() => methodsCalls(calls).length).toBe(1)
  await expect(page.getByTestId('tabby-promo')).toHaveCount(0)

  // ما يفعله `saveBackendSession` عند الدخول أو التجديد — بلا إعادة تحميل.
  await page.evaluate(
    ({ token, user }) => {
      sessionStorage.setItem('etra-auth', '1')
      sessionStorage.setItem('etra-access-token', token)
      sessionStorage.setItem('etra-user', JSON.stringify(user))
      localStorage.setItem('etra-role', 'student')
      window.dispatchEvent(new CustomEvent('etra-auth-changed'))
    },
    { token: FRESH, user: QA_USER },
  )

  await expectTabbyVisible(page)
  expect(bearer(methodsCalls(calls).at(-1) as ApiCall)).toBe(`Bearer ${FRESH}`)

  // والعكس: الخروج يُبطل ردّ الحساب.
  await page.evaluate(() => {
    sessionStorage.clear()
    localStorage.removeItem('etra-role')
    window.dispatchEvent(new CustomEvent('etra-auth-changed'))
  })
  await expect(page.getByTestId('tabby-promo')).toHaveCount(0)
  await expect(page.getByTestId('tabby-option')).toHaveCount(0)
})

test('حساب خارج قائمة الفحص في الوضع التجريبي: لا إعلان ولا خيار', async ({ page, context }) => {
  await context.addInitScript(
    ({ token, user }) => {
      sessionStorage.setItem('etra-auth', '1')
      sessionStorage.setItem('etra-access-token', token)
      sessionStorage.setItem('etra-user', JSON.stringify(user))
      localStorage.setItem('etra-role', 'student')
    },
    { token: OTHER, user: { ...QA_USER, id: 'student-2', email: 'student@example.test' } },
  )
  const { calls } = await qaServer(context)

  await page.goto('/bootcamps/web-bootcamp')
  await page.getByRole('button', { name: 'سجّل الآن' }).first().click()
  await expect(page.getByText('هل لديك كوبون خصم؟')).toBeVisible()
  await expect.poll(() => methodsCalls(calls).length).toBeGreaterThan(0)
  expect(bearer(methodsCalls(calls)[0] as ApiCall)).toBe(`Bearer ${OTHER}`)
  await expect(page.getByTestId('tabby-promo')).toHaveCount(0)
  await expect(page.getByTestId('tabby-option')).toHaveCount(0)
})

test('زائر لم يدخل قط: لا تجديد ولا رمز، وتابي التجريبي مخفيّ', async ({ page, context }) => {
  const { calls, widgets } = await qaServer(context)

  await page.goto('/bootcamps/web-bootcamp')
  await expect(page.getByRole('heading', { level: 1, name: 'معسكر تطوير الويب' })).toBeVisible()
  await expect.poll(() => methodsCalls(calls).length).toBe(1)
  expect(bearer(methodsCalls(calls)[0] as ApiCall)).toBeNull()
  expect(calls.some((c) => c.path === '/auth/refresh')).toBe(false)
  await expect(page.getByTestId('tabby-promo')).toHaveCount(0)
  expect(widgets.promo).toBe(0)
})

test('فشل التجديد على صفحة المعسكر: الصفحة تبقى، بلا تحويل إلى الدخول', async ({ page, context }) => {
  await staleSession(context)
  await qaServer(context, { refresh: 'fail' })

  await page.goto('/bootcamps/web-bootcamp')
  await expect(page.getByRole('heading', { level: 1, name: 'معسكر تطوير الويب' })).toBeVisible()
  await expect(page.getByTestId('tabby-promo')).toHaveCount(0)
  await expect(page).toHaveURL(/\/bootcamps\/web-bootcamp$/)
})

test('التنقّل داخل التطبيق: الإعلان يتبع الصفحة بمضيف واحد وسكربت واحد', async ({
  page,
  context,
  isMobile,
}) => {
  const errors = collectPageErrors(page)
  await staleSession(context)
  await context.addInitScript((id) => {
    if (!localStorage.getItem('etra-cart')) {
      localStorage.setItem(
        'etra-cart',
        JSON.stringify([{ id, title: 'معسكر تطوير الويب', priceSar: 330 }]),
      )
    }
  }, COURSE_ID)
  const { calls, widgets } = await qaServer(context)

  await page.goto('/bootcamps/web-bootcamp')
  await expect(page.getByTestId('tabby-promo-rendered')).toHaveText('330.00', AFTER_RESTORE)

  if (isMobile) await page.getByRole('button', { name: 'فتح قائمة التنقل' }).click()
  await page.getByRole('link', { name: 'السلة' }).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/cart$/)
  await expect(page.getByTestId('tabby-promo-rendered')).toBeVisible()

  await page.goBack()
  await expect(page).toHaveURL(/\/bootcamps\/web-bootcamp$/)
  await expect(page.getByTestId('tabby-promo-rendered')).toHaveText('330.00')

  await expect(page.locator('#etra-tabby-promo')).toHaveCount(1)
  expect(widgets.promo, 'سكربت الإعلان يُحمَّل مرّة').toBe(1)
  expect(methodsCalls(calls), 'طرق الدفع مرّة للجلسة نفسها').toHaveLength(1)
  expect(errors).toEqual([])
})
