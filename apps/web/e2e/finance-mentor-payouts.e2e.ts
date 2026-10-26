import { mkdir } from 'node:fs/promises'
import { expect, test, type BrowserContext } from '@playwright/test'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn, type ApiCall } from './fixtures'

const sara = '11111111-1111-4111-8111-111111111111'

function payouts(month: string) {
  const october = month === '2026-10'
  return {
    month, range: { from: '2026-09-30T21:00:00Z', to: '2026-10-31T21:00:00Z' }, mentorSharePct: 40, firstMonth: '2026-08',
    items: [
      { mentorId: sara, name: 'سارة المرشدة', email: 'sara@example.test', monthSales: october ? 5 : 2, monthRevenue: october ? 1500 : 600,
        monthShare: october ? 600 : 240, monthPlatformShare: october ? 900 : 360, totalSales: 12, totalRevenue: 3600, totalShare: 1440 },
      { mentorId: '22222222-2222-4222-8222-222222222222', name: 'خالد المرشد', email: null, monthSales: 0, monthRevenue: 0,
        monthShare: 0, monthPlatformShare: 0, totalSales: 3, totalRevenue: 900, totalShare: 360 },
      { mentorId: null, name: 'المنصة', email: null, monthSales: 1, monthRevenue: 85, monthShare: 0, monthPlatformShare: 85,
        totalSales: 1, totalRevenue: 85, totalShare: 0 },
    ],
    totals: { monthSales: october ? 6 : 2, monthRevenue: october ? 1585 : 600, monthShare: october ? 600 : 240,
      monthPlatformShare: october ? 985 : 360, totalSales: 16, totalRevenue: 4585, totalShare: 1800 },
  }
}

function sale(index: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `p-${index}`, status: 'PAID', provider: 'STREAMPAY', studentId: `s-${index}`,
    studentName: ['نورة العتيبي', 'عبدالله القحطاني', 'ريم الشهري'][index % 3], studentEmail: `student${index}@example.test`,
    courseTitle: 'معسكر بناء الوكلاء الذكيين', amount: 300, listPrice: 400, discount: 100, couponCode: index === 0 ? 'ETRA25' : null,
    sharePct: 40, share: 120, paidAt: `2026-10-${String(5 + index).padStart(2, '0')}T09:15:00.000Z`, refundedAt: null, ...overrides,
  }
}

function sales(month: string | null) {
  return {
    mentor: { id: sara, fullName: 'سارة المرشدة', email: 'sara@example.test', deleted: false },
    month,
    summary: { sales: 5, revenue: 1500, share: 600, platformShare: 900, discounts: 500, refundedCount: 1, refundedAmount: 300, refundedShare: 120 },
    courses: [
      { courseId: 'c1', title: 'معسكر بناء الوكلاء الذكيين', sales: 4, revenue: 1200, share: 480 },
      { courseId: 'c2', title: 'هندسة الواجهات', sales: 1, revenue: 300, share: 120 },
    ],
    rows: [sale(0), sale(1), sale(2, { status: 'REFUNDED', refundedAt: '2026-10-20T10:00:00.000Z', provider: 'TABBY' })],
    total: 3, page: 1, pageSize: 25, totalPages: 1,
  }
}

const history = {
  mentor: { id: sara, fullName: 'سارة المرشدة', email: 'sara@example.test' },
  months: [{ month: '2026-10', sales: 5, revenue: 1500, share: 600 }, { month: '2026-09', sales: 2, revenue: 600, share: 240 },
    { month: '2026-08', sales: 5, revenue: 1500, share: 600 }],
  totals: { sales: 12, revenue: 3600, share: 1440 },
}

async function financeApi(context: BrowserContext) {
  const calls: ApiCall[] = await mockApi(context, ({ path, request }) => {
    const url = new URL(request.url())
    if (path === '/reports/admin/mentors/payouts') return payouts(url.searchParams.get('month') ?? '2026-10')
    if (path === `/reports/admin/mentors/${sara}/sales`) return sales(url.searchParams.get('month'))
    if (path === `/reports/admin/mentors/${sara}/monthly`) return history
    return undefined
  })
  return calls
}

for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }]) {
  test(`المالية: من القائمة إلى تفاصيل المرشد — ${viewport.width}px`, async ({ context, page }) => {
    await page.setViewportSize(viewport)
    const errors = collectPageErrors(page)
    await signIn(context, 'FINANCE')
    const calls = await financeApi(context)

    await page.goto('/finance/mentors')
    await expect(page.getByRole('heading', { name: 'مستحقات المرشدين' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'سارة المرشدة' }).filter({ visible: true })).toBeVisible()
    // الافتراضي: من لهم مبيعات في الشهر — خالد مخفيّ حتى يُلغى الفلتر.
    await expect(page.getByText('خالد المرشد')).toHaveCount(0)
    await page.getByLabel('من لهم مبيعات في هذا الشهر فقط').uncheck()
    await expect(page.getByText('خالد المرشد').filter({ visible: true })).toBeVisible()
    await page.getByLabel('بحث عن مرشد').fill('خالد')
    await expect(page.getByRole('link', { name: 'سارة المرشدة' }).filter({ visible: true })).toHaveCount(0)
    await page.getByLabel('بحث عن مرشد').fill('')

    await mkdir('output/playwright', { recursive: true })
    await page.screenshot({ path: `output/playwright/payouts-list-${viewport.width}.png`, fullPage: true })
    await expectNoHorizontalOverflow(page)

    await page.getByRole('link', { name: 'سارة المرشدة' }).filter({ visible: true }).click()
    await expect(page).toHaveURL(new RegExp(`/finance/mentors/${sara}\\?month=`))
    await expect(page.getByRole('heading', { name: 'سارة المرشدة', level: 1 })).toBeVisible()
    // الجدول على الشاشات الواسعة والبطاقات على الجوال — نفحص الظاهر منهما.
    const shown = (text: string | RegExp) => page.getByText(text).filter({ visible: true }).first()
    await expect(shown('نورة العتيبي')).toBeVisible()
    await expect(shown('student0@example.test')).toBeVisible()
    await expect(shown('ETRA25')).toBeVisible()
    await expect(shown(/^مستردّة/)).toBeVisible()
    // التاريخ ميلادي بتوقيت الرياض مع الساعة.
    await expect(shown(/٥ أكتوبر ٢٠٢٦/)).toBeVisible()

    await page.screenshot({ path: `output/playwright/payouts-detail-${viewport.width}.png`, fullPage: true })
    await expectNoHorizontalOverflow(page)

    await page.getByRole('button', { name: /سبتمبر ٢٠٢٦/ }).click()
    await expect.poll(() => calls.some((call) => call.path.endsWith('/sales') && call.request.url().includes('month=2026-09'))).toBe(true)
    await page.getByLabel('الفترة').selectOption('all')
    await expect.poll(() => calls.some((call) => call.path.endsWith('/sales') && !call.request.url().includes('month='))).toBe(true)
    await expect(page.getByText('المشترون — كل الفترات')).toBeVisible()

    await page.getByRole('link', { name: 'كل المرشدين' }).click()
    await expect(page).toHaveURL(/\/finance\/mentors$/)
    expect(errors).toEqual([])
  })
}

test('نظرة مالية القديمة تحوِّل إلى مستحقات المرشدين في لوحة الأدمن', async ({ context, page }) => {
  await signIn(context, 'ADMIN')
  await financeApi(context)
  await page.goto('/admin/finance')
  await expect(page).toHaveURL(/\/admin\/finance\/mentors$/)
  await expect(page.getByRole('heading', { name: 'مستحقات المرشدين' })).toBeVisible()
  await expect(page.locator('a[href="/admin/finance"]')).toHaveCount(0)
  await page.getByRole('link', { name: 'سارة المرشدة' }).click()
  await expect(page).toHaveURL(new RegExp(`/admin/finance/mentors/${sara}`))
  await expect(page.getByText('نورة العتيبي').filter({ visible: true }).first()).toBeVisible()
})
