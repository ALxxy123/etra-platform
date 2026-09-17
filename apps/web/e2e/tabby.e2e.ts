import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  COURSE_ID,
  bootcampFixture,
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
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
const PAYMENT = { id: 'pay-tabby-1', status: 'PENDING' }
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
  } = {},
) {
  const calls = await mockApi(context, (call) => {
    const { method, path } = call
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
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

test('الإعلان تحت السعر بنص تابي المعتمد، و«اعرف المزيد» تفتح جدولهم', async ({ page, context }) => {
  const errors = collectPageErrors(page)
  await tabbyApi(context)

  await page.goto('/bootcamps/web-bootcamp')
  const promo = page.getByTestId('tabby-promo').first()
  await expect(promo).toBeVisible()
  // 330 × 1.015 ÷ 4 = 83.74 — تُعرض بالأرقام العربية كسائر مبالغ الموقع.
  await expect(promo).toContainText('4 دفعات بقيمة')
  await expect(promo).toContainText('٨٣٫٧٤')
  await expect(promo).toContainText('شهريًا أو حتى 12 شهرًا.')
  await expectNoHorizontalOverflow(page)
  await promo.scrollIntoViewIfNeeded()
  await shot(page, 'product-promo')

  await promo.getByRole('button', { name: 'اعرف المزيد' }).click()
  const dialog = page.getByRole('dialog', { name: 'التقسيط مع تابي' })
  await expect(dialog).toBeVisible()
  const src = await dialog.locator('iframe').getAttribute('src')
  const url = new URL(src ?? '')
  expect(url.origin + url.pathname).toBe(
    'https://checkout.tabby.sa/promos/product-page/installments/ar/',
  )
  expect(url.searchParams.get('price')).toBe('330.00')
  expect(url.searchParams.get('public_key')).toBe('pk_test_fixture')
  expect(url.searchParams.get('merchant_code')).toBe('ETRA')
  await shot(page, 'learn-more')
  expect(errors).toEqual([])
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
  await context.route('**/api/payments/quote', async (route) => {
    const body = route.request().postDataJSON() as { couponCode?: string }
    const total = body.couponCode ? 247.5 : 330
    await route.fulfill({
      json: {
        success: true,
        data: {
          listPrice: 330,
          studentDiscountPct: 0,
          studentDiscount: 0,
          afterStudent: 330,
          couponDiscount: 330 - total,
          total,
        },
      },
    })
  })

  await page.goto('/cart')
  const promo = page.getByTestId('tabby-promo')
  await expect(promo).toContainText('٨٣٫٧٤')
  await expectNoHorizontalOverflow(page)
  await shot(page, 'cart')

  await page.getByLabel('رمز الخصم').fill('ETRA25')
  await page.getByRole('button', { name: 'تفعيل' }).click()
  // 247.5 × 1.015 ÷ 4 = 62.80
  await expect(promo).toContainText('٦٢٫٨٠')

  await page.getByTestId('tabby-option').getByRole('radio').check()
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
