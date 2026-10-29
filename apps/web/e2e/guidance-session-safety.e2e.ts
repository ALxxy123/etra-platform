import { expect, test, type Page } from '@playwright/test'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn, waitForCall } from './fixtures'
import type { MentorSlotsView, SessionDetailView } from '../prototype/lib/guidanceSessions'

const NOW = new Date()
const names = { a: 'سارة الاختبار', b: 'خالد الاختبار' }
const detail = (id: 'a' | 'b', startAt = new Date(NOW.getTime() - 30 * 60_000).toISOString()): SessionDetailView => ({
  id: `session-${id}`, enrollmentId: `enrollment-${id}`, purpose: 'FOLLOW_UP', status: 'BOOKED', startAt,
  endAt: new Date(new Date(startAt).getTime() + 30 * 60_000).toISOString(), agenda: 'مراجعة الأدلة', meetingUrl: 'https://example.test/meeting',
  summary: null, nextSteps: null, internalNotes: null, student: { id, fullName: names[id], email: `${id}@example.test` },
  track: { title: 'مسار الاختبار' }, package: { name: 'باقة الاختبار' }, brief: null, graceMinutes: 10, history: [],
})
const slots = (): MentorSlotsView => ({ canOpenSlots: true, graceMinutes: 10, slots: (['a', 'b'] as const).map(id => {
  const row = detail(id)
  return { id: `slot-${id}`, startAt: row.startAt, endAt: row.endAt, minutes: 30, meetingUrl: row.meetingUrl, cancelledAt: null,
    session: { id: row.id, status: row.status, purpose: row.purpose, agenda: row.agenda, enrollmentId: row.enrollmentId, student: { fullName: names[id] }, trackTitle: row.track.title } }
}) })
const open = (page: Page, id: 'a' | 'b') => page.locator('.guidance-editor__row').filter({ hasText: names[id] }).getByRole('button', { name: 'التفاصيل', exact: true }).click()
const panelHeading = (page: Page, id: 'a' | 'b') => page.getByRole('heading', { name: new RegExp(names[id]) })

test('late session responses cannot replace the most recently selected student', async ({ page, context }) => {
  await signIn(context, 'MENTOR')
  const errors = collectPageErrors(page)
  let releaseA!: () => void
  const aPending = new Promise<void>(resolve => { releaseA = resolve })
  const calls = await mockApi(context, async ({ path, method }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/guidance/mentor/slots') return slots()
    if (path === '/guidance/mentor/sessions/session-a') { await aPending; return detail('a') }
    if (path === '/guidance/mentor/sessions/session-b') return detail('b')
    if (method === 'POST') return {}
    return undefined
  })
  await page.goto('/mentor/guidance/sessions')
  await open(page, 'a')
  await waitForCall(calls, 'GET', '/guidance/mentor/sessions/session-a')
  await expect(page.getByText('جارٍ تحميل تفاصيل الجلسة…', { exact: true })).toBeVisible()
  await open(page, 'b')
  await expect(panelHeading(page, 'b')).toBeVisible()
  const receivedA = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/sessions/session-a'))
  releaseA()
  await (await receivedA).finished()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(panelHeading(page, 'b')).toBeVisible()
  await expect(panelHeading(page, 'a')).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('session drafts stay with their student and switching or closing asks before discarding', async ({ page, context }) => {
  await signIn(context, 'MENTOR')
  let releaseSave!: () => void
  const savePending = new Promise<void>(resolve => { releaseSave = resolve })
  const calls = await mockApi(context, async ({ path }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/guidance/mentor/slots') return slots()
    if (path === '/guidance/mentor/sessions/session-a') return detail('a')
    if (path === '/guidance/mentor/sessions/session-b') return detail('b')
    if (path === '/guidance/mentor/sessions/session-b/outcome') { await savePending; return {} }
    return undefined
  })
  await page.goto('/mentor/guidance/sessions')
  await open(page, 'a')
  await page.getByLabel('الملخّص (يراه الطالب)', { exact: true }).fill('ملخص خاص بالطالب الأول')
  await page.getByLabel('الخطوة التالية (يراها الطالب)', { exact: true }).fill('خطوة الطالب الأول')
  await page.getByLabel('ملاحظات داخلية (لا يراها الطالب)', { exact: true }).fill('ملاحظة داخلية للطالب الأول')
  await page.getByRole('button', { name: 'إغلاق', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'مسودة نتيجة الجلسة', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'إلغاء والبقاء', exact: true }).click()
  await expect(page.getByLabel('الملخّص (يراه الطالب)', { exact: true })).toHaveValue('ملخص خاص بالطالب الأول')
  await open(page, 'b')
  await page.getByRole('button', { name: 'إلغاء والبقاء', exact: true }).click()
  expect(calls.some(call => call.path === '/guidance/mentor/sessions/session-b')).toBe(false)
  await open(page, 'b')
  await page.getByRole('button', { name: 'تجاهل المسودة وتابع', exact: true }).click()
  await expect(panelHeading(page, 'b')).toBeVisible()
  await expect(page.getByLabel('الملخّص (يراه الطالب)', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('الخطوة التالية (يراها الطالب)', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('ملاحظات داخلية (لا يراها الطالب)', { exact: true })).toHaveValue('')
  await page.getByLabel('الملخّص (يراه الطالب)', { exact: true }).fill('ملخص مستقل ومفيد للطالب الثاني')
  await page.getByLabel('الخطوة التالية (يراها الطالب)', { exact: true }).fill('اختبار مستقل للطالب الثاني')
  await page.getByRole('button', { name: 'حفظ النتيجة', exact: true }).click()
  const saved = await waitForCall(calls, 'POST', '/guidance/mentor/sessions/session-b/outcome')
  try {
    expect(saved.body).toMatchObject({ outcome: 'COMPLETED', summary: 'ملخص مستقل ومفيد للطالب الثاني', nextSteps: 'اختبار مستقل للطالب الثاني' })
    expect(JSON.stringify(saved.body)).not.toContain('الطالب الأول')
    await expect(page.getByLabel('الملخّص (يراه الطالب)', { exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'التفاصيل', exact: true }).first()).toBeDisabled()
    await expect(page.getByRole('button', { name: 'جارٍ الحفظ…', exact: true })).toBeDisabled()
  } finally { releaseSave() }
  await expect(page.getByText('سُجّل الملخّص ووصل للطالب.', { exact: true })).toBeVisible()
})

test('canceling a different booked slot uses an explicit reason dialog without discarding the open student draft', async ({ page, context }) => {
  await signIn(context, 'MENTOR')
  const startAt = new Date(Date.now() + 3_600_000).toISOString()
  const upcoming = slots()
  for (const slot of upcoming.slots) { slot.startAt = startAt; slot.endAt = new Date(new Date(startAt).getTime() + 30 * 60_000).toISOString() }
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/guidance/mentor/slots') return upcoming
    if (path === '/guidance/mentor/sessions/session-a') return detail('a', startAt)
    if (method === 'POST' && path === '/guidance/mentor/slots/slot-b/cancel') {
      upcoming.slots[1]!.cancelledAt = new Date().toISOString()
      return {}
    }
    return undefined
  })
  await page.goto('/mentor/guidance/sessions')
  await open(page, 'a')
  await page.getByLabel('ملاحظات داخلية (لا يراها الطالب)', { exact: true }).fill('مسودة تخص الطالب الأول وحده')
  const secondSlot = page.locator('.guidance-editor__row').filter({ hasText: names.b })
  await secondSlot.getByRole('button', { name: 'إلغاء', exact: true }).click()
  const cancel = page.getByRole('dialog', { name: 'إلغاء موعد الإرشاد', exact: true })
  await expect(cancel.getByRole('button', { name: 'تأكيد إلغاء الموعد', exact: true })).toBeDisabled()
  await cancel.getByLabel('سبب إلغاء الموعد', { exact: true }).fill('سبب إلغاء اختباري للموعد الآخر')
  await cancel.getByRole('button', { name: 'تأكيد إلغاء الموعد', exact: true }).click()
  const request = await waitForCall(calls, 'POST', '/guidance/mentor/slots/slot-b/cancel')
  expect(request.body).toEqual({ reason: 'سبب إلغاء اختباري للموعد الآخر' })
  await expect(cancel).toHaveCount(0)
  await expect(panelHeading(page, 'a')).toBeVisible()
  await expect(page.getByLabel('ملاحظات داخلية (لا يراها الطالب)', { exact: true })).toHaveValue('مسودة تخص الطالب الأول وحده')
})

test('failed detail loading offers a retry and a waiting panel updates at the session time boundary', async ({ page, context }) => {
  await signIn(context, 'MENTOR')
  await page.clock.install({ time: NOW })
  await mockApi(context, ({ path }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/guidance/mentor/slots') return slots()
    return undefined
  })
  let attempts = 0
  await context.route('**/api/guidance/mentor/sessions/session-a', route => {
    attempts++
    return attempts === 1
      ? route.fulfill({ status: 503, json: { message: 'تعذّر تحميل الجلسة مؤقتًا' } })
      : route.fulfill({ json: { success: true, data: detail('a', new Date(NOW.getTime() + 2_000).toISOString()) } })
  })
  await page.goto('/mentor/guidance/sessions')
  await open(page, 'a')
  await page.getByRole('button', { name: 'إعادة تحميل الجلسة', exact: true }).click()
  await expect(panelHeading(page, 'a')).toBeVisible()
  const save = page.getByRole('button', { name: 'حفظ النتيجة', exact: true })
  await expect(save).toBeDisabled()
  await page.clock.fastForward(2_500)
  await expect(save).toBeEnabled()
  await page.getByLabel('لم يحضر الطالب', { exact: true }).check()
  await expect(save).toBeDisabled()
  await page.clock.fastForward(10 * 60_000)
  await expect(save).toBeEnabled()
  expect(attempts).toBe(2)
})
