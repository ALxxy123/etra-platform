import { expect, test, type Page } from '@playwright/test'
import {
  bootcampFixture,
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
  waitForCall,
} from './fixtures'

/*
 * رسائل رحلة المتعلّم ومدة الشهرين في المتصفّح الحقيقي:
 * تفضيلات البريد، والإيقاف من رابط البريد، والمعسكر المنتهي، ولوحة الإدارة.
 *
 * «الآن» مثبَّت: السبت ١٢ سبتمبر ٢٠٢٦، ١٢:٠٠ بتوقيت الرياض.
 *
 * `LIFECYCLE_SHOTS=<dir>` يحفظ لقطات كل شاشة على ٣٩٠ و٧٦٨ و١٤٤٠ للمراجعة
 * البصرية — لا يمسّ نتيجة الاختبار.
 */

const NOW = Date.parse('2026-09-12T09:00:00.000Z')
const DAY = 86_400_000
const iso = (offset: number) => new Date(NOW + offset).toISOString()
const EXPIRED_ID = '22222222-2222-4222-8222-222222222222'

async function shots(page: Page, name: string) {
  const dir = process.env.LIFECYCLE_SHOTS
  if (!dir) return
  const original = page.viewportSize()
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.waitForTimeout(150)
    await expectNoHorizontalOverflow(page)
    await page.screenshot({ path: `${dir}/${name}-${width}.png`, fullPage: true })
  }
  if (original) await page.setViewportSize(original)
}

test('تفضيلات البريد: كل مفتاح يُحفظ فوراً، ورسائل الخدمة موضّحة أنها لا تُوقف', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'STUDENT')
  let saved = { reminders: true, motivation: true, news: true }
  const calls = await mockApi(context, (call) => {
    if (call.path === '/lifecycle/preferences' && call.method === 'GET') return saved
    if (call.path === '/lifecycle/preferences' && call.method === 'PATCH') {
      saved = { ...saved, ...(call.body as object) }
      return saved
    }
    return undefined
  })

  await page.goto('/student/email-preferences')
  const motivation = page.getByRole('switch', { name: 'رسائل المتابعة والملخص الأسبوعي' })
  await expect(motivation).toBeChecked()
  await expect(page.getByText('رسائل تصلك دائماً')).toBeVisible()

  await motivation.click({ force: true })
  const patch = await waitForCall(calls, 'PATCH', '/lifecycle/preferences')
  expect(patch.body).toEqual({ motivation: false })
  await expect(page.getByRole('status')).toContainText('أُوقفت «رسائل المتابعة والملخص الأسبوعي»')
  await expect(motivation).not.toBeChecked()

  await expectNoHorizontalOverflow(page)
  await shots(page, 'preferences')
  expect(errors).toEqual([])
})

test('الإيقاف من رابط البريد: فتح الرابط لا يغيّر شيئاً حتى التأكيد', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  const calls = await mockApi(context, (call) => {
    if (call.path === '/lifecycle/unsubscribe' && call.method === 'GET') return { valid: true, key: 'reminders' }
    if (call.path === '/lifecycle/unsubscribe' && call.method === 'POST') return { key: 'reminders' }
    return undefined
  })

  await page.goto('/email/unsubscribe?token=signed-token')
  await expect(page.getByRole('heading', { name: 'إيقاف «تذكيرات المهام والجلسات»' })).toBeVisible()
  expect(calls.some((call) => call.method === 'POST')).toBe(false)
  await shots(page, 'unsubscribe-confirm')

  await page.getByRole('button', { name: 'تأكيد الإيقاف' }).click()
  const post = await waitForCall(calls, 'POST', '/lifecycle/unsubscribe')
  expect(post.body).toEqual({ token: 'signed-token' })
  await expect(page.getByRole('heading', { name: 'أُوقفت «تذكيرات المهام والجلسات»' })).toBeVisible()
  await shots(page, 'unsubscribe-done')
  expect(errors).toEqual([])
})

test('رابط إيقاف غير صالح يوجّه إلى التفضيلات بدل خطأ غامض', async ({ context, page }) => {
  await context.route('**/api/lifecycle/unsubscribe**', (route) =>
    route.fulfill({ status: 400, json: { success: false, message: 'رابط الإيقاف غير صالح أو انتهت مدته' } }),
  )
  await page.goto('/email/unsubscribe?token=tampered')
  await expect(page.getByRole('heading', { name: 'الرابط غير صالح أو انتهت مدته' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'افتح تفضيلات البريد' })).toHaveAttribute('href', '/student/email-preferences')
})

test('معسكراتي: الساري بتاريخ انتهائه، والمنتهي ظاهر بحالته وما بقي متاحاً', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await context.clock.setFixedTime(new Date(NOW))
  await signIn(context, 'STUDENT')
  const active = bootcampFixture({ state: 'RUNNING', enrollmentOpen: false })
  const base = bootcampFixture({ state: 'ENDED', enrollmentOpen: false })
  const expired = {
    ...base,
    course: { ...base.course, id: EXPIRED_ID, title: 'معسكر تحليل البيانات', slug: 'data-camp' },
  }
  const calls = await mockApi(context, (call) => {
    if (call.path === '/courses/bootcamps/mine/list') {
      return [
        { ...active, hasAccess: true, accessExpired: false, accessStartsAt: iso(-50 * DAY), expiresAt: iso(10 * DAY) },
        { ...expired, hasAccess: false, accessExpired: true, accessStartsAt: iso(-70 * DAY), expiresAt: iso(-9 * DAY) },
      ]
    }
    return undefined
  })

  await page.goto('/student/bootcamps')
  await expect(page.getByText('ينتهي الوصول في ٢٢ سبتمبر ٢٠٢٦ — بقي ١٠ أيام')).toBeVisible()
  await expect(page.getByText('انتهى الوصول في ٣ سبتمبر ٢٠٢٦')).toBeVisible()
  // الشارة حالة تسجيله لا حالة المعسكر: لا «تسجيلات» لمن انتهى وصوله.
  await expect(page.getByText('انتهت مدة الوصول')).toBeVisible()
  await shots(page, 'my-camps')

  await page.goto(`/student/bootcamps/${EXPIRED_ID}`)
  await expect(page.getByRole('heading', { name: 'معسكر تحليل البيانات' })).toBeVisible()
  await expect(page.getByText('انتهت مدة الوصول', { exact: true })).toBeVisible()
  await expect(page.locator('#main-content').getByRole('link', { name: 'الشهادات' })).toHaveAttribute('href', '/student/certificates')
  // المعسكر المنتهي لا يطلب محتواه أصلاً — لا ٤٠٣ يومض ثم يختفي.
  expect(calls.some((call) => call.path === `/courses/bootcamps/${EXPIRED_ID}/enrolled`)).toBe(false)
  await expectNoHorizontalOverflow(page)
  await shots(page, 'expired-camp')
  expect(errors).toEqual([])
})

test('لوحة الإدارة: وضع المحرك، معاينة معزولة، وإيقاف قاعدة بسبب مكتوب', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await context.clock.setFixedTime(new Date(NOW))
  await signIn(context, 'ADMIN')
  const calls = await mockApi(context, (call) => {
    if (call.path === '/lifecycle/admin/overview') {
      return {
        mode: 'dry-run',
        mailConfigured: true,
        windowDays: 30,
        rules: [
          { kind: 'welcome', label: 'تأكيد التسجيل وتاريخ نهاية الوصول', category: 'SERVICE', enabled: true, counts: { DRY_RUN: 42 } },
          { kind: 'inactive_5', label: 'توقّف التعلّم ٥ أيام', category: 'MOTIVATION', enabled: true, counts: { DRY_RUN: 9, CANCELLED: 4 } },
          { kind: 'session_reminder', label: 'جلسة قادمة خلال ٢٤ ساعة', category: 'REMINDER', enabled: false, counts: {} },
        ],
        counts: [
          { status: 'DRY_RUN', count: 51 },
          { status: 'CANCELLED', count: 4 },
        ],
        cancellationReasons: [{ reason: 'عاد الطالب إلى التعلّم', count: 3 }, { reason: 'سلّم الطالب المهمة', count: 1 }],
      }
    }
    if (call.path === '/lifecycle/admin/messages') {
      return {
        items: [
          {
            id: 'm1',
            kind: 'inactive_5',
            category: 'MOTIVATION',
            status: 'CANCELLED',
            scheduledAt: iso(-DAY),
            createdAt: iso(-DAY),
            attempts: 0,
            lastError: 'عاد الطالب إلى التعلّم',
            recipient: { fullName: 'سارة أحمد', email: 'sara@example.test' },
          },
          {
            id: 'm2',
            kind: 'welcome',
            category: 'SERVICE',
            status: 'FAILED',
            scheduledAt: iso(-2 * DAY),
            createdAt: iso(-2 * DAY),
            attempts: 5,
            lastError: 'رفض المزوّد الرسالة بعد استنفاد المحاولات',
            recipient: { fullName: 'خالد', email: 'khaled@example.test' },
          },
        ],
        nextCursor: null,
      }
    }
    if (call.path === '/lifecycle/admin/preview/welcome') {
      return {
        subject: 'أهلاً بك في معسكر تطوير الويب | إترا',
        html: '<!doctype html><html dir="rtl"><body><h1>تم تفعيل تسجيلك</h1></body></html>',
        text: 'أهلاً بك،\n\nتم تفعيل تسجيلك.',
      }
    }
    if (call.method === 'PATCH') return { kind: 'inactive_5', enabled: false }
    return undefined
  })

  await page.goto('/admin/lifecycle')
  await expect(page.getByText('محاكاة بلا إرسال')).toBeVisible()
  await expect(page.getByText('توقّف التعلّم ٥ أيام').first()).toBeVisible()
  await expect(page.getByText('عاد الطالب إلى التعلّم').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'إعادة' })).toHaveCount(1)
  await shots(page, 'admin-lifecycle')

  await page.getByRole('listitem').filter({ hasText: 'تأكيد التسجيل' }).getByRole('button', { name: 'معاينة' }).click()
  const frame = page.getByTitle('معاينة الرسالة')
  await expect(frame).toHaveAttribute('sandbox', '')
  await expect(page.frameLocator('iframe[title="معاينة الرسالة"]').getByRole('heading', { name: 'تم تفعيل تسجيلك' })).toBeVisible()
  await shots(page, 'admin-preview')
  await page.getByRole('button', { name: 'إغلاق' }).first().click()

  await page.getByRole('listitem').filter({ hasText: 'توقّف التعلّم' }).getByRole('button', { name: 'إيقاف' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'إيقاف القاعدة' }).click()
  await expect(dialog.getByText('اكتب السبب')).toBeVisible()
  expect(calls.some((call) => call.method === 'PATCH')).toBe(false)

  await dialog.getByLabel('السبب (إلزامي)').fill('شكاوى من كثرة التذكيرات')
  await dialog.getByRole('button', { name: 'إيقاف القاعدة' }).click()
  const patch = await waitForCall(calls, 'PATCH', '/lifecycle/admin/rules/inactive_5')
  expect(patch.body).toEqual({ enabled: false, reason: 'شكاوى من كثرة التذكيرات' })
  await expect(page.getByRole('status')).toContainText('أُوقفت قاعدة «توقّف التعلّم ٥ أيام»')
  await expectNoHorizontalOverflow(page)
  // سكربت الدخول في الاختبار (`signIn`) يُحقن في كل إطار، ومنها إطار المعاينة
  // المعزول الذي يمنع التخزين — وهذا المنع هو ما نريده من `sandbox`.
  expect(errors.filter((message) => !message.includes('sandboxed'))).toEqual([])
})

test('صفحة المعسكر تفصح عن مدة الشهرين قبل الشراء', async ({ context, page }) => {
  await mockApi(context, (call) => (call.path === '/courses/bootcamps/web-bootcamp' ? bootcampFixture() : undefined))
  await page.goto('/bootcamps/web-bootcamp')
  // المعسكر المباشر: المدة تبدأ من بدئه أو من التفعيل. العنوان «مدة الوصول:»
  // عنصرٌ غامق والجملة بعده، فالمطابقة على نصّ الفقرة كاملاً.
  await expect(
    page.getByText(/مدة الوصول:\s*شهران تقويميان من بدء المعسكر أو تفعيل تسجيلك، أيهما أحدث\./),
  ).toBeVisible()
})
