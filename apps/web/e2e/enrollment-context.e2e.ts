import { expect, test } from '@playwright/test'
import { bootcampFixture, collectPageErrors, expectNoHorizontalOverflow, mockApi } from './fixtures'

const destination = '/bootcamps/web-bootcamp'
const login = `/login?next=${encodeURIComponent(destination)}`
const session = { accessToken: 'fixture', user: { id: 'student-fixture', fullName: 'طالب التجربة', email: 'learner@example.test', role: 'STUDENT' } }

test('programme stays visible through account creation, login and password recovery', async ({ page, context }) => {
  const errors = collectPageErrors(page)
  await mockApi(context, ({ path, method }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (path === '/auth/login' && method === 'POST') return session
    return undefined
  })
  await page.goto(login)
  const summary = page.getByRole('region', { name: 'المعسكر الذي اخترته' })
  await expect(summary.getByRole('heading', { name: 'معسكر تطوير الويب' })).toBeVisible()
  await expect(page.getByText('أدخل كسفير')).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  await page.getByRole('link', { name: 'إنشاء حساب', exact: true }).click()
  await expect(page).toHaveURL(/\/register\?next=/)
  await expect(summary).toContainText('معسكر تطوير الويب')
  await page.getByRole('link', { name: 'تسجيل دخول', exact: true }).click()
  await expect(page).toHaveURL(login)
  await page.getByRole('link', { name: 'نسيت كلمة المرور؟' }).click()
  await expect(page.getByRole('heading', { name: 'أدخل بريدك الإلكتروني' })).toBeVisible()
  await page.locator('form').getByRole('link', { name: 'تسجيل الدخول', exact: true }).click()
  await expect(page).toHaveURL(login)
  await page.getByLabel('البريد الإلكتروني', { exact: true }).fill('learner@example.test')
  await page.getByLabel('كلمة المرور', { exact: true }).fill('Password123')
  await page.getByRole('button', { name: 'تسجيل الدخول', exact: true }).click()
  await expect(page).toHaveURL(destination)
  await expect(page.getByRole('heading', { level: 1, name: 'معسكر تطوير الويب' })).toBeVisible()
  expect(errors).toEqual([])
})

test('reset email token flow returns to the programme even in a fresh tab', async ({ page, context }) => {
  const calls = await mockApi(context, ({ path }) => {
    if (path === '/auth/request-reset' || path === '/auth/reset-password') return { message: 'تم' }
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    return undefined
  })
  await page.goto(`/reset-password?next=${encodeURIComponent(destination)}`)
  await page.getByLabel('البريد', { exact: true }).fill('learner@example.test')
  await page.getByRole('button', { name: 'إرسال رابط الاسترداد' }).click()
  await expect(page.getByRole('heading', { name: 'تحقق من بريدك' })).toBeVisible()
  expect(calls.find(call => call.path === '/auth/request-reset')?.body).toEqual({ email: 'learner@example.test', next: destination })
  const emailTab = await context.newPage()
  await emailTab.goto(`/reset-password?token=test-reset-token&next=${encodeURIComponent(destination)}`)
  await emailTab.getByLabel('كلمة المرور', { exact: true }).fill('Password123')
  await emailTab.getByLabel('تأكيد كلمة المرور', { exact: true }).fill('Password123')
  await emailTab.getByRole('button', { name: 'تحديث كلمة المرور' }).click()
  await expect(emailTab.getByRole('heading', { name: 'تم تغيير كلمة المرور بنجاح' })).toBeVisible()
  await expect(emailTab.getByRole('link', { name: 'تسجيل الدخول', exact: true }).filter({ hasText: 'تسجيل الدخول' }).last()).toHaveAttribute('href', login)
})

test('Google callback restores a saved programme after exchanging the cookie', async ({ page, context }) => {
  await context.addInitScript(() => {
    sessionStorage.setItem('etra-auth-return', JSON.stringify({ path: '/bootcamps/web-bootcamp', expiresAt: Date.now() + 60_000 }))
  })
  await mockApi(context, ({ path }) => {
    if (path === '/auth/refresh') return session
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    return undefined
  })
  await page.goto('/login?google=ok')
  await expect(page).toHaveURL(destination)
  await expect(page.getByRole('heading', { level: 1, name: 'معسكر تطوير الويب' })).toBeVisible()
})

test('registration OTP retains the selected programme', async ({ page, context }) => {
  await mockApi(context, ({ path }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (path === '/auth/register') return { requiresOtp: true, purpose: 'REGISTER', email: 'learner@example.test', emailSent: true }
    return undefined
  })
  await page.goto(`/register?next=${encodeURIComponent(destination)}`)
  await page.getByLabel('الاسم', { exact: true }).fill('طالب التجربة')
  await page.getByLabel('البريد الإلكتروني', { exact: true }).fill('learner@example.test')
  await page.getByLabel('كلمة المرور', { exact: true }).fill('Password123')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'إنشاء الحساب', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'تأكيد بريدك' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'المعسكر الذي اخترته' })).toContainText('معسكر تطوير الويب')
  await expectNoHorizontalOverflow(page)
})
