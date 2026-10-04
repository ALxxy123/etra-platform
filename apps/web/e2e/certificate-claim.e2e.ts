// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="../../api/src/types/arabic-shaping.d.ts" />
import { expect, test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderCertificateHtml } from '../../api/src/modules/certificates/certificate-document'
import { mockApi, signIn, expectNoHorizontalOverflow } from './fixtures'

const ready = { enrollmentId: '11111111-1111-4111-8111-111111111111', courseId: 'course', courseTitle: 'البنية التحتية والشبكات الاحترافية', status: 'READY', reasons: [], confirmedName: null }
const issued = { id: 'claimed', status: 'ISSUED', verificationCode: 'CLAIM-PREVIEW', certificateNumber: 'ETRA-2026-CLAIM', course: { title: ready.courseTitle } }

test('student confirms previewed name explicitly, validates input, submits once and sees source generated certificate', async ({ context, page }, info) => {
  await signIn(context, 'STUDENT')
  let claimed = false
  const calls = await mockApi(context, async call => {
    if (call.path === '/certificates/eligibility') return claimed ? [{ ...ready, status: 'ISSUED' }] : [ready, { ...ready, enrollmentId: 'blocked', courseTitle: 'معسكر قيد الإنجاز', status: 'BLOCKED', reasons: [{ code: 'PROJECT', message: 'بانتظار اجتياز المشروع النهائي' }] }]
    if (call.path === '/certificates/mine') return claimed ? [issued] : []
    if (call.path === '/certificates/claim') { await new Promise(resolve => setTimeout(resolve, 250)); claimed = true; return issued }
    return undefined
  })
  const html = renderCertificateHtml({ studentName: 'خالد عبدالعزيز الأحمدي', courseTitle: ready.courseTitle, certificateNumber: issued.certificateNumber, verificationCode: issued.verificationCode, issuedAt: new Date('2026-10-03T12:00:00Z'), trainingHours: 25, projectCompleted: true, verifyUrl: 'https://etra.sa/verify/CLAIM-PREVIEW', status: 'ISSUED' }, true)
  await context.route('**/certificates/document/CLAIM-PREVIEW?embed=1', route => route.fulfill({ contentType: 'text/html', body: html }))
  await page.goto('/student/certificates')
  await expect(page.getByText('بانتظار اجتياز المشروع النهائي')).toBeVisible()
  await page.getByRole('button', { name: 'إصدار الشهادة', exact: true }).click()
  const name = page.getByLabel('الاسم كما سيظهر على الشهادة')
  await expect(name).toHaveValue('طالبة التجربة')
  const checkbox = page.getByRole('checkbox')
  await expect(checkbox).not.toBeChecked()
  const submit = page.getByRole('button', { name: 'تأكيد الاسم وإصدار الشهادة' })
  await expect(submit).toBeDisabled()
  await name.fill('123')
  await checkbox.check()
  await submit.click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('أدخل اسماً صحيحاً')
  expect(calls.filter(call => call.path === '/certificates/claim')).toHaveLength(0)
  await name.fill('  خالد   عبدالعزيز الأحمدي  ')
  await expect(checkbox).not.toBeChecked()
  await checkbox.check()
  await expect(submit).toBeEnabled()
  const output = process.env.CERTIFICATE_PLATFORM_SHOTS
  if (output) { mkdirSync(output, { recursive: true }); await page.screenshot({ path: join(output, info.project.name === 'desktop' ? 'name-confirmation.png' : 'name-confirmation-mobile.png'), fullPage: true }) }
  await submit.evaluate(element => { (element as HTMLButtonElement).click(); (element as HTMLButtonElement).click() })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.frameLocator('iframe').getByText('خالد عبدالعزيز الأحمدي', { exact: true })).toBeVisible()
  expect(calls.filter(call => call.path === '/certificates/claim')).toHaveLength(1)
  expect(calls.find(call => call.path === '/certificates/claim')?.body).toEqual({ enrollmentId: ready.enrollmentId, studentName: 'خالد عبدالعزيز الأحمدي', confirmed: true })
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('etra-user')!).fullName)).toBe('طالبة التجربة')
  await expectNoHorizontalOverflow(page)
  if (output) await page.screenshot({ path: join(output, info.project.name === 'desktop' ? 'student-platform.png' : 'student-platform-mobile.png'), fullPage: true })
})

test('rejected claim retains entered name and confirmation for retry', async ({ context, page }) => {
  await signIn(context, 'STUDENT')
  let blocked = false
  await mockApi(context, call => call.path === '/certificates/eligibility' ? [{ ...ready, status: blocked ? 'BLOCKED' : 'READY', reasons: blocked ? [{ code: 'PROJECT', message: 'المشروع يحتاج مراجعة جديدة' }] : [] }] : undefined)
  await context.route('**/api/certificates/claim', route => { blocked = true; return route.fulfill({ status: 409, json: { success: false, error: { message: 'تغيّرت متطلبات الشهادة، راجع المشروع' } } }) })
  await page.goto('/student/certificates')
  await page.getByRole('button', { name: 'إصدار الشهادة', exact: true }).click()
  await page.getByLabel('الاسم كما سيظهر على الشهادة').fill('خالد الأحمدي')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'تأكيد الاسم وإصدار الشهادة' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
  await expect(page.getByLabel('الاسم كما سيظهر على الشهادة')).toHaveValue('خالد الأحمدي')
  await expect(page.getByRole('checkbox')).toBeChecked()
  await expect(page.getByRole('button', { name: 'تأكيد الاسم وإصدار الشهادة' })).toBeEnabled()
  await expect(page.getByText('المشروع يحتاج مراجعة جديدة')).toBeAttached()
})

test('manual PDF delivery reports pending name confirmation', async ({ context, page }) => {
  await signIn(context, 'ADMIN')
  const courseId = '11111111-1111-4111-8111-111111111111'
  await mockApi(context, call => {
    if (call.path === `/certificates/admin/templates/${courseId}`) return null
    if (call.path === `/courses/bootcamps/${courseId}/participants`) return [{ enrollmentId: ready.enrollmentId, attendanceRate: 100, hasPaid: true, student: { fullName: 'خالد الأحمدي', email: 'khaled@example.test' } }]
    if (call.path === '/certificates/admin/attach' || call.path === '/certificates/admin/issue') return { certificate: null, pendingName: true, alreadyIssued: false, emailed: false }
    return undefined
  })
  await page.goto(`/admin/bootcamps/${courseId}/certificate-template`)
  await page.getByRole('button', { name: 'إصدار الشهادة يدوياً' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'انتظار تأكيد اسم الطالب' })).toBeVisible()
  await page.getByRole('combobox', { name: 'الطالب', exact: true }).selectOption(ready.enrollmentId)
  await page.getByLabel('ملف الشهادة', { exact: true }).setInputFiles({ name: 'certificate.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nfixture') })
  await page.getByRole('button', { name: 'إرفاق الشهادة للطالب', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'انتظار تأكيد اسم الطالب' })).toBeVisible()
})

test('certificate ready event refreshes eligibility before any document is issued', async ({ context, page }) => {
  await signIn(context, 'STUDENT')
  let isReady = false
  let notify: (() => void) | undefined
  await page.routeWebSocket(/\/socket\.io\//, ws => {
    ws.onMessage(message => { if (String(message).startsWith('40')) ws.send('40{"sid":"eligibility-fixture"}') })
    ws.send('0{"sid":"eligibility-engine","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}')
    notify = () => ws.send('42["certificate:ready",{}]')
  })
  await mockApi(context, call => call.path === '/certificates/eligibility' ? [{ ...ready, status: isReady ? 'READY' : 'BLOCKED', reasons: isReady ? [] : [{ code: 'PROJECT', message: 'بانتظار اجتياز المشروع النهائي' }] }] : undefined)
  await page.goto('/student/certificates')
  await expect(page.getByText('بانتظار اجتياز المشروع النهائي')).toBeVisible()
  await expect.poll(() => !!notify).toBe(true)
  isReady = true
  notify!()
  await expect(page.getByRole('button', { name: 'إصدار الشهادة', exact: true })).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('mentor must choose an explicit project decision and submits pass or revision', async ({ context, page }) => {
  await signIn(context, 'MENTOR')
  const calls = await mockApi(context, call => {
    if (call.path === '/assignments/submissions/pending') return { items: [{ id: 'project-1', status: 'SUBMITTED', content: 'رابط المشروع', assignment: { title: 'المشروع النهائي', kind: 'PROJECT', maxScore: 100 }, student: { fullName: 'خالد الأحمدي' } }], total: 1, page: 1, pageSize: 20, totalPages: 1 }
    return undefined
  })
  await page.goto('/mentor/assignments')
  await page.getByRole('button', { name: 'فتح التقييم' }).click()
  await page.getByLabel('الدرجة من ١٠٠').fill('95')
  await page.getByRole('button', { name: 'حفظ التقييم' }).click()
  await expect(page.getByText('اختر اجتاز أو يحتاج تعديل للمشروع.')).toBeVisible()
  expect(calls.filter(call => call.path.endsWith('/review'))).toHaveLength(0)
  await page.getByLabel('قرار اجتياز المشروع').selectOption('passed')
  await page.getByRole('button', { name: 'حفظ التقييم' }).click()
  await expect.poll(() => calls.filter(call => call.path.endsWith('/review')).length).toBe(1)
  expect(calls.find(call => call.path.endsWith('/review'))?.body).toMatchObject({ certificatePassed: true, status: 'GRADED' })
  await page.getByRole('button', { name: 'فتح التقييم' }).click()
  await page.getByLabel('الدرجة من ١٠٠').fill('45')
  await page.getByLabel('قرار اجتياز المشروع').selectOption('revision')
  await page.getByRole('button', { name: 'حفظ التقييم' }).click()
  await expect.poll(() => calls.filter(call => call.path.endsWith('/review')).length).toBe(2)
  expect(calls.filter(call => call.path.endsWith('/review'))[1]?.body).toMatchObject({ certificatePassed: false, status: 'GRADED' })
})
