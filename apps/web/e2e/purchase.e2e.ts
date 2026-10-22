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
