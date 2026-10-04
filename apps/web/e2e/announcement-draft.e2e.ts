import { expect, test } from '@playwright/test'
import { mockApi, signIn } from './fixtures'

test('فشل حفظ المسودة يبقي المحرر والتعديل ثم يسمح بالخروج بعد نجاح الحفظ', async ({ context, page }) => {
  await signIn(context, 'ADMIN')
  let row = {
    id: 'draft-1', title: 'عنوان المسودة', body: 'محتوى المسودة', audience: 'ALL',
    isPublished: false, scheduledAt: null, publishedAt: null, expiresAt: null,
    imageUrls: [], notifyInApp: true, sendEmail: false, personalize: true,
    excludeEnrolled: true, ctaLabel: null, ctaUrl: null, emailSubject: null,
    preheader: null, featuredCourseId: null, lastTestSentAt: null,
    updatedAt: new Date().toISOString(), state: 'DRAFT', notifiedCount: 0,
    emailQueuedCount: 0, emailedCount: 0, emailFailedCount: 0,
  }
  await mockApi(context, ({ path, method, body }) => {
    if (path === '/announcements/admin') return [row]
    // بلا هذين يعود الافتراضي `[]` فتنهار الواجهة عند تنسيق أعداد المعاينة،
    // وتتوقف النتيجة على أيّ الطلبين يصل أولاً.
    if (path === '/announcements/admin/audience-preview') {
      return { recipients: 10, emailable: 8, optedOut: 1, unverified: 1, mailConfigured: true }
    }
    if (path === '/announcements/admin/draft-1' && method === 'GET') return row
    if (path === '/announcements/admin/draft-1' && method === 'PATCH') {
      row = { ...row, ...(body as object) }
      return row
    }
    if (path.endsWith('/preview-link')) return { token: 'preview', expiresAt: new Date(Date.now() + 60000).toISOString() }
    return undefined
  })
  let failSave = true
  await context.route('**/api/announcements/admin/draft-1', async route => {
    if (route.request().method() !== 'PATCH' || !failSave) return route.fallback()
    await route.fulfill({ status: 503, json: { message: 'تعذّر حفظ المسودّة.' } })
  })
  await page.goto('/admin/announcements')
  await page.getByRole('button', { name: 'تعديل', exact: true }).click()
  await page.getByLabel('العنوان', { exact: true }).fill('تعديل يجب ألا يضيع')
  await page.getByRole('button', { name: 'كل الإعلانات', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'تعذّر' })).toBeVisible()
  await expect(page.getByLabel('العنوان', { exact: true })).toHaveValue('تعديل يجب ألا يضيع')
  failSave = false
  await page.getByRole('button', { name: 'كل الإعلانات', exact: true }).click()
  await expect(page.getByRole('button', { name: 'إعلان جديد', exact: true })).toBeVisible()
  expect(row.title).toBe('تعديل يجب ألا يضيع')
})
