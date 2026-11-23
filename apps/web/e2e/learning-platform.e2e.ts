import { expect, test } from '@playwright/test'
import { bootcampFixture, COURSE_ID, expectNoHorizontalOverflow, mockApi, signIn } from './fixtures'

test('الطالب ينضم إلى قائمة الانتظار ويلغي التنبيه', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  let status = 'off'
  await mockApi(context, ({ path, method }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture({ enrollmentOpen: false, closedReason: 'SOLD_OUT', seatsLeft: 0 })
    if (path === `/courses/bootcamps/${COURSE_ID}/waitlist`) {
      if (method === 'PUT') status = 'waiting'
      if (method === 'DELETE') status = 'off'
      return { status }
    }
    return undefined
  })
  await page.goto('/bootcamps/web-bootcamp')
  const waitlist = page.locator('#bootcamp-waitlist')
  await waitlist.getByRole('button', { name: 'نبّهني عند فتح التسجيل' }).click()
  await expect(waitlist.getByRole('status')).toHaveText('أنت في قائمة الانتظار')
  await waitlist.getByRole('button', { name: 'ألغِ التنبيه' }).click()
  await expect(waitlist.getByRole('button', { name: 'نبّهني عند فتح التسجيل' })).toBeEnabled()
  await expectNoHorizontalOverflow(page)
})

test('نافذة LinkedIn تعرض بيانات الشهادة الصادرة ورابط النموذج فقط', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  await mockApi(context, ({ path }) => path === '/certificates/mine' ? [
    { id: 'issued', status: 'ISSUED', verificationCode: 'verify-test', certificateNumber: 'ETRA-001', issuedAt: '2026-10-01T09:00:00Z', course: { title: 'معسكر التطوير' } },
    { id: 'revoked', status: 'REVOKED', verificationCode: 'revoked', certificateNumber: 'ETRA-002', course: { title: 'معسكر سابق' } },
  ] : undefined)
  await page.goto('/student/certificates')
  const trigger = page.getByRole('button', { name: 'أضف إلى LinkedIn' })
  await expect(trigger).toHaveCount(1)
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: 'إضافة الشهادة إلى LinkedIn' })
  await expect(dialog.getByText('معسكر التطوير')).toBeVisible()
  await expect(dialog.getByText('ETRA-001')).toBeVisible()
  await expect(dialog.getByText(/\/verify\/verify-test$/)).toBeVisible()
  await expect(dialog.getByRole('link', { name: 'افتح نموذج LinkedIn' })).toHaveAttribute('href', 'https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME')
  await expectNoHorizontalOverflow(page)
  await dialog.getByRole('button', { name: 'إغلاق' }).click()
  await expect(trigger).toBeFocused()
})

test('حفظ علامة عند موضع الفيديو والقفز إليه وسؤال مساعد الدرس', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const lessonId = 'video-lesson'
  const notesPath = `/enrollments/lessons/${lessonId}/video-notes`
  let notes: Array<{ id: string; atSecond: number; body: string }> = []
  await mockApi(context, ({ path, method, body }) => {
    if (path === `/courses/${COURSE_ID}/structure`) return {
      id: COURSE_ID, title: 'معسكر التطوير',
      modules: [{ id: 'module', title: 'الوحدة', order: 0, lessons: [{
        id: lessonId, title: 'مقدمة الفيديو', type: 'VIDEO', order: 0, isPreview: false,
        videoUrl: 'https://example.test/lesson.mp4', durationSeconds: 1800, resources: [], quizzes: [],
      }] }],
    }
    if (path === `/enrollments/${COURSE_ID}/progress`) return { id: 'enroll', progressPercent: 0, status: 'ACTIVE', lessonProgress: [] }
    if (path === notesPath) {
      if (method === 'PUT') {
        const note = { id: 'note', ...(body as { atSecond: number; body: string }) }
        notes = [note]
        return note
      }
      return notes
    }
    if (path === `/lessons/${lessonId}/tutor`) return method === 'POST'
      ? { answer: 'نختبر الشرط قبل التكرار.', evidence: 'يُختبر الشرط قبل كل تكرار.' }
      : { enabled: true, hasMaterial: true }
    return undefined
  })
  const audio = Buffer.alloc(8044, 128)
  audio.write('RIFF', 0)
  audio.writeUInt32LE(8036, 4)
  audio.write('WAVEfmt ', 8)
  audio.writeUInt32LE(16, 16)
  audio.writeUInt16LE(1, 20)
  audio.writeUInt16LE(1, 22)
  audio.writeUInt32LE(8000, 24)
  audio.writeUInt32LE(8000, 28)
  audio.writeUInt16LE(1, 32)
  audio.writeUInt16LE(8, 34)
  audio.write('data', 36)
  audio.writeUInt32LE(8000, 40)
  await page.route('https://example.test/lesson.mp4', (route) => route.fulfill({ body: audio, contentType: 'audio/wav' }))
  await page.addInitScript(() => {
    Object.defineProperties(HTMLMediaElement.prototype, {
      readyState: { configurable: true, get: () => 4 },
      duration: { configurable: true, get: () => 1800 },
      currentTime: { configurable: true, writable: true, value: 75 },
    })
  })
  await page.goto(`/student/courses/${COURSE_ID}/lessons/${lessonId}`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'احفظ الموضع الحالي' }).click()
  await page.getByLabel(/ملاحظة عند/).fill('نقطة للمراجعة')
  await page.getByRole('button', { name: 'حفظ', exact: true }).click()
  await expect(page.getByText('نقطة للمراجعة')).toBeVisible()
  await page.locator('video').evaluate((video) => { (video as HTMLVideoElement).currentTime = 4 })
  await page.getByRole('button', { name: 'انتقل إلى 01:15' }).click()
  await expect.poll(() => page.locator('video').evaluate((video) => (video as HTMLVideoElement).currentTime)).toBe(75)
  await page.getByText('مساعد الدرس الذكي', { exact: true }).click()
  await page.getByLabel('سؤالك عن الدرس').fill('متى يختبر الشرط؟')
  await page.getByRole('button', { name: 'اسأل المساعد' }).click()
  await expect(page.getByText('يُختبر الشرط قبل كل تكرار.')).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('لوحة الصدارة اختيارية ويستطيع الطالب إخفاء ترتيبه', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  let optedIn = false
  await mockApi(context, ({ path, body }) => {
    if (path === '/learning-activity/leaderboard') {
      optedIn = (body as { optedIn: boolean }).optedIn
      return { optedIn }
    }
    if (path === '/learning-activity') return {
      current: 2, longest: 4, week: Array.from({ length: 7 }, (_, i) => ({ date: `2026-10-0${i + 1}`, active: i > 4 })),
      optedIn, myRank: optedIn ? 1 : null,
      leaders: optedIn ? [{ alias: 'متعلّم AA11', days: 2, rank: 1, mine: true }] : [],
    }
    return undefined
  })
  await page.goto('/student/learning-activity')
  await page.getByRole('button', { name: 'شارك باسم مستعار' }).click()
  await expect(page.getByText('أنت', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'أخفِ ترتيبي' }).click()
  await expect(page.getByText('لا توجد مشاركات نشطة في هذه الفترة.')).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('المعرض العام يعرض بيانات المشروع المنشورة ورابط عرضه', async ({ page, context }) => {
  await mockApi(context, ({ path }) => path === '/alumni-projects' ? {
    totalPages: 1,
    items: [{ id: 'published', title: 'مشروع إدارة المهام', summary: 'تطبيق لخريج إترا.', credit: 'متعلّم إترا', publicUrl: 'https://example.test/demo', course: { slug: 'web-bootcamp', title: 'معسكر تطوير الويب' } }],
  } : undefined)
  await page.goto('/alumni-projects')
  await expect(page.getByRole('heading', { name: 'معرض مشاريع الخريجين' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'مشروع إدارة المهام' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'افتح المشروع' })).toHaveAttribute('href', 'https://example.test/demo')
  await expectNoHorizontalOverflow(page)
})

test('صفحة قمع التحويل تعرض أعداد المراحل وتبدّل الفترة', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  await mockApi(context, ({ path, request }) => path === `/courses/bootcamps/admin/${COURSE_ID}/funnel` ? {
    status: 'ready', asOf: '2026-10-08T18:00:00Z',
    steps: [
      { event: 'course_viewed', count: new URL(request.url()).searchParams.get('days') === '7' ? 40 : 60 },
      { event: 'checkout_started', count: 20 }, { event: 'purchase_completed', count: 10 },
    ],
  } : undefined)
  await page.goto(`/admin/bootcamps/${COURSE_ID}/funnel`)
  const steps = page.getByRole('region', { name: 'مراحل التحويل' })
  await expect(steps.getByText('٦٠', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'آخر ٧ يومًا' }).click()
  await expect(steps.getByText('٤٠', { exact: true })).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('تطبيق الويب يسجل عامل الخدمة ويعرض بديلًا عند انقطاع الاتصال', async ({ page, context }) => {
  await mockApi(context, () => undefined)
  await page.goto('/install-app')
  await expect(page.getByRole('heading', { name: 'ثبّت تطبيق إترا' })).toBeVisible()
  await page.waitForFunction(() => Boolean(new URL(navigator.serviceWorker?.controller?.scriptURL ?? 'http://x/').pathname === '/sw.js'))
  await expectNoHorizontalOverflow(page)
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'أنت غير متصل بالإنترنت' })).toBeVisible()
})
