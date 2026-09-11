import { expect, test } from '@playwright/test'
import { collectPageErrors, mockApi } from './fixtures'

/*
 * العودة من قوقل إلى `/login?google=ok`.
 *
 * الخادم يضع كوكي التجديد فقط، والواجهة تستبدله برمز وصول بنداء
 * `POST /auth/refresh`. والخادم **يدوّر** الرمز عند كل تجديد: القديم يُبطل
 * لحظة وصول الطلب، فأي نداء ثانٍ يحمل الكوكي نفسه يُرفض بـ401.
 *
 * كان مزوّد الجذر (`app/providers.tsx`) يطلق تجديداً خاصاً به عند كل إقلاع
 * لمن سبق له الدخول على المتصفّح (`etra-role` في localStorage)، فيتسابق مع
 * صفحة الدخول على الرمز نفسه. يفوز أحدهما، وحين تخسر الصفحة يرى المستخدم
 * «انتهت جلسة قوقل قبل إكمالها» رغم أن دخوله نجح على الخادم.
 */

const COOKIE = 'etra_rt'

test('العائد من قوقل يدخل لوحته بتجديد واحد لا تجديدَين متسابقَين', async ({
  page,
  context,
  baseURL,
}) => {
  const errors = collectPageErrors(page)

  // زائر سبق له الدخول على هذا المتصفّح ثم أغلق التبويب: الدور باقٍ في
  // localStorage، والجلسة (sessionStorage) فارغة.
  await context.addInitScript(() => {
    localStorage.setItem('etra-role', 'student')
  })

  // ما وضعه ردّ `/auth/google/callback` قبل التحويل إلى `/login?google=ok`.
  let live = 'rt-1'
  let rotations = 0
  await context.addCookies([
    { name: COOKIE, value: live, url: `${baseURL}/api/auth/` },
  ])

  await mockApi(context, () => undefined)

  const refreshes: string[] = []
  // بعد `mockApi` عمداً: المسار الأحدث تسجيلاً يُسأل أولاً.
  await context.route('**/api/auth/refresh', async (route) => {
    const cookie = (await route.request().headerValue('cookie')) ?? ''
    const sent = cookie.match(new RegExp(`${COOKIE}=([^;]+)`))?.[1] ?? ''
    refreshes.push(sent)

    // كـ`rotateRefreshToken`: الإبطال يقع لحظة الوصول، والردّ يتأخّر بعده
    // بزمن استعلامات القاعدة.
    if (sent !== live) {
      await route.fulfill({
        status: 401,
        json: { success: false, error: 'جلسة منتهية، سجّل الدخول' },
      })
      return
    }
    rotations += 1
    live = `rt-${rotations + 1}`
    await new Promise((resolve) => setTimeout(resolve, 600))
    await route.fulfill({
      status: 200,
      headers: {
        'set-cookie': `${COOKIE}=${live}; Path=/api/auth; HttpOnly; SameSite=Lax`,
      },
      json: {
        success: true,
        data: {
          accessToken: 'access-after-google',
          user: {
            id: 'student-google',
            email: 'student@example.test',
            fullName: 'طالبة قوقل',
            role: 'STUDENT',
          },
        },
      },
    })
  })

  await page.goto('/login?google=ok')

  await expect(page).toHaveURL(/\/student(\/|$|\?)/, { timeout: 15_000 })
  await expect(page.getByText('انتهت جلسة قوقل قبل إكمالها')).toHaveCount(0)
  expect(refreshes, 'نداءات التجديد وما حمله كلٌّ منها').toEqual(['rt-1'])
  expect(errors).toEqual([])
})
