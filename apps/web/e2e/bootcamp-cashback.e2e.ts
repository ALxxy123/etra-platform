import { expect, test, type Page } from '@playwright/test'
import {
  bootcampFixture,
  collectPageErrors,
  COURSE_ID,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from './fixtures'

/*
 * الكاش باك في قائمة المعسكرات وصفحة المعسكر.
 *
 * الخادم يقرّر العرض (`/student-wallet/cashback/catalog`)؛ الواجهة تعرضه فقط.
 * `CASHBACK_SHOTS=<dir>` يحفظ لقطات للمراجعة البصرية.
 */

const OTHER_ID = '44444444-4444-4444-8444-444444444444'

function camps() {
  const first = bootcampFixture()
  const second = bootcampFixture()
  return [
    first,
    { ...second, course: { ...second.course, id: OTHER_ID, slug: 'data-bootcamp', title: 'معسكر تحليل البيانات', price: 299.5, compareAtPrice: null } },
  ]
}

const catalog = {
  enabled: true,
  delayDays: 14,
  // المعسكر الثاني بلا عرض: مستثنى عند الخادم.
  offers: { [COURSE_ID]: { rateBps: 250, maxAwardMinor: '825', capMinor: '5000' } },
}

async function shot(page: Page, name: string, selector?: string) {
  const dir = process.env.CASHBACK_SHOTS
  if (!dir) return
  const target = selector ? page.locator(selector).first() : null
  await target?.scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  const path = `${dir}/${name}-${test.info().project.name}.png`
  await (target ? target.screenshot({ path }) : page.screenshot({ path }))
}

test('القائمة تعرض الكاش باك للمعسكر الذي يشمله العرض وحده', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  const calls = await mockApi(context, ({ path }) => {
    if (path === '/courses/bootcamps') return camps()
    if (path === '/student-wallet/cashback/catalog') return catalog
    return undefined
  })
  await page.goto('/bootcamps')

  const card = page.locator('.camp-card', { hasText: 'معسكر تطوير الويب' })
  const cashback = card.locator('.camp-card__cashback')
  await expect(cashback).toBeVisible()
  // ٢٥٠ نقطة أساس = ٢٫٥٪ لا «٣٪»، و٨٢٥ هللة = ٨٫٢٥ ريال لا «٨».
  await expect(cashback).toContainText('كاش باك ٢٫٥٪')
  await expect(cashback).toContainText('يرجع لمحفظتك حتى')
  await expect(cashback).toContainText('٨٫٢٥')

  const excluded = page.locator('.camp-card', { hasText: 'معسكر تحليل البيانات' })
  await expect(excluded).toBeVisible()
  await expect(excluded.locator('.camp-card__cashback')).toHaveCount(0)

  // الزائر يقرأ المسار العام بلا توكن.
  const request = calls.find((call) => call.path === '/student-wallet/cashback/catalog')
  expect(request?.request.headers().authorization).toBeUndefined()
  expect(calls.some((call) => call.path === '/student-wallet/cashback/catalog/me')).toBe(false)
  await expectNoHorizontalOverflow(page)
  await shot(page, 'cashback-list', '.camp-grid')
  expect(errors).toEqual([])
})

test('لا كاش باك في القائمة حين يوقفه الأدمن', async ({ context, page }) => {
  await mockApi(context, ({ path }) => {
    if (path === '/courses/bootcamps') return camps()
    if (path === '/student-wallet/cashback/catalog') return { enabled: false, delayDays: null, offers: {} }
    return undefined
  })
  await page.goto('/bootcamps')
  await expect(page.locator('.camp-card').first()).toBeVisible()
  await expect(page.locator('.camp-card__cashback')).toHaveCount(0)
})

test('فشل نداء الكاش باك لا يكسر القائمة', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await mockApi(context, ({ path }) => (path === '/courses/bootcamps' ? camps() : undefined))
  await context.route('**/api/student-wallet/cashback/catalog', (route) => route.fulfill({ status: 500, json: { success: false, message: 'down' } }))
  await page.goto('/bootcamps')
  await expect(page.locator('.camp-card')).toHaveCount(2)
  await expect(page.locator('.camp-card__cashback')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('المسجَّل يقرأ عرضه هو (الإطلاق التدريجي)', async ({ context, page }) => {
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, ({ path }) => {
    if (path === '/courses/bootcamps') return camps()
    if (path === '/student-wallet/cashback/catalog/me') return catalog
    return undefined
  })
  await page.goto('/bootcamps')
  await expect(page.locator('.camp-card__cashback')).toHaveCount(1)
  const request = calls.find((call) => call.path === '/student-wallet/cashback/catalog/me')
  expect(request?.request.headers().authorization).toBe('Bearer browser-test-fixture')
})

test('صفحة المعسكر تعرض للزائر الكاش باك «حتى» مع مدة التعليق', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await mockApi(context, ({ path }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (path === '/student-wallet/cashback/catalog') return catalog
    return undefined
  })
  await page.goto('/bootcamps/web-bootcamp')
  const note = page.getByRole('note').filter({ hasText: 'كاش باك' })
  await expect(note).toContainText('كاش باك ٢٫٥٪')
  await expect(note).toContainText('8.25')
  await expect(note).toContainText('بعد ١٤ يوماً من إتمام الشراء')
  await expect(note).toContainText('سجّل دخولك لترى المبلغ الدقيق')
  await expectNoHorizontalOverflow(page)
  await shot(page, 'cashback-detail', '.etra-cashback-note')
  await note.scrollIntoViewIfNeeded()
  await shot(page, 'cashback-detail-page')
  expect(errors).toEqual([])
})
