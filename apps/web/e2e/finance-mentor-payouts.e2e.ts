import { mkdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn } from './fixtures'

const sara = '11111111-1111-4111-8111-111111111111'

function payouts(month: string) {
  const october = month === '2026-10'
  return {
    month, range: { from: '2026-09-30T21:00:00Z', to: '2026-10-31T21:00:00Z' }, mentorSharePct: 40, firstMonth: '2026-08',
    items: [
      { mentorId: sara, name: 'سارة المرشدة', email: 'sara@example.test', monthSales: october ? 5 : 2, monthRevenue: october ? 1500 : 600,
        monthShare: october ? 600 : 240, totalSales: 12, totalRevenue: 3600, totalShare: 1440 },
      { mentorId: '22222222-2222-4222-8222-222222222222', name: 'خالد المرشد', email: null, monthSales: 0, monthRevenue: 0,
        monthShare: 0, totalSales: 3, totalRevenue: 900, totalShare: 360 },
    ],
    totals: { monthSales: october ? 5 : 2, monthRevenue: october ? 1500 : 600, monthShare: october ? 600 : 240, totalRevenue: 4500, totalShare: 1800 },
  }
}

test('المالية تتصفح مستحقات المرشدين شهراً بشهر وتفتح سجلّ مرشد', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'FINANCE')
  const calls = await mockApi(context, ({ path }) => {
    const m = /^\/reports\/admin\/mentors\/payouts$/.exec(path)
    if (m) {
      const month = new URL(calls.at(-1)!.request.url()).searchParams.get('month') ?? '2026-10'
      return payouts(month)
    }
    if (path === `/reports/admin/mentors/${sara}/monthly`) {
      return {
        mentor: { id: sara, fullName: 'سارة المرشدة', email: 'sara@example.test' },
        months: [{ month: '2026-10', sales: 5, revenue: 1500, share: 600 }, { month: '2026-09', sales: 2, revenue: 600, share: 240 }],
        totals: { sales: 7, revenue: 2100, share: 840 },
      }
    }
    return undefined
  })

  await page.goto('/finance/mentors')
  await expect(page.getByRole('heading', { name: 'مستحقات المرشدين' })).toBeVisible()
  await expect(page.getByText('سارة المرشدة').first()).toBeVisible()
  // الافتراضي: من لهم مبيعات في الشهر فقط — خالد مخفيّ حتى يُلغى الفلتر.
  await expect(page.getByRole('cell', { name: 'خالد المرشد' })).toHaveCount(0)
  await page.getByLabel('من لهم مبيعات في هذا الشهر فقط').uncheck()
  await expect(page.getByRole('cell', { name: 'خالد المرشد' })).toBeVisible()

  await page.getByRole('button', { name: 'الشهر السابق' }).click()
  await expect.poll(() => calls.some((c) => c.path === '/reports/admin/mentors/payouts' && c.request.url().includes('month=2026-09'))).toBe(true)

  await page.getByRole('button', { name: 'عرض' }).first().click()
  await expect(page.getByRole('dialog')).toContainText('سجلّ سارة المرشدة الشهري')
  await expect(page.getByRole('dialog')).toContainText('سبتمبر ٢٠٢٦')
  await page.getByLabel('إغلاق', { exact: true }).click()

  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({ path: `output/playwright/finance-mentor-payouts-${page.viewportSize()?.width ?? 0}.png`, fullPage: true })
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('الأدمن يصل لنفس الصفحة من قائمته', async ({ context, page }) => {
  await signIn(context, 'ADMIN')
  await mockApi(context, ({ path }) => (path === '/reports/admin/mentors/payouts' ? payouts('2026-10') : undefined))
  await page.goto('/admin/finance/mentors')
  await expect(page.getByRole('heading', { name: 'مستحقات المرشدين' })).toBeVisible()
  await expect(page.locator('a[href="/admin/finance/mentors"]').first()).toBeAttached()
})
