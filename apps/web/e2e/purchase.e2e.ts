import { expect, test } from '@playwright/test'
import {
  COURSE_ID,
  bootcampFixture,
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
  waitForCall,
} from './fixtures'

/*
 * رحلة الشراء من صفحة المعسكر حتى تأكيد الدفع.
 *
 * كُتبت بعد أن ثبت أن اختبار النصّ القديم (`bootcamp-coupon.spec.ts`) كان
 * ينجح والمسار معطوب: «لا، الدفع مباشرة» كانت تعيد السؤال نفسه بدل الدفع،
 * فمن لا كوبون معه لم يصل إلى البوابة من هذه الصفحة إطلاقاً.
 */

const PAYMENT = { id: 'aa8752c8-12e0-4b28-9f62-82667ff1cc02', status: 'PENDING' }
const PAYMENT_URL = 'https://pay.streampay.test/link/fixture-1'
const WALLET_CAPABILITIES = { visible: true, spendEnabled: true, cashbackEnabled: false }
const WALLET_QUOTE = {
  listPrice: 330,
  studentDiscountPct: 0,
  studentDiscount: 0,
  afterStudent: 330,
  couponDiscount: 0,
  total: 330,
}

async function openBootcamp(page: import('@playwright/test').Page) {
  await page.goto('/bootcamps/web-bootcamp')
  await expect(page.getByRole('heading', { level: 1, name: 'معسكر تطوير الويب' })).toBeVisible()
}

test('بلا كوبون: «لا، الدفع مباشرة» تنشئ الدفعة وتفتح الدفع ثم تؤكّده', async ({ page, context }) => {
  const errors = collectPageErrors(page)
  let paid = false
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, ({ method, path }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (method === 'POST' && path === '/payments/course') {
      return { payment: PAYMENT, paymentUrl: PAYMENT_URL }
    }
    if (path === `/payments/mine/${PAYMENT.id}` || path === `/payments/mine/${PAYMENT.id}/sync`) {
      return { id: PAYMENT.id, status: paid ? 'PAID' : 'PENDING' }
    }
    return undefined
  })

  await openBootcamp(page)
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: 'سجّل الآن' }).first().click()
  await expect(page.getByText('هل لديك كوبون خصم؟')).toBeVisible()
  await page.getByRole('button', { name: 'لا، الدفع مباشرة' }).click()

  const created = await waitForCall(calls, 'POST', '/payments/course')
  expect(created.body).toEqual({ courseId: COURSE_ID })

  const checkout = page.getByRole('dialog', { name: 'إتمام الدفع' })
  await expect(checkout).toBeVisible()
  await expect(checkout.getByTestId('sdk-mounted')).toHaveText(PAYMENT_URL)
  // المخرج الدائم إلى صفحة البوابة موجود وإن نجح الإطار.
  await expect(checkout.getByRole('link', { name: 'أكمل الدفع في صفحة البوابة الآمنة' })).toHaveAttribute(
    'href',
    PAYMENT_URL,
  )

  // الـwebhook يؤكّد الدفع في الخادم ⇒ الاستطلاع يلتقطه وينقل إلى صفحة النتيجة.
  paid = true
  await page.waitForURL(/\/payment\/callback\?paymentId=aa8752c8-12e0-4b28-9f62-82667ff1cc02&status=paid/, { timeout: 15_000 })
  await expect(page.getByRole('heading', { name: 'تم تأكيد الدفع' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'افتح معسكراتي' })).toHaveAttribute('href', '/student/bootcamps')
  expect(errors).toEqual([])
})

test('بكوبون: الخصم من الخادم يُعرض، والدفعة تُنشأ بالرمز', async ({ page, context }) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, ({ method, path }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (method === 'POST' && path === '/payments/quote') {
      return {
        listPrice: 330,
        studentDiscountPct: 0,
        studentDiscount: 0,
        afterStudent: 330,
        couponDiscount: 82.5,
        total: 247.5,
      }
    }
    if (method === 'POST' && path === '/payments/course') {
      return { payment: PAYMENT, paymentUrl: PAYMENT_URL }
    }
    return undefined
  })

  await openBootcamp(page)
  await page.getByRole('button', { name: 'سجّل الآن' }).first().click()
  await page.getByRole('button', { name: 'نعم، عندي كوبون' }).click()
  await page.getByLabel('أدخل رمز الكوبون').fill('ETRA25')
  await page.getByRole('button', { name: 'تطبيق' }).click()

  const quote = await waitForCall(calls, 'POST', '/payments/quote')
  expect(quote.body).toEqual({ courseId: COURSE_ID, couponCode: 'ETRA25' })
  const summary = page.getByRole('status').filter({ hasText: 'مطبَّق' })
  await expect(summary).toContainText('خصم الكوبون')
  await expect(summary).toContainText('يُدفع الآن')

  await page.getByRole('button', { name: 'متابعة إلى الدفع' }).first().click()
  const created = await waitForCall(calls, 'POST', '/payments/course')
  expect(created.body).toEqual({ courseId: COURSE_ID, couponCode: 'ETRA25' })
  await expect(page.getByRole('dialog', { name: 'إتمام الدفع' })).toBeVisible()
  expect(errors).toEqual([])
})

test('«تخطّي والمتابعة بلا كوبون» من حقل الرمز تدفع بلا كوبون أيضاً', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, ({ method, path }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (method === 'POST' && path === '/payments/course') {
      return { payment: PAYMENT, paymentUrl: PAYMENT_URL }
    }
    return undefined
  })

  await openBootcamp(page)
  await page.getByRole('button', { name: 'سجّل الآن' }).first().click()
  await page.getByRole('button', { name: 'نعم، عندي كوبون' }).click()
  await page.getByRole('button', { name: 'تخطّي والمتابعة بلا كوبون' }).click()

  const created = await waitForCall(calls, 'POST', '/payments/course')
  expect(created.body).toEqual({ courseId: COURSE_ID })
})

test('الزائر بلا حساب يُنقل إلى الدخول ويعود إلى المعسكر نفسه', async ({ page, context }) => {
  await mockApi(context, ({ path }) =>
    path === '/courses/bootcamps/web-bootcamp' ? bootcampFixture() : undefined,
  )

  await openBootcamp(page)
  await page.getByRole('button', { name: 'سجّل الآن' }).first().click()
  await page.waitForURL(/\/login\?next=%2Fbootcamps%2Fweb-bootcamp/)
})

test('الرصيد الجزئي ينتظر التسعير ثم يتيح الدفع بالبطاقة دون خصم المحفظة', async ({ page, context }) => {
  let releaseQuote = () => {}
  const quoteReady = new Promise<void>(resolve => { releaseQuote = resolve })
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, async ({ path, method }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (path === '/student-wallet/capabilities') return WALLET_CAPABILITIES
    if (path === '/payments/quote' && method === 'POST') {
      await quoteReady
      return {
        ...WALLET_QUOTE,
        funding: { totalMinor: '33000', walletMinor: '0', externalMinor: '33000', eligible: false, reason: 'MIXED_WALLET_DISABLED', availableMinor: '20000' },
      }
    }
    if (path === '/payments/course' && method === 'POST') return { payment: PAYMENT, paymentUrl: PAYMENT_URL }
  })

  await openBootcamp(page)
  await page.getByRole('button', { name: 'سجّل الآن' }).first().click()
  await page.getByRole('checkbox', { name: 'استخدم رصيد محفظة إترا' }).check()
  try {
    await expect(page.getByText('جارٍ حساب تمويل المحفظة…')).toBeVisible()
    await expect(page.getByRole('button', { name: 'لا، الدفع مباشرة' })).toBeDisabled()
    expect(calls.some(call => call.path === '/payments/course')).toBe(false)
  } finally {
    releaseQuote()
  }
  await expect(page.getByText(/رصيدك المتاح.*لا يغطي كامل المبلغ.*يبقى رصيدك كما هو/)).toBeVisible()
  await page.getByRole('button', { name: 'لا، الدفع بالبطاقة' }).click()

  const created = await waitForCall(calls, 'POST', '/payments/course')
  expect(created.body).toEqual({ courseId: COURSE_ID })
  await expect(page.getByRole('dialog', { name: 'إتمام الدفع' })).toBeVisible()
})

test('يمكن إعادة طلب تسعير المحفظة ثم الدفع منها حين تغطي المبلغ', async ({ page, context }) => {
  let quoteAttempts = 0
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (path === '/student-wallet/capabilities') return WALLET_CAPABILITIES
    if (path === '/payments/quote' && method === 'POST') {
      if (++quoteAttempts === 1) return WALLET_QUOTE
      return {
        ...WALLET_QUOTE,
        funding: { totalMinor: '33000', walletMinor: '33000', externalMinor: '0', eligible: true },
      }
    }
    if (path === '/payments/course' && method === 'POST') return { payment: PAYMENT, paymentUrl: PAYMENT_URL }
  })

  await openBootcamp(page)
  await page.getByRole('button', { name: 'سجّل الآن' }).first().click()
  await page.getByRole('checkbox', { name: 'استخدم رصيد محفظة إترا' }).check()
  await expect(page.getByRole('button', { name: 'لا، الدفع مباشرة' })).toBeDisabled()
  await page.getByRole('button', { name: 'إعادة حساب تمويل المحفظة' }).click()
  await expect(page.getByText('من المحفظة:', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'لا، الدفع مباشرة' }).click()

  const created = await waitForCall(calls, 'POST', '/payments/course')
  expect(created.body).toEqual({ courseId: COURSE_ID, useWallet: true, expectedTotalMinor: '33000', expectedWalletMinor: '33000' })
  expect(await created.request.headerValue('idempotency-key')).toBeTruthy()
})

test('الطالب يستخدم رصيد المحفظة ويفتح بوابة البطاقة لدفع المتبقي', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (path === '/student-wallet/capabilities') return WALLET_CAPABILITIES
    if (path === '/payments/quote' && method === 'POST') {
      return {
        ...WALLET_QUOTE,
        funding: { totalMinor: '33000', walletMinor: '20000', externalMinor: '13000', eligible: true },
      }
    }
    if (path === '/payments/course' && method === 'POST') return { payment: PAYMENT, paymentUrl: PAYMENT_URL }
  })

  await openBootcamp(page)
  await page.getByRole('button', { name: 'سجّل الآن' }).first().click()
  await page.getByRole('checkbox', { name: 'استخدم رصيد محفظة إترا' }).check()
  await expect(page.getByText(/من المحفظة:.*المتبقي بالبطاقة:/)).toBeVisible()
  await page.getByRole('button', { name: 'لا، الدفع مباشرة' }).click()

  const created = await waitForCall(calls, 'POST', '/payments/course')
  expect(created.body).toEqual({ courseId: COURSE_ID, useWallet: true, expectedTotalMinor: '33000', expectedWalletMinor: '20000' })
  await expect(page.getByRole('dialog', { name: 'إتمام الدفع' })).toBeVisible()
})

test('من تعارض الدفع بالمحفظة يراجع العميل عمليته السابقة ويفتح رابطها الأصلي', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  let checkoutRequests = 0
  await mockApi(context, ({ path }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (path === '/student-wallet/capabilities') return WALLET_CAPABILITIES
    if (path === '/payments/quote') return {
      ...WALLET_QUOTE,
      funding: { totalMinor: '33000', walletMinor: '20000', externalMinor: '13000', eligible: true },
    }
    if (path === `/payments/mine/${PAYMENT.id}/resume`) return {
      state: 'payable', paymentUrl: PAYMENT_URL, title: 'معسكر تطوير الويب', coursePath: '/bootcamps/web-bootcamp',
    }
  })
  await context.route('**/api/payments/course', async (route) => {
    checkoutRequests += 1
    expect(route.request().postDataJSON()).toMatchObject({ courseId: COURSE_ID, useWallet: true })
    await route.fulfill({ status: 409, json: {
      success: false, error: { message: 'CHECKOUT_ALREADY_EXISTS', paymentId: PAYMENT.id },
    } })
  })
  await context.route(PAYMENT_URL, route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<h1>صفحة الدفع الأصلية</h1>',
  }))

  await openBootcamp(page)
  await page.getByRole('button', { name: 'سجّل الآن' }).first().click()
  await page.getByRole('checkbox', { name: 'استخدم رصيد محفظة إترا' }).check()
  await page.getByRole('button', { name: 'لا، الدفع مباشرة' }).click()
  await page.getByRole('link', { name: 'مراجعة عملية الدفع السابقة' }).click()
  await expect(page.getByRole('heading', { name: 'مراجعة عملية الشراء' })).toBeVisible()
  await page.getByRole('link', { name: 'متابعة الدفع' }).click()
  await expect(page).toHaveURL(PAYMENT_URL)
  await expect(page.getByRole('heading', { name: 'صفحة الدفع الأصلية' })).toBeVisible()
  expect(checkoutRequests).toBe(1)
})

test('التحقق من عملية سابقة مغلقة يرجع العميل لبدء الدفع من المعسكر', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const resume = `/payments/mine/${PAYMENT.id}/resume`
  const details = { title: 'معسكر تطوير الويب', coursePath: '/bootcamps/web-bootcamp' }
  const calls = await mockApi(context, ({ method, path }) => {
    if (path === resume) return method === 'POST'
      ? { ...details, state: 'restart' }
      : { ...details, state: 'review', resultPath: `/payment/callback?paymentId=${PAYMENT.id}` }
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
  })

  await page.goto(`/payment/resume?paymentId=${PAYMENT.id}`)
  await page.getByRole('button', { name: 'التحقّق لدى بوابة الدفع' }).click()
  await waitForCall(calls, 'POST', resume)
  await page.getByRole('link', { name: 'العودة للدفع' }).click()
  await expect(page.getByRole('heading', { level: 1, name: details.title })).toBeVisible()
  expect(calls.some(call => call.method === 'POST' && call.path === '/payments/course')).toBe(false)
})
