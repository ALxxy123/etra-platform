import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { COURSE_ID, bootcampFixture, expectNoHorizontalOverflow, mockApi, signIn, waitForCall } from './fixtures'

const SHOTS = join(process.cwd(), 'tmp', 'lc2-shots')
async function shot(page: Page, info: TestInfo, name: string) {
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${info.project.name}-${name}.png`), fullPage: true })
}

const day = 86_400_000
const future = new Date(Date.now() + 3 * day)
const camp = () => {
  const base = bootcampFixture({ state: 'UPCOMING', enrollmentOpen: false })
  return { ...base, discordUrl: 'https://discord.gg/etra-camp', course: { ...base.course, startsAt: future.toISOString(), endsAt: new Date(Date.now() + 60 * day).toISOString() } }
}
const published = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'الجلسة التعريفية',
    status: 'SCHEDULED',
    startAt: new Date(Date.now() + 2 * day).toISOString(),
    endAt: new Date(Date.now() + 2 * day + 7_200_000).toISOString(),
    delivery: 'ETRA_LIVE',
    meetingUrl: null,
    participants: [{ studentId: 's1' }, { studentId: 's2' }],
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    title: 'جلسة ديسكورد',
    status: 'SCHEDULED',
    startAt: new Date(Date.now() + 2.5 * day).toISOString(),
    endAt: new Date(Date.now() + 2.5 * day + 3_600_000).toISOString(),
    delivery: 'EXTERNAL',
    meetingUrl: null,
    participants: [],
  },
]

test('mentor schedules sessions in the built-in ETRA classroom by default, no link required', async ({ page, context }, info) => {
  await signIn(context, 'MENTOR')
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === '/live-classroom/availability') return { enabled: true, meetings: true, admin: false }
    if (path === '/courses/bootcamps/mentor/list') return [camp()]
    if (path === `/sessions/course/${COURSE_ID}` && method === 'GET') return published
    if (path === `/sessions/course/${COURSE_ID}/batch`) return []
    return undefined
  })
  await page.goto('/mentor/bootcamps')
  await expect(page.getByRole('heading', { name: 'منشئ الجدول' })).toBeVisible()
  const live = page.getByRole('radio', { name: /فصل إترا المباشر/ }).first()
  await expect(live).toBeChecked()
  await expect(page.getByLabel('رابط ديسكورد أو البث')).toHaveCount(0)
  await expect(page.getByText('لا تحتاج رابطاً')).toBeVisible()
  await expect(page.locator('.bcs__summary')).toContainText('جلسات')
  // Published timeline: the built-in session gets a primary "open classroom" action.
  await expect(page.getByRole('link', { name: 'فتح الفصل' })).toHaveAttribute('href', `/mentor/classroom/${published[0]!.id}`)
  await expect(page.getByText('فصل إترا المباشر — غرفة خاصة بهذه الجلسة')).toBeVisible()
  await expect(page.getByText('رابط ديسكورد المعسكر')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await shot(page, info, 'mentor-schedule-live')

  // Make one session external: only that row asks for a link.
  await page.locator('[id^="bcs-row-delivery-"]').nth(1).selectOption('EXTERNAL')
  await expect(page.locator('[id^="bcs-row-link-"]')).toHaveCount(1)
  await expect(page.locator('.bcs__publish')).toContainText('برابط خارجي')
  await page.getByRole('button', { name: /نشر الجدول/ }).click()
  const call = await waitForCall(calls, 'POST', `/sessions/course/${COURSE_ID}/batch`)
  const sessions = (call.body as { sessions: { delivery: string; meetingUrl?: string }[] }).sessions
  expect(sessions.filter((row) => row.delivery === 'ETRA_LIVE').length).toBe(sessions.length - 1)
  expect(sessions.filter((row) => row.delivery === 'ETRA_LIVE').every((row) => row.meetingUrl === undefined)).toBe(true)
  await expect(page.getByRole('status').filter({ hasText: 'وأُشعر المشتركون' })).toBeVisible()
})

test('external delivery keeps the Discord/link flow and the classroom is unavailable when not enabled', async ({ page, context }, info) => {
  await signIn(context, 'MENTOR')
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === '/live-classroom/availability') return { enabled: false, meetings: false, admin: false }
    if (path === '/courses/bootcamps/mentor/list') return [camp()]
    if (path === `/sessions/course/${COURSE_ID}` && method === 'GET') return []
    if (path === `/sessions/course/${COURSE_ID}/batch`) return []
    return undefined
  })
  await page.goto('/mentor/bootcamps')
  await expect(page.getByRole('radio', { name: /فصل إترا المباشر/ })).toBeDisabled()
  await expect(page.getByRole('radio', { name: /رابط خارجي/ })).toBeChecked()
  await expect(page.getByLabel('رابط ديسكورد أو البث')).toHaveValue('https://discord.gg/etra-camp')
  await expectNoHorizontalOverflow(page)
  await shot(page, info, 'mentor-schedule-external')
  await page.getByRole('button', { name: /نشر الجدول/ }).click()
  const call = await waitForCall(calls, 'POST', `/sessions/course/${COURSE_ID}/batch`)
  const sessions = (call.body as { sessions: { delivery: string; meetingUrl?: string }[] }).sessions
  expect(sessions.every((row) => row.delivery === 'EXTERNAL' && row.meetingUrl === 'https://discord.gg/etra-camp')).toBe(true)
})
