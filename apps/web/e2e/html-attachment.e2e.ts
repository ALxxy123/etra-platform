import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { buildHtmlDirectives, collectInlineHashes, serializeCsp } from '../../api/src/config/security-headers'
import { runtimeCsp } from '../../../packages/guidance-labs/src/runtime-policy'
import { COURSE_ID, expectNoHorizontalOverflow, mockApi, signIn, waitForCall } from './fixtures'

const fileName = 'مقدمة الدرس.htm'
const uploadUrl = 'https://storage.example.test/lesson-html-upload'
const fileUrl = 'https://files.etra.sa/lesson-html/2026-11-20/introduction.txt'
const externalImage = 'https://assets.example.test/preview-image.png'
const html = `<!doctype html><html lang="ar" dir="rtl"><head>
  <style>h1 { color: rgb(64, 32, 128) }</style>
  </head><body>
  <h1>دليل المعسكر</h1>
  <a href="https://example.test">مرجع</a>
  <img src="${externalImage}" alt="صورة خارجية">
  <section id="slide" hidden></section>
  <script>
    const slide = document.getElementById('slide')
    slide.textContent = 'الشريحة الأولى'
    slide.hidden = false
  </script>
  </body></html>`
const attachment = { id: 'html-resource', title: fileName, fileType: 'html', fileUrl }
const pdf = { id: 'pdf-resource', title: 'ملخص PDF', fileType: 'pdf', fileUrl: 'https://files.etra.sa/summary.pdf' }

// The opaque-origin runner loading its bootstrap from 127.0.0.1 trips Chrome's
// Local Network Access check (null origin -> loopback). On etra.sa both are public.
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } })

test.beforeEach(async ({ page, baseURL }) => {
  const directives = buildHtmlDirectives(
    { NODE_ENV: 'production', WEB_ORIGIN: baseURL, R2_ENDPOINT: new URL(uploadUrl).origin },
    collectInlineHashes(resolve('apps/web/out')),
  )
  delete directives['upgrade-insecure-requests']
  await page.route(url => url.origin === baseURL && /^\/(mentor|student)\//.test(url.pathname), async route => {
    if (!route.request().isNavigationRequest()) return route.fallback()
    const response = await route.fetch()
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'Content-Security-Policy': serializeCsp(directives) },
    })
  })
  // Production serves the runner with its own policy (labRuntimeAssets).
  await page.route(url => url.origin === baseURL && url.pathname === '/labs/runner.html', async route => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'Content-Security-Policy': runtimeCsp(new URL(baseURL!).origin) },
    })
  })
})

function course(resources: object[]) {
  return {
    id: COURSE_ID,
    title: 'معسكر الاختبار',
    modules: [{ id: 'module', title: 'الوحدة الأولى', lessons: [{
      id: 'lesson-html', title: 'الدرس الأول', type: 'TEXT', durationSeconds: 0,
      order: 0, resources, quizzes: [], content: 'مقدمة المعسكر',
    }] }],
  }
}

async function expectPreview(page: Page, dialog = true) {
  const iframe = page.locator('.html-attachment-frame')
  const content = iframe.contentFrame()
  await expect(iframe).toHaveAttribute('sandbox', 'allow-scripts')
  await expect(iframe).toHaveAttribute('src', '/labs/runner.html')
  const heading = content.getByRole('heading', { name: 'دليل المعسكر' })
  await expect(heading).toBeVisible()
  await expect(heading).toHaveCSS('color', 'rgb(64, 32, 128)')
  await expect(content.locator('html')).toHaveAttribute('dir', 'rtl')
  // Slide decks reveal their content from script; it must run in the runner.
  await expect(content.getByText('الشريحة الأولى')).toBeVisible()
  // The runner is opaque-origin: the file cannot read the LMS session.
  expect(await content.locator('body').evaluate(() => {
    try { return document.cookie } catch { return 'blocked' }
  })).toBe('blocked')
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: dialog ? 'إغلاق' : 'إغلاق المعاينة', exact: true }).click()
  await expect(iframe).toHaveCount(0)
}

test('يرفع المرشد HTML ويعاينه قبل الإضافة ثم يحفظه كمرفق للدرس', async ({ page, context }) => {
  await signIn(context, 'MENTOR')
  const resources: object[] = []
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === '/courses/admin') return { items: [{ id: COURSE_ID, title: 'معسكر الاختبار' }], total: 1 }
    if (path === `/courses/${COURSE_ID}/structure`) return course(resources)
    if (path === '/storage/file/upload') return { uploadUrl, publicUrl: fileUrl, contentType: 'application/octet-stream' }
    if (method === 'POST' && path === '/content/resources') {
      resources.push(attachment)
      return attachment
    }
  })
  let uploaded: { type?: string; bytes: Buffer | null } | undefined
  await context.route(uploadUrl, (route) => {
    const request = route.request()
    if (request.method() === 'PUT') uploaded = { type: request.headers()['content-type'], bytes: request.postDataBuffer() }
    return route.fulfill({
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'PUT',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    })
  })
  let imageRequests = 0
  await context.route(externalImage, (route) => { imageRequests += 1; return route.abort() })

  await page.goto('/mentor/content')
  await page.getByRole('button', { name: /^الدرس الأول/ }).click()
  const fileInput = page.getByLabel('اختر ملفاً من جهازك')
  await fileInput.setInputFiles({ name: 'غير صالح.html', mimeType: 'text/html', buffer: Buffer.from('plain text') })
  await expect(page.getByRole('alert').filter({ hasText: 'اختر ملف HTML صالحًا' })).toBeVisible()
  expect(calls.some(({ path }) => path === '/storage/file/upload')).toBe(false)
  await fileInput.setInputFiles({ name: fileName, mimeType: 'text/html', buffer: Buffer.from(html) })
  const ticket = await waitForCall(calls, 'POST', '/storage/file/upload')
  expect(ticket.body).toEqual({ fileName, contentType: 'text/html', fileSize: Buffer.byteLength(html) })
  await page.getByRole('button', { name: 'معاينة HTML' }).click()
  expect(uploaded).toEqual({ type: 'application/octet-stream', bytes: Buffer.from(html) })
  await expectPreview(page)
  expect(imageRequests).toBe(0)
  await page.getByRole('button', { name: 'إضافة مرفق' }).click()
  const add = await waitForCall(calls, 'POST', '/content/resources')
  expect(add.body).toEqual({ lessonId: 'lesson-html', title: fileName, fileUrl, fileType: 'html' })
  await expect(page.locator('.mentor-resource-list')).toContainText(fileName)
})

test('يقرأ الطالب مرفق HTML داخل صفحة الدرس', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  await mockApi(context, ({ path }) => {
    if (path === `/courses/${COURSE_ID}/structure`) return course([attachment, pdf])
    if (path === `/enrollments/${COURSE_ID}/progress`) return { progressPercent: 0, lessonProgress: [] }
  })
  await context.route(fileUrl, (route) => route.fulfill({
    contentType: 'application/octet-stream', body: html, headers: { 'Access-Control-Allow-Origin': '*' },
  }))
  await page.goto(`/student/courses/${COURSE_ID}/lessons/lesson-html`)
  await expect(page.getByRole('link', { name: pdf.title })).toHaveAttribute('href', pdf.fileUrl)
  await page.getByRole('button', { name: 'معاينة HTML' }).click()
  await expectPreview(page)
})

test('يعاين المرشد HTML ويضيفه إلى ملفات مسودة مسار الإرشاد', async ({ page, context }) => {
  await signIn(context, 'MENTOR')
  const versionId = 'draft-version'
  const assetsPath = `/guidance/content-versions/${versionId}/assets`
  const asset = {
    id: 'protected-html', fileName: 'مقدمة الدرس.html', contentType: 'text/html',
    sizeBytes: Buffer.byteLength(html), visibility: 'LEARNER', milestoneKey: null,
  }
  const assets: object[] = []
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === `/guidance/mentor/content/versions/${versionId}`) return {
      id: versionId, trackId: 'track', version: 2, status: 'DRAFT', editable: true, reviewIssues: [],
      content: { requirements: [], levels: [], skills: [], prerequisites: [], rubrics: [], milestones: [] },
    }
    if (path === assetsPath) {
      if (method === 'POST') { assets.push(asset); return asset }
      return assets
    }
  })
  await context.route(`**/api/guidance/content-assets/${asset.id}`, route => route.fulfill({
    contentType: 'application/octet-stream', body: html,
  }))

  await page.goto(`/mentor/guidance/content/versions/${versionId}`)
  await page.getByLabel('ملف المحتوى', { exact: true }).setInputFiles({ name: fileName, mimeType: 'text/html', buffer: Buffer.from(html) })
  await page.getByRole('button', { name: 'معاينة HTML' }).click()
  await expectPreview(page)
  await page.getByRole('button', { name: 'رفع الملف إلى المسودة' }).click()
  const upload = await waitForCall(calls, 'POST', assetsPath)
  expect(upload.request.headers()['content-type']).toContain('multipart/form-data; boundary=')
  expect(upload.body).toContain('دليل المعسكر')
  await expect(page.getByRole('listitem').filter({ hasText: asset.fileName })).toBeVisible()
  await page.getByRole('button', { name: 'معاينة HTML' }).click()
  await expectPreview(page, false)
})
