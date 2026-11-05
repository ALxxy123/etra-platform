import { expect, test } from '@playwright/test'
import { collectPageErrors, COURSE_ID, expectNoHorizontalOverflow, mockApi, signIn } from './fixtures'

/*
 * نافذة التأكيد والسؤال الموحّدة (بديل `window.confirm`/`window.prompt`).
 * تُختبر على شاشتين حقيقيتين: حذف قالب شهادة (تأكيد) وأرشفة باقة إرشاد (سبب إلزامي).
 */

test('الإلغاء لا ينفّذ الإجراء، وEsc يلغي، والتأكيد ينفّذه', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'ADMIN')
  let template: unknown = { backgroundUrl: 'https://example.test/c.png', backgroundKey: 'certificate-templates/c.png', width: 1440, height: 1080, fields: [] }
  const calls = await mockApi(context, (call) => {
    if (call.path === `/certificates/admin/templates/${COURSE_ID}`) { if (call.method === 'DELETE') template = null; return template }
    return undefined
  })
  await page.goto(`/admin/bootcamps/${COURSE_ID}/certificate-template`)
  const remove = page.getByRole('button', { name: 'حذف القالب', exact: true })
  const dialog = page.getByRole('alertdialog', { name: 'تأكيد الإجراء' })

  await remove.click()
  await expect(dialog).toBeVisible()
  // الحذف إجراء خطِر: زرّ التأكيد بلون الخطر.
  await expect(dialog.getByRole('button', { name: 'نعم، متابعة' })).toHaveClass(/etra-btn--danger/)
  await expectNoHorizontalOverflow(page)
  await dialog.getByRole('button', { name: 'إلغاء' }).click()
  await expect(dialog).toBeHidden()

  await remove.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  expect(calls.some((call) => call.method === 'DELETE')).toBe(false)

  await remove.click()
  await dialog.getByRole('button', { name: 'نعم، متابعة' }).click()
  await expect.poll(() => calls.some((call) => call.method === 'DELETE')).toBe(true)
  expect(errors).toEqual([])
})

test('السؤال يرفض الفارغ داخل النافذة ويرسل السبب المكتوب', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'ADMIN')
  const domainId = '55555555-5555-4555-8555-555555555555'
  const calls = await mockApi(context, ({ path }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/guidance/admin/domains') return [{ id: domainId, name: 'هندسة البرمجيات', slug: 'software-engineering', description: null, archivedAt: null }]
    return undefined
  })
  await page.goto('/admin/guidance?tab=domains')
  await page.getByRole('button', { name: 'أرشفة', exact: true }).click()
  const dialog = page.getByRole('alertdialog', { name: 'مطلوب توضيح' })
  await expect(dialog).toContainText('سبب أرشفة المجال؟')
  await dialog.getByRole('button', { name: 'متابعة' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('هذا الحقل مطلوب')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('textbox').fill('  دُمج في مجال آخر  ')
  await dialog.getByRole('button', { name: 'متابعة' }).click()
  await expect(dialog).toBeHidden()
  const archive = calls.find((call) => call.method === 'POST' && call.path === `/guidance/admin/domains/${domainId}/archive`)
  expect(archive?.body).toEqual({ reason: 'دُمج في مجال آخر' })
  expect(errors).toEqual([])
})
