import { expect, test } from '@playwright/test'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn } from './fixtures'

/*
 * «ملفي الشخصي» للأدمن (1.102.0): يرفع صورته ويعدّل اسمه. الحفظ يرسل الاسم
 * والصورة وحدهما — الجوال والنبذة لا يُرسلان فلا يُمحيان — وإزالة الصورة
 * تُرسل سلسلة فارغة لا `undefined` (وإلا تجاهلها الباكند وبقيت الصورة).
 */
const ME = {
  id: '00000000-0000-4000-8000-0000000000ad',
  fullName: 'أحمد الإداري',
  email: 'admin@example.com',
  role: 'ADMIN',
  phone: '0500000000',
  bio: 'نبذة باقية',
  avatarUrl: 'https://cdn.etra.sa/avatars/2026-12-08/admin.webp',
}

test('الأدمن يرى صورته ويزيلها ويعدّل اسمه — والحفظ لا يمسّ الجوال والنبذة', async ({ page, context }, testInfo) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'ADMIN')
  const calls = await mockApi(context, ({ path, method, body }) => {
    if (path === '/users/me' && method === 'GET') return ME
    if (path === '/users/me' && method === 'PATCH') {
      const patch = body as { fullName: string; avatarUrl: string }
      return { ...ME, fullName: patch.fullName, avatarUrl: patch.avatarUrl || null }
    }
    return undefined
  })

  await page.goto('/admin/profile')
  await expect(page.getByRole('heading', { name: 'ملفي الشخصي' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'صورة الحساب' })).toBeVisible()
  await expect(page.getByLabel('الاسم')).toHaveValue(ME.fullName)
  await page.screenshot({ path: testInfo.outputPath('admin-profile.png'), fullPage: true })
  if (testInfo.project.name === 'desktop') {
    // اللوحي: القائمة الجانبية تنطوي عند هذا العرض.
    await page.setViewportSize({ width: 768, height: 1024 })
    await expectNoHorizontalOverflow(page)
    await page.screenshot({ path: testInfo.outputPath('admin-profile-768.png'), fullPage: true })
    await page.setViewportSize({ width: 1440, height: 900 })
  }

  await page.getByRole('button', { name: /إزالة الصورة/ }).click()
  await page.getByLabel('الاسم').fill('أحمد المدير')
  await page.getByRole('button', { name: 'حفظ التغييرات' }).click()

  await expect.poll(() => calls.find((call) => call.method === 'PATCH')?.body).toEqual({
    fullName: 'أحمد المدير',
    avatarUrl: '',
  })
  await expect(page.getByRole('status').filter({ hasText: 'تم حفظ التغييرات.' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('رابط «ملفي الشخصي» في قائمة الأدمن', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  await mockApi(context, ({ path, method }) => {
    if (path === '/users/me' && method === 'GET') return ME
    return undefined
  })
  await page.goto('/admin/profile')
  await expect(page.locator('a[href="/admin/profile"]').first()).toBeAttached()
})
