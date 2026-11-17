import { expect, test } from '@playwright/test'
import { bootcampFixture, COURSE_ID, expectNoHorizontalOverflow, mockApi, signIn } from './fixtures'

const API = '/bootcamp-seat-orders'
const orderId = '22222222-2222-4222-8222-222222222222'
const paymentId = '33333333-3333-4333-8333-333333333333'
const token = 'A'.repeat(43)

test('تعرض صفحة الإهداء خطأ التحقق وتعيد المحاولة عند رفض الخادم', async ({ page, context }) => {
  let failAvailability = true
  await mockApi(context, () => undefined)
  await page.route('**/api/bootcamp-seat-orders/availability', async (route) => {
    await route.fulfill(failAvailability ? {
      status: 403, json: { success: false, statusCode: 403, error: { message: 'Forbidden' } },
    } : {
      json: { success: true, data: { enabled: false, directGift: false } },
    })
  })
  await page.goto('/gifts')
  await expect(page.getByText('تعذّر التحقق من إتاحة الشراء الآن.')).toBeVisible()
  failAvailability = false
  await page.getByRole('button', { name: 'حاول مرة أخرى' }).click()
  await expect(page.getByText('الشراء المباشر للمقاعد غير متاح حاليًا.')).toBeVisible()
})

test('الحملة والإهداء يظهران للزائر عند إيقاف البيع', async ({ page, context }) => {
  await mockApi(context, ({ path }) => {
    if (path === `${API}/availability`) return { enabled: false }
    if (path === '/courses/bootcamps') return [bootcampFixture()]
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    return undefined
  })
  await page.goto('/')
  const highlights = page.getByRole('region', { name: 'استكشف تجربة إترا' })
  await highlights.getByRole('link', { name: /أهدِ مقعدًا في معسكر/ }).click()
  await expect(page).toHaveURL(/\/gifts$/)
  await expect(page.getByText('الشراء المباشر للمقاعد غير متاح حاليًا.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'استفسر عن الإهداء' })).toHaveAttribute('href', /^mailto:/)
  await expect(page.locator('.campaign-gift-hero img')).toHaveJSProperty('complete', true)
  expect(await page.locator('.campaign-gift-hero img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  await expectNoHorizontalOverflow(page)

  await page.goto('/bootcamps/web-bootcamp')
  await page.getByRole('link', { name: 'خيارات إهداء هذا المعسكر' }).click()
  const gift = page.getByRole('region', { name: 'أهدِ هذا المعسكر' })
  await expect(gift.getByRole('link', { name: 'تعرّف على الإهداء' })).toHaveAttribute('href', '/gifts')
  await expect(gift.getByRole('link', { name: 'أهدِ مقعدًا أو اشترِ لفريقك' })).toHaveCount(0)
})

test('يختار الفريق معسكرًا مدفوعًا وسعته تكفي لمقعدين', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const sample = bootcampFixture()
  await mockApi(context, ({ path, request }) => {
    if (path === `${API}/availability`) return { enabled: true }
    if (path === '/courses/bootcamps') return [
      sample,
      { ...sample, seatsLeft: 1, course: { ...sample.course, id: 'solo-course', title: 'معسكر بمقعد أخير' } },
      { ...sample, enrollmentOpen: false, course: { ...sample.course, id: 'closed-course', title: 'معسكر مغلق' } },
      { ...sample, course: { ...sample.course, id: 'free-course', title: 'معسكر مجاني', price: 0, isFree: true } },
    ]
    if (path === `${API}/quote/${COURSE_ID}`) {
      const quantity = Number(new URL(request.url()).searchParams.get('quantity'))
      return { courseTitle: sample.course.title, quantity, unitMinor: '33000', totalMinor: String(quantity * 33000) }
    }
    return undefined
  })
  await page.goto('/gifts')
  await expect(page.getByRole('link', { name: 'أهدِ مقعدًا في معسكر بمقعد أخير' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'معسكر مغلق' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'معسكر مجاني' })).toHaveCount(0)
  await page.getByText('مقاعد لفريق', { exact: true }).click()
  await expect(page.getByRole('radio', { name: 'مقاعد لفريق' })).toBeChecked()
  await expect(page.getByRole('heading', { name: 'معسكر بمقعد أخير' })).toHaveCount(0)
  await page.getByRole('link', { name: 'اختر لفريقك في معسكر تطوير الويب' }).click()
  await expect(page).toHaveURL(/\/seat-orders\/new\/[^/?]+\?quantity=2$/)
  await expect(page.getByLabel('عدد المقاعد')).toHaveValue('2')
  await expect(page.getByRole('button', { name: 'تابع إلى الدفع' })).toBeEnabled()
})

test('تجربة التعلّم تعرض المزايا وتوصل الزائر إلى صفحاتها', async ({ page, context }) => {
  await mockApi(context, ({ path }) => path === '/courses/bootcamps' ? [bootcampFixture()] : undefined)
  await page.goto('/')
  await page.getByRole('link', { name: /كيف تتعلّم في إترا/ }).click()
  await expect(page).toHaveURL(/\/experience$/)
  await expect(page.getByRole('heading', { name: 'من أول درس إلى أول مشروع' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'شاهد مشاريع الخريجين' })).toHaveAttribute('href', '/alumni-projects')
  await expect(page.getByRole('link', { name: 'طريقة التثبيت' })).toHaveAttribute('href', '/install-app')
  await expectNoHorizontalOverflow(page)
})

test('الإهداء المباشر يحفظ البريد والرسالة قبل الدفع', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === `${API}/availability`) return { enabled: true, directGift: true }
    if (path === '/courses/bootcamps') return [bootcampFixture()]
    if (path === `${API}/quote/${COURSE_ID}`) return { courseTitle: 'معسكر تطوير الويب', quantity: 1, unitMinor: '33000', totalMinor: '33000' }
    if (path === API && method === 'POST') return { id: orderId, paymentUrl: null }
    return undefined
  })
  await page.goto('/gifts')
  const card = page.getByRole('img', { name: 'بطاقة إهداء تحمل شعار إترا داخل علبة بنفسجية' })
  await expect(card).toHaveAttribute('src', '/editorial/seat-gift-etra.webp')
  await page.getByRole('link', { name: 'أهدِ مقعدًا في معسكر تطوير الويب' }).click()
  await expect(page.getByRole('checkbox', { name: 'أرسل هدية مباشرة بالبريد' })).toBeChecked()
  await page.getByLabel('بريد المستفيد الموثّق').fill('recipient@example.test')
  await page.getByLabel('رسالتك للمستفيد (اختياري)').fill('أتمنى لك تجربة جميلة.')
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: 'تابع إلى الدفع' }).click()
  await expect(page).toHaveURL(/\/student\/seat-orders\?order=/)
  expect(calls.find((call) => call.path === API && call.method === 'POST')?.body).toMatchObject({
    quantity: 1,
    gift: { email: 'recipient@example.test', message: 'أتمنى لك تجربة جميلة.' },
  })
})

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
