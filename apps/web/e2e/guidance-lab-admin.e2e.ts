import { expect, test } from '@playwright/test'
import { LAB_TEMPLATES } from '@etra/guidance-labs'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn, waitForCall } from './fixtures'

const track = { id: 'general-track', title: 'مسار هندسة البرمجيات', family: 'PROGRAMMING', canAuthor: true }
const other = { ...track, id: 'other-track', title: 'مسار البرمجة الآخر' }
const template = LAB_TEMPLATES.find(row => row.definition.family === 'PROGRAMMING' && row.definition.kind === 'code')!

test('admin empty studio explains setup and links to a new track instead of asking for mentor assignment', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  await mockApi(context, ({ path }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/guidance-labs/studio/access') return { allowed: true, tracks: [] }
    return undefined
  })
  await page.goto('/admin/guidance/labs')
  await expect(page.getByRole('heading', { name: 'جهّز أول مسار للابات', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'إنشاء مسار للابات', exact: true })).toHaveAttribute('href', '/admin/guidance?new=1&family=PROGRAMMING&from=labs')
  await expect(page.getByText('بانتظار إسناد مسار إرشاد', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'حفظ الإسناد', exact: true })).toHaveCount(0)
  await expect(page.locator('.dash-shell.admin-workspace')).toBeVisible()
  await expect(page.getByRole('link', { name: 'سجّل الآن', exact: true })).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('an access failure offers a retry without displaying an empty catalog explanation', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  await mockApi(context, ({ path }) => path === '/guidance-availability' ? { available: true } : undefined)
  let attempts = 0
  await context.route('**/api/guidance-labs/studio/access', route => {
    attempts++
    return attempts === 1
      ? route.fulfill({ status: 503, json: { message: 'تعذر تحميل مسارات اللابات مؤقتًا' } })
      : route.fulfill({ json: { success: true, data: { allowed: true, tracks: [] } } })
  })
  await page.goto('/admin/guidance/labs')
  await expect(page.getByRole('heading', { name: 'تعذر فتح مساحة اللابات', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'جهّز أول مسار للابات', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'أعد تحميل مساحة اللابات', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'جهّز أول مسار للابات', exact: true })).toBeVisible()
})

test('admin authors an unassigned track directly and assignment requests lock the exact selected track', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  const lab = { id: 'new-lab', trackId: track.id, title: template.definition.title, family: 'PROGRAMMING', kind: template.definition.kind, revision: 0, version: 0, publishedAt: null, draft: template.definition }
  let created = false
  const calls = await mockApi(context, async ({ path, method }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/guidance-labs/studio/access') return { allowed: true, tracks: [track, other] }
    if (path === '/guidance-labs/studio/templates') return [template]
    if (path === '/guidance-labs/studio/assignment-options') return { tracks: [track, other], mentors: [{ id: 'mentor-a', fullName: 'مرشد الاختبار' }], assignments: [] }
    if (path === '/guidance-labs/studio/tracks/general-track/labs') {
      if (method === 'POST') { created = true; return lab }
      return created ? [lab] : []
    }
    if (path === '/guidance-labs/studio/labs/new-lab') return lab
    if (path === '/guidance-labs/studio/tracks/other-track/assignment') { await pending; return {} }
    return undefined
  })
  await page.goto('/admin/guidance/labs?trackId=general-track')
  await page.getByRole('button', { name: '+ إنشاء لاب', exact: true }).click()
  await expect(page.getByLabel('اسم اللاب', { exact: true })).toHaveValue(template.definition.title)
  const create = await waitForCall(calls, 'POST', '/guidance-labs/studio/tracks/general-track/labs')
  expect(create.body).toEqual(template.definition)
  expect(calls.some(call => call.path.endsWith('/assignment') && call.method === 'PUT')).toBe(false)
  const assignment = page.getByRole('group', { name: 'إسناد تأليف لابات المسار', exact: true })
  await assignment.getByRole('combobox', { name: 'المسار', exact: true }).selectOption(other.id)
  await assignment.getByRole('combobox', { name: 'المرشد', exact: true }).selectOption('mentor-a')
  await assignment.getByRole('button', { name: 'حفظ الإسناد', exact: true }).click()
  const request = await waitForCall(calls, 'PUT', '/guidance-labs/studio/tracks/other-track/assignment')
  try {
    expect(request.body).toEqual({ mentorId: 'mentor-a' })
    await expect(assignment.getByRole('combobox', { name: 'المسار', exact: true })).toBeDisabled()
    await expect(assignment.getByRole('combobox', { name: 'المرشد', exact: true })).toBeDisabled()
    await expect(page.getByRole('combobox', { name: 'مسار الإرشاد', exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: '+ إنشاء لاب', exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'تسليمات الطلاب', exact: true })).toBeDisabled()
  } finally { release() }
  await expect(page.getByRole('combobox', { name: 'مسار الإرشاد', exact: true })).toHaveValue(other.id)
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('an unassigned mentor still needs an explicit author assignment and sees no admin setup controls', async ({ page, context }) => {
  await signIn(context, 'MENTOR')
  const calls = await mockApi(context, ({ path }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/guidance-labs/studio/access') return { allowed: false, tracks: [] }
    return undefined
  })
  await page.goto('/mentor/guidance/labs')
  await expect(page.getByRole('heading', { name: 'بانتظار إسناد مسار إرشاد', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'إنشاء مسار للابات', exact: true })).toHaveCount(0)
  expect(calls.some(call => call.path === '/guidance-labs/studio/assignment-options')).toBe(false)
})

test('a late lab list cannot replace the currently selected track library', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  const row = (id: string, title: string) => ({ id, trackId: id, title, family: 'PROGRAMMING', kind: 'code', revision: 0, version: 0, publishedAt: null })
  const calls = await mockApi(context, async ({ path }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/guidance-labs/studio/access') return { allowed: true, tracks: [track, other] }
    if (path === '/guidance-labs/studio/templates') return [template]
    if (path === '/guidance-labs/studio/assignment-options') return { tracks: [track, other], mentors: [], assignments: [] }
    if (path === '/guidance-labs/studio/tracks/general-track/labs') { await pending; return [row(track.id, 'لاب المسار الأول المتأخر')] }
    if (path === '/guidance-labs/studio/tracks/other-track/labs') return [row(other.id, 'لاب المسار الثاني الحالي')]
    return undefined
  })
  await page.goto('/admin/guidance/labs?trackId=general-track')
  await waitForCall(calls, 'GET', '/guidance-labs/studio/tracks/general-track/labs')
  await page.getByRole('combobox', { name: 'مسار الإرشاد', exact: true }).selectOption(other.id)
  await expect(page.getByText('لاب المسار الثاني الحالي', { exact: true })).toBeVisible()
  const response = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/tracks/general-track/labs'))
  release()
  await (await response).finished()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(page.getByText('لاب المسار الثاني الحالي', { exact: true })).toBeVisible()
  await expect(page.getByText('لاب المسار الأول المتأخر', { exact: true })).toHaveCount(0)
})
