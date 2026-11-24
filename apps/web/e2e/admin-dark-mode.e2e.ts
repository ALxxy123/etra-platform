import { expect, test } from '@playwright/test'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn } from './fixtures'

/*
 * الوضع الداكن لمساحة الأدمن (1.95.0): يختاره الأدمن من شريط المساحة، ويبقى
 * بعد إعادة التحميل، ولا يتسرّب إلى الموقع العام.
 */

const SHOTS = process.env.ETRA_SHOTS_DIR

function dashboardRoutes({ path }: { path: string }) {
  if (path === '/payments/admin/summary') {
    return {
      todayRevenue: 68.79,
      monthRevenue: 368.78,
      yearRevenue: 2996.28,
      totalRevenue: 2996.28,
      paidCount: 39,
      todayPaidCount: 1,
      monthPaidCount: 5,
      yearPaidCount: 39,
      pendingCount: 63,
      pendingInProgressCount: 2,
      pendingAbandonedCount: 61,
      failedCount: 4,
    }
  }
  if (path === '/users/admin/summary') {
    return {
      totalUsers: 1035,
      activeUsers: 1020,
      pendingUsers: 12,
      suspendedUsers: 3,
      byRole: { students: 1020, mentors: 10, ambassadors: 2, admins: 2, finance: 1 },
    }
  }
  if (path === '/reports/admin/revenue') {
    return [
      { bucket: '2026-11-06T00:00:00.000Z', revenue: 120, orders: 1 },
      { bucket: '2026-11-07T00:00:00.000Z', revenue: 300, orders: 2 },
      { bucket: '2026-11-08T00:00:00.000Z', revenue: 68.79, orders: 1 },
    ]
  }
  if (path === '/reports/admin/top-courses') return []
  return undefined
}

const themeOf = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.getAttribute('data-admin-theme'))

test('الأدمن يفعّل الوضع الداكن فيبقى بعد التحميل ولا يصل إلى الموقع العام', async ({ page, context }, testInfo) => {
  await signIn(context, 'ADMIN')
  await mockApi(context, dashboardRoutes)
  const errors = collectPageErrors(page)

  await page.goto('/admin')
  await expect(page.getByText('إيرادات هذه السنة')).toBeVisible()
  // الافتراضي فاتح: لا يتغيّر شيء لمن لم يختر.
  expect(await themeOf(page)).toBe('light')
  await expect(page.getByRole('radio', { name: 'فاتح' })).toBeChecked()

  await page.getByRole('radio', { name: 'داكن' }).check()
  expect(await themeOf(page)).toBe('dark')
  // رموز الهوية الداكنة تصل إلى الصفحة وإلى البطاقات.
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(19, 17, 26)')
  await expect(page.locator('.etra-card').first()).toHaveCSS('background-color', 'rgb(29, 26, 39)')
  await expectNoHorizontalOverflow(page)

  if (SHOTS) {
    await page.waitForTimeout(2000)
    await page.screenshot({ path: `${SHOTS}/admin-dark-home-${testInfo.project.name}.png`, fullPage: true })
  }

  await page.reload()
  await expect(page.getByText('إيرادات هذه السنة')).toBeVisible()
  expect(await themeOf(page)).toBe('dark')
  await expect(page.getByRole('radio', { name: 'داكن' })).toBeChecked()

  await page.goto('/')
  await expect.poll(() => themeOf(page)).toBeNull()

  expect(errors).toEqual([])
})

test('الوضع التلقائي يتبع مظهر النظام', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  await mockApi(context, dashboardRoutes)
  await page.emulateMedia({ colorScheme: 'dark' })

  await page.goto('/admin')
  await expect(page.getByText('إيرادات هذه السنة')).toBeVisible()
  await page.getByRole('radio', { name: 'تلقائي' }).check()
  expect(await themeOf(page)).toBe('dark')

  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(() => themeOf(page)).toBe('light')
})
