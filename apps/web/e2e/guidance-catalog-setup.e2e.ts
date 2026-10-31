import { expect, test } from '@playwright/test'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn, waitForCall } from './fixtures'

const domainId = 'c61eb2bf-1574-4627-bbcb-cc0f46bbc42f'
const trackId = '40f33cd9-9d24-447c-bd07-a96534146a04'

for (const studio of [
  { path: 'labs', family: 'PROGRAMMING', origin: 'labs', initialFamily: 'PROGRAMMING', title: 'هندسة البرمجيات عمليًا' },
  { path: 'network-labs', family: 'NETWORKS', origin: 'network-labs', initialFamily: 'NETWORKS', title: 'أساسيات الشبكات عمليًا' },
  { path: 'labs', family: 'PROGRAMMING', origin: 'network-labs', initialFamily: 'NETWORKS', title: 'مسار برمجة بعد تغيير نوع التدريب' },
]) {
  test(`catalog creates ${studio.title} and returns to the matching studio`, async ({ page, context }) => {
    await signIn(context, 'ADMIN')
    const errors = collectPageErrors(page)
    let created = false
    const calls = await mockApi(context, ({ path, method }) => {
      if (path === '/guidance-availability') return { available: true }
      if (path === '/guidance/admin/domains') return [{ id: domainId, name: 'هندسة البرمجيات', slug: 'software-engineering', archivedAt: null }]
      if (path === '/guidance/admin/tracks' && method === 'POST') {
        created = true
        return { track: { id: trackId }, versionId: 'initial-version' }
      }
      if (path === '/guidance-labs/studio/access' || path === '/network-labs/studio/access') return { allowed: true, tracks: created ? [{ id: trackId, title: studio.title, slug: 'studio-setup', family: studio.family, canAuthor: true }] : [] }
      if (path.endsWith('/assignment-options')) return { tracks: [], mentors: [], assignments: [] }
      if (path.endsWith('/library')) return { commands: [], devices: [] }
      return undefined
    })
    await page.goto(`/admin/guidance?new=1&family=${studio.initialFamily}&from=${studio.origin}`)
    await expect(page.getByLabel('نوع التدريب واللابات', { exact: true })).toHaveValue(studio.initialFamily)
    if (studio.family !== studio.initialFamily) await page.getByLabel('نوع التدريب واللابات', { exact: true }).selectOption(studio.family)
    await page.getByLabel('عنوان المسار', { exact: true }).fill(studio.title)
    await page.getByLabel('المعرّف (إنجليزي)', { exact: true }).fill('studio-setup')
    await page.getByLabel('المجال', { exact: true }).selectOption(domainId)
    await page.getByRole('button', { name: 'إنشاء المسار وإعداد اللابات', exact: true }).click()
    const call = await waitForCall(calls, 'POST', '/guidance/admin/tracks')
    expect(call.body).toMatchObject({ family: studio.family, domainId, title: studio.title })
    await expect(page).toHaveURL(new RegExp(`/admin/guidance/${studio.path}\\?trackId=${trackId}$`))
    await expect(page.getByRole('combobox', { name: studio.path === 'labs' ? 'مسار الإرشاد' : 'مسار إرشاد الشبكات', exact: true }).last()).toHaveValue(trackId)
    await expectNoHorizontalOverflow(page)
    expect(errors).toEqual([])
  })
}

test('manual catalog creation requires an explicit lab type and exposes software engineering as an editable domain', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const calls = await mockApi(context, ({ path }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/guidance/admin/domains') return [{ id: domainId, name: 'هندسة البرمجيات', slug: 'software-engineering', description: 'المتطلبات والتصميم والاختبار', archivedAt: null }]
    return undefined
  })
  await page.goto('/admin/guidance?new=1')
  await expect(page.getByLabel('نوع التدريب واللابات', { exact: true })).toHaveValue('')
  await page.getByLabel('عنوان المسار', { exact: true }).fill('مسار اختبار التصنيف')
  await page.getByLabel('المعرّف (إنجليزي)', { exact: true }).fill('explicit-lab-type')
  await page.getByRole('button', { name: 'إنشاء المسار وفتح مسودته', exact: true }).click()
  await expect(page.getByText('اختر نوع التدريب واللابات المناسب للمسار.', { exact: true })).toBeVisible()
  expect(calls.some(call => call.method === 'POST' && call.path === '/guidance/admin/tracks')).toBe(false)
  await page.getByRole('tab', { name: 'المجالات', exact: true }).click()
  await expect(page).toHaveURL(/tab=domains/)
  await page.getByRole('button', { name: 'تعديل', exact: true }).click()
  await expect(page.getByLabel('اسم المجال', { exact: true })).toHaveValue('هندسة البرمجيات')
  await expect(page.getByLabel('المعرّف الإنجليزي', { exact: true })).toBeDisabled()
})
