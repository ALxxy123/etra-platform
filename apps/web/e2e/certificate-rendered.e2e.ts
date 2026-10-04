// Declaration-only API shaper module must be included without emitting a runtime import.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="../../api/src/types/arabic-shaping.d.ts" />
import { expect, test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderCertificateHtml } from '../../api/src/modules/certificates/certificate-document'
import { renderCertificatePdf } from '../../api/src/modules/certificates/certificate-pdf'
import { buildHtmlDirectives, hashesFromHtml, serializeCsp } from '../../api/src/config/security-headers'
import { COURSE_ID, mockApi, signIn, expectNoHorizontalOverflow } from './fixtures'

test('platform displays the actual Arabic certificate artwork and complete content', async ({ context, page }, testInfo) => {
  await signIn(context, 'STUDENT')
  await context.addInitScript(() => {
    sessionStorage.setItem('etra-user', JSON.stringify({ id: 'student-fixture', fullName: 'خالد عبدالعزيز الأحمدي', email: 'khaled@example.test', role: 'STUDENT' }))
  })
  const certificate = { id: 'preview', status: 'ISSUED', verificationCode: 'PREVIEW-LOCAL', certificateNumber: 'ETRA-2026-PREVIEW', course: { title: 'البنية التحتية والشبكات الاحترافية' } }
  await mockApi(context, ({ path }) => path === '/certificates/mine' ? [certificate] : undefined)
  const html = renderCertificateHtml({ studentName: 'خالد عبدالعزيز الأحمدي', courseTitle: certificate.course.title, certificateNumber: certificate.certificateNumber, verificationCode: certificate.verificationCode, issuedAt: new Date('2026-10-03T12:00:00Z'), startsAt: new Date('2026-09-20T12:00:00Z'), endsAt: new Date('2026-10-01T12:00:00Z'), trainingHours: 25, projectCompleted: true, verifyUrl: 'https://etra.sa/verify/PREVIEW-LOCAL', status: 'ISSUED' }, true)
  await context.route('**/certificates/document/PREVIEW-LOCAL?embed=1', route => route.fulfill({ contentType: 'text/html', body: html }))
  if (testInfo.project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/student/certificates')
  const frame = page.frameLocator('iframe.student-certificate__document')
  await expect(frame.getByText('خالد عبدالعزيز الأحمدي', { exact: true })).toBeVisible()
  await expect(frame.getByText(certificate.course.title, { exact: true })).toBeVisible()
  await expect(frame.getByAltText('رمز QR للتحقق من الشهادة')).toBeVisible()
  await page.locator('iframe.student-certificate__document').evaluate(async (element) => {
    const doc = (element as HTMLIFrameElement).contentDocument
    await doc?.fonts.ready
    await Promise.all(Array.from(doc?.images ?? []).map(image => image.decode().catch(() => {})))
  })
  await expectNoHorizontalOverflow(page)
  const output = process.env.CERTIFICATE_PLATFORM_SHOTS
  if (output) {
    mkdirSync(output, { recursive: true })
    await page.screenshot({ path: join(output, testInfo.project.name === 'desktop' ? 'student-platform.png' : 'student-platform-mobile.png'), fullPage: true })
    await page.locator('.student-certificate').screenshot({ path: join(output, `student-certificate-${testInfo.project.name}.png`) })
  }
})

test('admin default PDF preview is allowed by production CSP', async ({ context, page }, testInfo) => {
  await signIn(context, 'ADMIN')
  const violations: string[] = []
  page.on('console', message => { if (/content security policy/i.test(message.text())) violations.push(message.text()) })
  await mockApi(context, ({ path }) => path === `/certificates/admin/templates/${COURSE_ID}` ? null : undefined)
  const pdf = await renderCertificatePdf({ studentName: 'خالد عبدالعزيز الأحمدي', courseTitle: 'البنية التحتية والشبكات الاحترافية', certificateNumber: 'ETRA-2026-PREVIEW', verificationCode: 'PREVIEW-LOCAL', issuedAt: new Date('2026-10-03T12:00:00Z'), trainingHours: 25, projectCompleted: true, verifyUrl: 'https://etra.sa/verify/PREVIEW-LOCAL', status: 'ISSUED' })
  await context.route(`**/certificates/admin/templates/${COURSE_ID}/default-preview`, route => route.fulfill({ contentType: 'application/pdf', body: Buffer.from(pdf) }))
  await page.route(`**/admin/bootcamps/${COURSE_ID}/certificate-template`, async route => {
    const response = await route.fetch()
    const body = await response.text()
    const policy = serializeCsp(buildHtmlDirectives({ NODE_ENV: 'production', WEB_ORIGIN: 'http://127.0.0.1:4173', API_PUBLIC_URL: 'http://localhost:4000/api' }, hashesFromHtml(body)))
    await route.fulfill({ response, body, headers: { ...response.headers(), 'content-security-policy': policy } })
  })
  if (testInfo.project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 1100 })
  await page.goto(`/admin/bootcamps/${COURSE_ID}/certificate-template`)
  await page.getByRole('button', { name: 'معاينة شهادة إترا الافتراضية' }).click()
  await expect(page.locator('iframe[title="معاينة PDF للشهادة"]')).toHaveAttribute('src', /^blob:/)
  await expect(page.getByRole('link', { name: 'تحميل المعاينة' })).toBeVisible()
  await page.waitForTimeout(500)
  expect(violations).toEqual([])
  await expectNoHorizontalOverflow(page)
  const output = process.env.CERTIFICATE_PLATFORM_SHOTS
  if (output && testInfo.project.name === 'desktop') await page.screenshot({ path: join(output, 'admin-platform-preview.png'), fullPage: true })
})
