import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  COURSE_ID,
  bootcampFixture,
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
  stubTabbyWidgets,
  tabbyWidgetCalls,
  waitForCall,
  type ApiCall,
} from './fixtures'

/*
 * التقسيط مع تابي — من الإعلان حتى صفحة النتيجة.
 *
 * صفحة تابي نفسها لا تُفتح: `checkout.tabby.sa` يُعترض بصفحة بديلة تكفي
 * لإثبات أن التحويل حدث في النافذة نفسها وإلى الرابط الذي ردّه الخادم.
 */

const TABBY_METHODS = {
  tabby: { enabled: true, publicKey: 'pk_test_fixture', merchantCode: 'ETRA' },
}
const TABBY_URL = 'https://checkout.tabby.sa/?sessionId=fixture-session'
const PAYMENT = { id: 'aa8752c8-12e0-4b28-9f62-82667ff1cc03', status: 'PENDING' }
const REJECTION =
  'نأسف، تابي غير قادرة على الموافقة على هذه العملية. الرجاء استخدام طريقة دفع أخرى.'
const SHOTS = process.env.TABBY_SHOTS_DIR

type Eligibility =
  | { available: true; needsPhone: false }
  | { available: false; needsPhone: true }
  | { available: false; needsPhone: false; reason: string; message: string }

async function stubTabbySite(context: BrowserContext) {
  // يُسجَّل بعد `mockApi` فيسبقه: Playwright يطابق آخر مسار مُسجَّل أولاً.
  await context.route('https://checkout.tabby.sa/**', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html lang="ar"><body><h1>صفحة تابي التجريبية</h1></body></html>',
    }),
  )
}

async function tabbyApi(
  context: BrowserContext,
  options: {
    eligibility?: (call: ApiCall) => Eligibility
    course?: (call: ApiCall) => unknown
    methods?: unknown
    bootcamp?: unknown
  } = {},
) {
  const calls = await mockApi(context, (call) => {
    const { method, path } = call
    if (path === '/courses/bootcamps/web-bootcamp') return options.bootcamp ?? bootcampFixture()
    if (path === '/payments/methods') return options.methods ?? TABBY_METHODS
    if (method === 'POST' && path === '/payments/tabby/eligibility') {
      return options.eligibility?.(call) ?? { available: true, needsPhone: false }
    }
    if (method === 'POST' && path === '/payments/course') {
      return options.course?.(call) ?? { payment: PAYMENT, paymentUrl: TABBY_URL }
    }
    return undefined
  })
  await stubTabbySite(context)
  await stubTabbyWidgets(context)
  return calls
}

async function openBuyFlow(page: Page) {
  await page.goto('/bootcamps/web-bootcamp')
  await expect(page.getByRole('heading', { level: 1, name: 'معسكر تطوير الويب' })).toBeVisible()
  await page.getByRole('button', { name: 'سجّل الآن' }).first().click()
  await expect(page.getByText('هل لديك كوبون خصم؟')).toBeVisible()
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return
  await page.screenshot({
    path: `${SHOTS}/${name}-${page.viewportSize()?.width ?? 0}.png`,
    fullPage: false,
  })
}

/*
 * فحص تابي (QA round 1، الملاحظة ١): الرسائل من ودجات تابي الرسمية وحدها.
 * لا يُفحص هنا أي رقم قسط — ذلك حساب تابي. ما يُفحص هو ما **تسلّمه** تابي:
 * الإعدادات الرسمية والمبلغ النهائي الحالي، وإعادة التهيئة كلما تغيّر.
 */

const OFFICIAL = {
  currency: 'SAR',
  lang: 'ar',
  publicKey: 'pk_test_fixture',
  merchantCode: 'ETRA',
}

/** الكوبون يخصم ربع السعر — كما يردّه `/payments/quote`. */
async function quoteWithCoupon(context: BrowserContext, listPrice = 330) {
  await context.route('**/api/payments/quote', async (route) => {
    const body = route.request().postDataJSON() as { couponCode?: string }
    const total = body.couponCode ? listPrice * 0.75 : listPrice
    await route.fulfill({
      json: {
        success: true,
        data: {
          listPrice,
          studentDiscountPct: 0,
          studentDiscount: 0,
          afterStudent: listPrice,
          couponDiscount: listPrice - total,
          total,
        },
      },
    })
  })
}

test('الإعلان الرسمي تحت السعر: TabbyPromo بإعداداتها الرسمية والسعر الحالي', async ({
  page,
  context,
}) => {
  const errors = collectPageErrors(page)
  await tabbyApi(context)

  await page.goto('/bootcamps/web-bootcamp')
  await expect(page.getByTestId('tabby-promo-rendered')).toHaveText('330.00')
  expect(await tabbyWidgetCalls(page, 'promo')).toEqual([
    { selector: '#etra-tabby-promo', price: '330.00', source: 'product', ...OFFICIAL },
  ])
  // لا نصّ مخصّص ولا نافذة مخصّصة بقيت.
  await expect(page.getByText('4 دفعات بقيمة')).toHaveCount(0)
  await expect(page.getByText('حتى 12 شهرًا')).toHaveCount(0)
  await expect(page.locator('iframe[src*="tabby"]')).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  await shot(page, 'product-promo')
  expect(errors).toEqual([])
})

test('معسكر بـ١٠٠ ﷼: TabbyPromo تستلم 100.00 — والحساب لتابي', async ({ page, context }) => {
  await tabbyApi(context, {
    bootcamp: bootcampFixture({
      course: { ...bootcampFixture().course, price: 100, compareAtPrice: null },
    }),
  })

  await page.goto('/bootcamps/web-bootcamp')
  await expect(page.getByTestId('tabby-promo-rendered')).toHaveText('100.00')
  const [call] = await tabbyWidgetCalls(page, 'promo')
  expect(call?.price).toBe('100.00')
})

test('الكوبون يغيّر المبلغ: الإعلان يُعاد تهيئته بالمبلغ الجديد ثم يعود بإزالته', async ({
  page,
  context,
}) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'STUDENT')
  await tabbyApi(context)
  await quoteWithCoupon(context)

  await openBuyFlow(page)
  await page.getByRole('button', { name: 'نعم، عندي كوبون' }).click()
  await page.getByLabel('أدخل رمز الكوبون').fill('ETRA25')
  await page.getByRole('button', { name: 'تطبيق' }).click()
  await expect(page.getByTestId('tabby-promo-rendered')).toHaveText('247.50')

  await page.getByRole('button', { name: 'إزالة الكوبون' }).click()
  await expect(page.getByTestId('tabby-promo-rendered')).toHaveText('330.00')

  const prices = (await tabbyWidgetCalls(page, 'promo')).map((call) => call.price)
  expect(prices).toEqual(['330.00', '247.50', '330.00'])
  // إعادة التهيئة على المضيف نفسه: لا تكرار.
  await expect(page.locator('#etra-tabby-promo')).toHaveCount(1)
  expect(errors).toEqual([])
})

test('بطاقة تابي الرسمية: تظهر باختيار تابي وحده وبالمبلغ المستحق', async ({ page, context }) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'STUDENT')
  await tabbyApi(context)

  await openBuyFlow(page)
  const tabby = page.getByTestId('tabby-option').first()
  await expect(tabby).toBeVisible()
  // قبل الاختيار: لا بطاقة.
  await expect(page.getByTestId('tabby-card')).toHaveCount(0)

  await tabby.getByRole('radio').check()
  await expect(tabby.getByTestId('tabby-card-rendered')).toHaveText('330.00')
  expect(await tabbyWidgetCalls(page, 'card')).toEqual([
    { selector: '#etra-tabby-card', price: '330.00', ...OFFICIAL },
  ])
  await shot(page, 'picker-tabby-card')

  await page.getByRole('radio', { name: 'بطاقة بنكية / ائتمانية' }).check()
  await expect(page.getByTestId('tabby-card')).toHaveCount(0)

  // العودة إلى تابي: المضيف نفسه، لا نسختان.
  await tabby.getByRole('radio').check()
  await expect(tabby.getByTestId('tabby-card-rendered')).toHaveText('330.00')
  await expect(page.locator('#etra-tabby-card')).toHaveCount(1)
  expect(errors).toEqual([])
})

test('بطاقة تابي تتبع الكوبون: تُعاد تهيئتها بالمبلغ بعد الخصم', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  await tabbyApi(context)
  await quoteWithCoupon(context)

  await openBuyFlow(page)
  await page.getByTestId('tabby-option').first().getByRole('radio').check()
  await expect(page.getByTestId('tabby-card-rendered')).toHaveText('330.00')

  await page.getByRole('button', { name: 'نعم، عندي كوبون' }).click()
  await page.getByLabel('أدخل رمز الكوبون').fill('ETRA25')
  await page.getByRole('button', { name: 'تطبيق' }).click()
  await expect(page.getByTestId('tabby-card-rendered')).toHaveText('247.50')
})

test('سكربت تابي محجوب (مانع إعلانات): لا مساحة فارغة، والخيار يبقى', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  await tabbyApi(context)
  await context.route('https://checkout.tabby.ai/**', (route) => route.abort())

  await openBuyFlow(page)
  await expect(page.getByTestId('tabby-promo')).toHaveCount(0)
  const tabby = page.getByTestId('tabby-option').first()
  await tabby.getByRole('radio').check()
  await expect(page.getByTestId('tabby-card')).toHaveCount(0)
  await expect(tabby.getByRole('radio')).toBeChecked()
})

test('اختيار تابي: الطلب يحمل الطريقة، والتحويل في النافذة نفسها', async ({ page, context }) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'STUDENT')
  const calls = await tabbyApi(context)

  await openBuyFlow(page)
  const tabby = page.getByTestId('tabby-option').first()
  await expect(tabby).toContainText('ادفع لاحقًا مع تابي')
  await tabby.getByRole('radio').check()
  await expectNoHorizontalOverflow(page)
  await shot(page, 'picker-tabby')

  await page.getByRole('button', { name: 'لا، الدفع مباشرة' }).click()
  const created = await waitForCall(calls, 'POST', '/payments/course')
  expect(created.body).toEqual({ courseId: COURSE_ID, method: 'tabby' })
  await page.waitForURL(TABBY_URL)
  await expect(page.getByRole('heading', { name: 'صفحة تابي التجريبية' })).toBeVisible()
  expect(errors).toEqual([])
})

test('بلا جوال: الحقل يظهر، والرقم الخاطئ لا يُرسل، والصحيح يُرسل مع الطلب', async ({
  page,
  context,
}) => {
  await signIn(context, 'STUDENT')
  const calls = await tabbyApi(context, {
    eligibility: ({ body }) =>
      (body as { phone?: string }).phone
        ? { available: true, needsPhone: false }
        : { available: false, needsPhone: true },
  })

  await openBuyFlow(page)
  await page.getByTestId('tabby-option').first().getByRole('radio').check()
  const phone = page.getByLabel('رقم الجوال (تصلك عليه رسالة تحقق من تابي)')
  await expect(phone).toBeVisible()
  await shot(page, 'picker-phone')

  await phone.fill('0123')
  await expect(page.getByText('أدخل رقم جوال سعودي صحيحاً يبدأ بـ05.')).toBeVisible()
  await page.getByRole('button', { name: 'لا، الدفع مباشرة' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'أكمل بيانات التقسيط' })).toBeVisible()
  expect(calls.some((c) => c.path === '/payments/course')).toBe(false)
  // الخطّ يبقى مفتوحاً ليُكمل الجوال.
  await expect(phone).toBeVisible()

  await phone.fill('0501234567')
  await expect
    .poll(() =>
      calls.find(
        (c) =>
          c.path === '/payments/tabby/eligibility' &&
          (c.body as { phone?: string }).phone === '0501234567',
      ),
    )
    .toBeTruthy()
  await page.getByRole('button', { name: 'لا، الدفع مباشرة' }).click()
  const created = await waitForCall(calls, 'POST', '/payments/course')
  expect(created.body).toEqual({ courseId: COURSE_ID, method: 'tabby', phone: '0501234567' })
  await page.waitForURL(TABBY_URL)
})

test('رفض الفحص المسبق: تابي معطّل برسالته والبطاقة تعمل كما هي', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const calls = await tabbyApi(context, {
    eligibility: () => ({
      available: false,
      needsPhone: false,
      reason: 'not_available',
      message: REJECTION,
    }),
    course: () => ({
      payment: PAYMENT,
      paymentUrl: 'https://pay.streampay.test/link/fixture-1',
    }),
  })

  await openBuyFlow(page)
  const tabby = page.getByTestId('tabby-option').first()
  await expect(tabby.getByRole('alert')).toHaveText(REJECTION)
  await expect(tabby.getByRole('radio')).toBeDisabled()
  await shot(page, 'picker-rejected')

  await page.getByRole('button', { name: 'لا، الدفع مباشرة' }).click()
  const created = await waitForCall(calls, 'POST', '/payments/course')
  expect(created.body).toEqual({ courseId: COURSE_ID })
  await expect(page.getByRole('dialog', { name: 'إتمام الدفع' })).toBeVisible()
})

test('رفض عند إنشاء الجلسة (٤٢٢): لا تحويل، والرسالة المعتمدة', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  await tabbyApi(context)
  // ٤٢٢ حقيقي: `mockApi` يردّ ٢٠٠ دائماً، فيُسجَّل مسار أسبق لهذا النداء.
  await context.route('**/api/payments/course', (route) =>
    route.fulfill({
      status: 422,
      json: { success: false, error: { message: REJECTION } },
    }),
  )

  await openBuyFlow(page)
  await page.getByTestId('tabby-option').first().getByRole('radio').check()
  await page.getByRole('button', { name: 'لا، الدفع مباشرة' }).click()
  await expect(page.getByTestId('tabby-option').first().getByRole('alert')).toHaveText(REJECTION)
  await expect(page).toHaveURL(/\/bootcamps\/web-bootcamp/)
})

test('تابي مطفأ على الخادم: لا إعلان ولا خيار — الصفحة كما كانت', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  await tabbyApi(context, {
    methods: { tabby: { enabled: false, publicKey: null, merchantCode: null } },
  })

  await openBuyFlow(page)
  await expect(page.getByTestId('tabby-promo')).toHaveCount(0)
  await expect(page.getByTestId('tabby-option')).toHaveCount(0)
})

test('السلّة: الإعلان يتبع الإجمالي بعد الكوبون، وتابي يحوّل ويُبقي السلّة', async ({
  page,
  context,
}) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'STUDENT')
  await context.addInitScript((id) => {
    if (!localStorage.getItem('etra-cart')) {
      localStorage.setItem(
        'etra-cart',
        JSON.stringify([{ id, title: 'معسكر تطوير الويب', priceSar: 330 }]),
      )
    }
  }, COURSE_ID)
  const calls = await tabbyApi(context, {})
  await quoteWithCoupon(context)

  await page.goto('/cart')
  const promo = page.getByTestId('tabby-promo-rendered')
  await expect(promo).toHaveText('330.00')
  await expectNoHorizontalOverflow(page)
  await shot(page, 'cart')

  await page.getByLabel('رمز الخصم').fill('ETRA25')
  await page.getByRole('button', { name: 'تفعيل' }).click()
  await expect(promo).toHaveText('247.50')
  const promoCalls = await tabbyWidgetCalls(page, 'promo')
  expect(promoCalls.map((call) => call.price)).toEqual(['330.00', '247.50'])
  expect(promoCalls.every((call) => call.source === 'cart')).toBe(true)

  await page.getByTestId('tabby-option').getByRole('radio').check()
  await expect(page.getByTestId('tabby-card-rendered')).toHaveText('247.50')
  expect(errors).toEqual([])
  await page.getByRole('button', { name: 'إكمال الطلب' }).click()
  const created = await waitForCall(calls, 'POST', '/payments/course')
  expect(created.body).toEqual({ courseId: COURSE_ID, couponCode: 'ETRA25', method: 'tabby' })
  await page.waitForURL(TABBY_URL)
  // التخزين المحلي لأصل إترا لا لأصل تابي: نعود ثم نقرأ.
  await page.goto('/cart')
  await expect(page.getByRole('heading', { name: 'معسكر تطوير الويب' })).toBeVisible()
})

test.describe('صفحة النتيجة بعد تابي', () => {
  async function openResult(
    page: Page,
    context: BrowserContext,
    outcome: string,
    status: string,
  ) {
    await signIn(context, 'STUDENT')
    await context.addInitScript((id) => {
      localStorage.setItem(
        'etra-cart',
        JSON.stringify([{ id, title: 'معسكر تطوير الويب', priceSar: 330 }]),
      )
    }, COURSE_ID)
    const calls = await mockApi(context, ({ path }) =>
      path.startsWith(`/payments/mine/${PAYMENT.id}`)
        ? { id: PAYMENT.id, status, courseId: COURSE_ID }
        : undefined,
    )
    await page.goto(
      `/payment/callback?paymentId=${PAYMENT.id}&gateway=tabby&outcome=${outcome}&payment_id=tabby-x`,
    )
    return calls
  }

  test('الإلغاء: رسالة تابي المعتمدة، والسلّة باقية', async ({ page, context }) => {
    const calls = await openResult(page, context, 'cancel', 'FAILED')
    await expect(page.getByRole('heading', { name: 'أُلغيت الدفعة' })).toBeVisible()
    await expect(
      page.getByText('لقد ألغيت الدفعة. فضلاً حاول مجددًا أو اختر طريقة دفع أخرى.'),
    ).toBeVisible()
    await waitForCall(calls, 'POST', `/payments/mine/${PAYMENT.id}/sync`)
    // إعادة المحاولة من السلّة لا من سجلّ المدفوعات.
    await expect(page.getByRole('link', { name: 'العودة إلى السلة' })).toHaveAttribute('href', '/cart')
    await shot(page, 'result-cancel')
    const cart = await page.evaluate(() => localStorage.getItem('etra-cart'))
    expect(cart).toContain(COURSE_ID)
  })

  test('الإلغاء قبل أن تقلب تابي الحالة: الرسالة فوراً والاستطلاع مستمر', async ({ page, context }) => {
    const calls = await openResult(page, context, 'cancel', 'PENDING')
    await expect(page.getByRole('heading', { name: 'أُلغيت الدفعة' })).toBeVisible()
    await expect(
      page.getByText('لقد ألغيت الدفعة. فضلاً حاول مجددًا أو اختر طريقة دفع أخرى.'),
    ).toBeVisible()
    // لا يُعلَن نجاح ولا تُفرَّغ السلّة من رابط العودة وحده.
    await expect(page.getByRole('heading', { name: 'تم تأكيد الدفع' })).toHaveCount(0)
    await expect
      .poll(() => calls.filter((c) => c.path.startsWith(`/payments/mine/${PAYMENT.id}`)).length)
      .toBeGreaterThan(1)
    const cart = await page.evaluate(() => localStorage.getItem('etra-cart'))
    expect(cart).toContain(COURSE_ID)
  })

  test('رابط نجاح والخادم لم يؤكّد: انتظار لا نجاح', async ({ page, context }) => {
    await openResult(page, context, 'success', 'PENDING')
    await expect(page.getByRole('heading', { name: 'بانتظار تأكيد الدفع' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'تم تأكيد الدفع' })).toHaveCount(0)
    const cart = await page.evaluate(() => localStorage.getItem('etra-cart'))
    expect(cart).toContain(COURSE_ID)
  })

  test('الرفض: رسالة الرفض المعتمدة', async ({ page, context }) => {
    await openResult(page, context, 'failure', 'FAILED')
    await expect(page.getByText(REJECTION)).toBeVisible()
  })

  test('النجاح: مزامنة من الخادم، ثم تُفرَّغ السلّة', async ({ page, context }) => {
    await openResult(page, context, 'success', 'PAID')
    await expect(page.getByRole('heading', { name: 'تم تأكيد الدفع' })).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('etra-cart')))
      .not.toContain(COURSE_ID)
  })
})
