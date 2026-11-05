import { expect, test } from '@playwright/test'
import { COURSE_ID, mockApi, signIn, expectNoHorizontalOverflow } from './fixtures'

test('issued certificate shows its real document and revoked certificate cannot open', async ({ context, page }) => {
  await signIn(context, 'STUDENT')
  await mockApi(context, ({ path }) => path === '/certificates/mine' ? [
    { id: 'issued', status: 'ISSUED', verificationCode: 'public-code', certificateNumber: 'ETRA-001', course: { title: 'معسكر البنية التحتية والشبكات الاحترافية' } },
    { id: 'revoked', status: 'REVOKED', verificationCode: 'revoked-code', certificateNumber: 'ETRA-002', course: { title: 'معسكر سابق' } },
  ] : undefined)
  await context.route('**/certificates/document/public-code?embed=1', route => route.fulfill({ contentType: 'text/html', body: '<html dir="rtl"><body><h1>شهادة إتمام معسكر</h1><p>طالبة التجربة</p></body></html>' }))
  await page.goto('/student/certificates')
  await expect(page.locator('iframe[title="شهادة معسكر البنية التحتية والشبكات الاحترافية"]')).toHaveAttribute('src', /public-code\?embed=1$/)
  await expect(page.locator('iframe')).toHaveCount(1)
  await expect(page.getByText('سُحبت هذه الشهادة')).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('admin attaches one PDF to selected enrollment and deletion does not restore stale template', async ({ context, page }) => {
  await signIn(context, 'ADMIN')
  let template: unknown = { backgroundUrl: 'https://example.test/certificate.png', backgroundKey: 'certificate-templates/example.png', width: 1440, height: 1080, fields: [{ key: 'studentName', x: 50, y: 40, width: 60, fontSize: 5, color: '#123456', align: 'center' }] }
  const calls = await mockApi(context, call => {
    if (call.path === `/certificates/admin/templates/${COURSE_ID}`) { if (call.method === 'DELETE') template = null; return template }
    if (call.path === `/courses/bootcamps/${COURSE_ID}/participants`) return [{ enrollmentId: 'enrollment-1', attendanceRate: 100, hasPaid: true, student: { fullName: 'خالد الأحمدي', email: 'khaled@example.test' } }]
    if (call.path === '/certificates/admin/attach') return { alreadyIssued: false, emailed: true }
    return undefined
  })
  await page.goto(`/admin/bootcamps/${COURSE_ID}/certificate-template`)
  await expect(page.getByRole('button', { name: 'حفظ القالب', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'حذف القالب', exact: true }).click()
  // التأكيد نافذة المنصة لا نافذة المتصفح: تُقرأ رسالتها ويُضغط زرّها.
  const confirm = page.getByRole('alertdialog', { name: 'تأكيد الإجراء' })
  await expect(confirm).toContainText('حذف قالب هذا المعسكر؟')
  await confirm.getByRole('button', { name: 'نعم، متابعة' }).click()
  await expect(page.getByText('قالب إترا الافتراضي فعّال لهذا المعسكر.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'حفظ القالب', exact: true })).toHaveCount(0)
  await page.getByRole('combobox', { name: 'الطالب', exact: true }).selectOption('enrollment-1')
  await page.getByLabel('ملف الشهادة', { exact: true }).setInputFiles({ name: 'certificate.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nfixture') })
  await page.getByRole('button', { name: 'إرفاق الشهادة للطالب', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'أُرفقت الشهادة' })).toBeVisible()
  const uploadCalls = calls.filter(call => call.path === '/certificates/admin/attach')
  expect(uploadCalls).toHaveLength(1)
  const uploadCall = uploadCalls[0]
  if (!uploadCall) throw new Error('Expected one certificate upload')
  expect(uploadCall.request.headers()['content-type']).toContain('multipart/form-data; boundary=')
  expect(uploadCall.body).toContain('enrollment-1')
  await expectNoHorizontalOverflow(page)
})

test('certificate appears automatically while the student keeps the page open', async ({ context, page }) => {
  await signIn(context, 'STUDENT')
  let issued = false
  await mockApi(context, ({ path }) => path === '/certificates/mine' && issued ? [{ id: 'new', status: 'ISSUED', verificationCode: 'ready-code', certificateNumber: 'ETRA-003', course: { title: 'معسكر التجربة' } }] : undefined)
  await context.route('**/certificates/document/ready-code?embed=1', route => route.fulfill({ contentType: 'text/html', body: '<html dir="rtl"><body>شهادة إتمام</body></html>' }))
  await page.clock.install()
  await page.goto('/student/certificates')
  await expect(page.getByText('لا توجد شهادات صادرة بعد')).toBeVisible()
  issued = true
  await page.clock.fastForward(30_001)
  await expect(page.locator('iframe[title="شهادة معسكر التجربة"]')).toBeVisible()
})

test('authenticated certificate ready event reveals the certificate immediately without polling', async ({ context, page }) => {
  await signIn(context, 'STUDENT')
  let issued = false
  let ready: (() => void) | undefined
  let handshake = ''
  await page.routeWebSocket(/\/socket\.io\//, ws => {
    ws.onMessage(message => {
      const packet = String(message)
      if (packet.startsWith('40')) { handshake = packet; ws.send('40{"sid":"certificate-fixture"}') }
    })
    ws.send('0{"sid":"certificate-engine-fixture","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}')
    ready = () => ws.send('42["certificate:ready",{"certificateNumber":"ETRA-004"}]')
  })
  await mockApi(context, ({ path }) => path === '/certificates/mine' && issued ? [{ id: 'instant', status: 'ISSUED', verificationCode: 'instant-code', certificateNumber: 'ETRA-004', course: { title: 'معسكر الإصدار الفوري' } }] : undefined)
  await context.route('**/certificates/document/instant-code?embed=1', route => route.fulfill({ contentType: 'text/html', body: '<html dir="rtl"><body>شهادة إتمام</body></html>' }))
  await page.goto('/student/certificates')
  await expect(page.getByText('لا توجد شهادات صادرة بعد')).toBeVisible()
  await expect.poll(() => handshake).toContain('browser-test-fixture')
  issued = true
  if (!ready) throw new Error('Certificate socket did not connect')
  ready()
  await expect(page.locator('iframe[title="شهادة معسكر الإصدار الفوري"]')).toBeVisible({ timeout: 5000 })
})
