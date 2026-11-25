import { expect, test } from '@playwright/test'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn } from './fixtures'

/*
 * حدّ التقسيط في لوحة الإعدادات (1.97.0): يُعرض ويُدخَل بالريال، ويُرسل
 * هللات صحيحة — فلا يُكتب 101 حيث المقصود 10100. والإعداد المالي يعلن أنه
 * مُدقَّق.
 */
const TABBY_MIN = {
  key: 'payments.tabby.minAmountMinor',
  label: 'أقل مبلغ نهائي للتقسيط مع تابي (بالريال السعودي)',
  group: 'finance',
  isPublic: false,
  value: 10100,
  defaultValue: 10100,
  format: 'sarMinor',
  financial: true,
}

test('الحدّ يظهر 101 ريال، و150.50 يُرسل 15050 هللة، والإدخال الخاطئ لا يُرسل', async ({ page, context }) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'ADMIN')
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === '/settings/admin' && method === 'GET') return [TABBY_MIN]
    if (path === '/settings/admin' && method === 'PATCH') return []
    return undefined
  })

  await page.goto('/admin/settings')
  const field = page.getByLabel(TABBY_MIN.label)
  await expect(field).toHaveValue('101')
  await expect(page.getByText('يُحفظ ١٠٬١٠٠ هللة')).toBeVisible()
  await expect(page.getByText(/سجلّ التدقيق/).first()).toBeVisible()

  await field.fill('101.555')
  await expect(page.getByText('مبلغ غير صالح')).toBeVisible()
  await page.getByRole('button', { name: /^حفظ/ }).click()
  await expect(page.getByText(/بمنزلتين عشريتين على الأكثر/).first()).toBeVisible()
  expect(calls.some((call) => call.method === 'PATCH')).toBe(false)

  await field.fill('150.50')
  await expect(page.getByText('يُحفظ ١٥٬٠٥٠ هللة')).toBeVisible()
  await page.getByRole('button', { name: /^حفظ/ }).click()
  await expect.poll(() => calls.find((call) => call.method === 'PATCH')?.body).toEqual({
    'payments.tabby.minAmountMinor': 15050,
  })
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})
