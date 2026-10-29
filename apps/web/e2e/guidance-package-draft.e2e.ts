import { expect, test } from '@playwright/test'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn, waitForCall } from './fixtures'
import type { AdminPackage, AdminPackageVersion } from '../prototype/lib/guidancePlans'

const version = (id: string, price: number): AdminPackageVersion => ({
  id, packageId: id, version: 1, status: 'DRAFT', price, currency: 'SAR', durationWeeks: 4,
  summary: `محتوى ${id}`, outcome: `مخرج ${id}`, domainPrices: [], entitlements: [], publishedAt: null, issues: [],
})
const packages: AdminPackage[] = ['a', 'b'].map((id, index) => ({
  id, slug: id, name: `باقة ${id}`, tier: 'BASIC', description: null, sortOrder: index, archivedAt: null,
  versions: [version(id, (index + 1) * 100)],
}))

test('package drafts stay isolated, protect unsaved navigation, and lock while saving', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  const calls = await mockApi(context, async ({ path, method }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/guidance/admin/packages') return packages
    if (path === '/guidance/admin/capacity') return []
    if (path === '/guidance/admin/package-versions/b' && method === 'PUT') { await pending; return {} }
    return undefined
  })
  await page.goto('/admin/guidance/packages')
  const edit = page.getByRole('button', { name: 'تحرير المسودة', exact: true })
  await edit.nth(0).click()
  await page.getByLabel('السعر الأساسي (ريال)', { exact: true }).fill('333')
  await page.getByRole('tab', { name: 'السعة والانتظار', exact: true }).click()
  await page.getByRole('button', { name: 'إلغاء والبقاء', exact: true }).click()
  await expect(page.getByLabel('السعر الأساسي (ريال)', { exact: true })).toHaveValue('333')
  await edit.nth(1).click()
  await page.getByRole('button', { name: 'تجاهل التعديلات وتابع', exact: true }).click()
  await expect(page.getByLabel('السعر الأساسي (ريال)', { exact: true })).toHaveValue('200')
  await expect(page.getByLabel('ما تقدّمه الباقة', { exact: true })).toHaveValue('محتوى b')
  await page.getByRole('button', { name: 'حفظ ونشر', exact: true }).click()
  await page.getByRole('dialog', { name: 'نشر إصدار الباقة', exact: true }).press('Escape')
  expect(calls.filter(call => call.method === 'PUT')).toHaveLength(0)
  await page.getByLabel('السعر الأساسي (ريال)', { exact: true }).fill('444')
  await page.getByRole('button', { name: 'حفظ المسودة', exact: true }).click()
  const saved = await waitForCall(calls, 'PUT', '/guidance/admin/package-versions/b')
  try {
    expect(saved.body).toMatchObject({ price: 444, summary: 'محتوى b' })
    await expect(page.getByLabel('السعر الأساسي (ريال)', { exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'إغلاق', exact: true })).toBeDisabled()
    await expect(page.getByRole('tab', { name: 'السعة والانتظار', exact: true })).toBeDisabled()
  } finally { release() }
  await expect(page.getByText('حُفظت المسودة.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'إغلاق', exact: true }).click()
  await expect(page.getByLabel('السعر الأساسي (ريال)', { exact: true })).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})
