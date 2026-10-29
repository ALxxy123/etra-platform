import { expect, test } from '@playwright/test'
import { labTemplate } from '@etra/network-core'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn, waitForCall } from './fixtures'

const tracks = [
  { id: 'network-a', title: 'شبكات الاختبار الأولى', slug: 'network-a' },
  { id: 'network-b', title: 'شبكات الاختبار الثانية', slug: 'network-b' },
]
const assignmentOptions = { tracks, mentors: [{ id: 'mentor', fullName: 'مرشد الاختبار', email: 'mentor@example.test' }], assignments: [] }
const library = (trackId: string) => ({ trackId, revision: 0, commands: [] })

test('admin without network tracks gets a working setup path, while an unassigned mentor stays restricted', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  const calls = await mockApi(context, ({ path }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/network-labs/studio/access') return { allowed: true, tracks: [] }
    return undefined
  })
  await page.goto('/admin/guidance/network-labs')
  await expect(page.getByRole('heading', { name: 'ابدأ بإعداد مسار شبكات', exact: true })).toBeVisible()
  await expect(page.getByRole('alertdialog', { name: 'تأكيد الإجراء', exact: true })).toBeHidden()
  await expect(page.getByRole('link', { name: 'إنشاء مسار شبكات', exact: true })).toHaveAttribute('href', '/admin/guidance?new=1&family=NETWORKS&from=network-labs')
  await expect(page.getByRole('button', { name: 'حفظ الإسناد', exact: true })).toHaveCount(0)
  expect(calls.some(call => call.path === '/network-labs/studio/assignment-options')).toBe(false)
  await expect(page.getByText('NETWORKS', { exact: false })).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('a temporary access failure offers retry instead of misleading admin assignment instructions', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  await mockApi(context, ({ path }) => path === '/guidance-availability' ? { available: true } : undefined)
  let attempts = 0
  await context.route('**/api/network-labs/studio/access', route => {
    attempts++
    return attempts === 1
      ? route.fulfill({ status: 503, json: { message: 'تعذّر تحميل المسارات مؤقتًا' } })
      : route.fulfill({ json: { success: true, data: { allowed: true, tracks: [] } } })
  })
  await page.goto('/admin/guidance/network-labs')
  await expect(page.getByRole('heading', { name: 'تعذّر تحميل مختبرات الشبكات', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'ابدأ بإعداد مسار شبكات', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'أعد تحميل المسارات', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'ابدأ بإعداد مسار شبكات', exact: true })).toBeVisible()
  expect(attempts).toBe(2)
})

test('an admin can author an unassigned track and pending saves keep its draft intact', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  const definition = labTemplate('shutdown')
  const row = { id: 'network-lab', trackId: tracks[1]!.id, title: definition.title, revision: 0, version: 0, publishedAt: null, draft: definition }
  let releaseSave!: () => void
  const pending = new Promise<void>(resolve => { releaseSave = resolve })
  const calls = await mockApi(context, async ({ path, method, body }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/network-labs/studio/access') return { allowed: true, tracks }
    if (path === '/network-labs/studio/assignment-options') return assignmentOptions
    if (path.endsWith('/library')) return library(path.includes('network-b') ? tracks[1]!.id : tracks[0]!.id)
    if (path === '/network-labs/studio/tracks/network-b/labs' && method === 'GET') return []
    if (path === '/network-labs/studio/tracks/network-b/labs' && method === 'POST') return row
    if (path === '/network-labs/studio/labs/network-lab' && method === 'GET') return row
    if (path === '/network-labs/studio/labs/network-lab' && method === 'PUT') {
      await pending
      const content = body as { definition: typeof definition }
      return { ...row, revision: 1, draft: content.definition }
    }
    return undefined
  })
  await page.goto('/admin/guidance/network-labs?trackId=network-b')
  await expect(page.locator('.network-studio-sidebar').getByRole('combobox', { name: 'مسار إرشاد الشبكات', exact: true })).toHaveValue('network-b')
  await page.getByRole('button', { name: '+ إنشاء لاب', exact: true }).click()
  const created = await waitForCall(calls, 'POST', '/network-labs/studio/tracks/network-b/labs')
  expect(created.body).toMatchObject({ title: definition.title })
  const title = page.getByLabel('اسم اللاب', { exact: true })
  await title.fill('تجربة شبكات محفوظة للمسار الثاني')
  await page.getByRole('link', { name: 'لوحة الإرشاد', exact: true }).click()
  await page.getByRole('dialog', { name: 'تعديلات غير محفوظة', exact: true }).getByRole('button', { name: 'إلغاء والبقاء', exact: true }).click()
  await expect(title).toHaveValue('تجربة شبكات محفوظة للمسار الثاني')
  await page.getByRole('button', { name: 'حفظ المسودة', exact: true }).click()
  const saved = await waitForCall(calls, 'PUT', '/network-labs/studio/labs/network-lab')
  try {
    expect(saved.body).toMatchObject({ revision: 0, definition: { title: 'تجربة شبكات محفوظة للمسار الثاني' } })
    await expect(title).toBeDisabled()
    await expect(page.locator('.network-studio-sidebar').getByRole('combobox', { name: 'مسار إرشاد الشبكات', exact: true })).toBeDisabled()
  } finally { releaseSave() }
  await expect(page.getByText('حُفظت مسودة اللاب. النسخة المنشورة تبقى كما هي حتى النشر مجددًا.', { exact: true })).toBeVisible()
  expect(calls.some(call => call.method === 'PUT' && call.path.endsWith('/assignment'))).toBe(false)
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('a late response for the previous track cannot replace the selected track library', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  let releaseA!: () => void
  const pending = new Promise<void>(resolve => { releaseA = resolve })
  const calls = await mockApi(context, async ({ path }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/network-labs/studio/access') return { allowed: true, tracks }
    if (path === '/network-labs/studio/assignment-options') return assignmentOptions
    if (path === '/network-labs/studio/tracks/network-a/labs') { await pending; return [{ id: 'lab-a', title: 'لاب المسار الأول المتأخر', revision: 0, version: 0 }] }
    if (path === '/network-labs/studio/tracks/network-a/library') { await pending; return library(tracks[0]!.id) }
    if (path === '/network-labs/studio/tracks/network-b/labs') return [{ id: 'lab-b', title: 'لاب المسار الثاني', revision: 0, version: 0 }]
    if (path === '/network-labs/studio/tracks/network-b/library') return library(tracks[1]!.id)
    return undefined
  })
  await page.goto('/admin/guidance/network-labs')
  await waitForCall(calls, 'GET', '/network-labs/studio/tracks/network-a/labs')
  await page.locator('.network-studio-sidebar').getByRole('combobox', { name: 'مسار إرشاد الشبكات', exact: true }).selectOption('network-b')
  await expect(page.getByRole('button', { name: /لاب المسار الثاني/ })).toBeVisible()
  const received = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/network-a/labs'))
  releaseA()
  await (await received).finished()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(page.getByRole('button', { name: /لاب المسار الثاني/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /لاب المسار الأول المتأخر/ })).toHaveCount(0)
})

test('a mentor without an assignment gets no admin creation actions', async ({ page, context }) => {
  await signIn(context, 'MENTOR')
  await mockApi(context, ({ path }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/network-labs/studio/access') return { allowed: false, tracks: [] }
    return undefined
  })
  await page.goto('/mentor/guidance/network-labs')
  await expect(page.getByRole('heading', { name: 'لا توجد مسارات شبكات مسندة إليك', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'إنشاء مسار شبكات', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '+ إنشاء لاب', exact: true })).toHaveCount(0)
})
