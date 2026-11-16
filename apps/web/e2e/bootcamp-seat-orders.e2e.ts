import { expect, test } from '@playwright/test'
import { bootcampFixture, COURSE_ID, expectNoHorizontalOverflow, mockApi, signIn } from './fixtures'

const API = '/bootcamp-seat-orders'
const orderId = '22222222-2222-4222-8222-222222222222'
const paymentId = '33333333-3333-4333-8333-333333333333'
const token = 'A'.repeat(43)

test('يبدأ طلب الفريق من صفحة المعسكر بالسعر المؤكد من الخادم', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, ({ path, method, request }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (path === `${API}/availability`) return { enabled: true }
    if (path === `${API}/quote/${COURSE_ID}`) {
      const quantity = Number(new URL(request.url()).searchParams.get('quantity'))
      return { courseTitle: 'معسكر تطوير الويب', quantity, unitMinor: '49995', totalMinor: String(quantity * 49995) }
    }
    if (path === API && method === 'POST') return { id: orderId, paymentUrl: 'https://pay.example.test/checkout' }
    return undefined
  })
  await context.route('https://pay.example.test/checkout', (route) => route.fulfill({
    body: '<html><h1>بوابة الدفع التجريبية</h1></html>', contentType: 'text/html; charset=utf-8',
  }))
  await page.goto('/bootcamps/web-bootcamp')
  await page.getByRole('link', { name: 'أهدِ مقعدًا أو اشترِ لفريقك' }).click()
  await page.getByLabel('عدد المقاعد').selectOption('3')
  await page.getByLabel('اسم الجهة في الفاتورة (اختياري)').fill('نادي إترا')
  await expect(page.getByRole('button', { name: 'تابع إلى الدفع' })).toBeEnabled()
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: 'تابع إلى الدفع' }).click()
  await expect(page.getByRole('heading', { name: 'بوابة الدفع التجريبية' })).toBeVisible()
  expect(calls.find((call) => call.path === API && call.method === 'POST')?.body).toEqual({
    courseId: COURSE_ID, quantity: 3, organization: 'نادي إترا',
    expectedTotalMinor: '149985', requestId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
  })
})

test('يتحقق من الدفع ثم يحافظ على رابط الدعوة بعد تحديث الطلب', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  let paid = false
  let issued = false
  await mockApi(context, ({ path, method }) => {
    if (path === `/payments/mine/${paymentId}/sync`) { paid = true; return { status: 'PAID' } }
    if (path === `${API}/${orderId}/invites` && method === 'POST') { issued = true; return { token } }
    if (path === API) return [{
      id: orderId, courseTitle: 'معسكر تطوير الويب', quantity: 1, remaining: 1,
      paymentId, paymentUrl: null, status: paid ? 'READY' : 'CONFIRMING',
      organization: 'نادي إترا', totalMinor: '49995',
      availableInvites: paid && !issued ? 1 : 0,
      invites: issued ? [{ id: 'invite-1', email: 'recipient@example.test', expiresAt: '2026-11-19T10:00:00Z', status: 'INVITED' }] : [],
    }]
    return undefined
  })
  await page.goto(`/student/seat-orders?paymentId=${paymentId}`)
  await expect(page.getByText('متاح للتوزيع')).toBeVisible()
  await page.getByLabel('بريد المستفيد').fill('recipient@example.test')
  await page.getByRole('button', { name: 'أنشئ رابط الدعوة' }).click()
  await expect(page.getByText('دعوة سارية', { exact: false })).toBeVisible()
  await expect(page.getByLabel('رابط الدعوة')).toHaveValue(new RegExp(`/redeem-seat#${token}$`))
  await expectNoHorizontalOverflow(page)
})

test('يستلم الطالب المقعد من الدعوة وينتقل إلى معسكره', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, ({ path, method }) => path === `${API}/claim` && method === 'POST' ? { courseId: COURSE_ID } : undefined)
  await page.goto(`/redeem-seat#${token}`)
  await expect(page).toHaveURL(/\/redeem-seat$/)
  await page.getByRole('button', { name: 'استلم المقعد', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/student/bootcamps/${COURSE_ID}$`))
  expect(calls.find((call) => call.path === `${API}/claim`)?.body).toEqual({ token })
})
