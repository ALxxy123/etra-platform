import { expect, test, type Page } from '@playwright/test'
import { bootcampFixture, collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn, waitForCall } from './fixtures'

/*
 * استبيان ختام المعسكر: الخطوة الأولى قبل تأكيد الاسم واستلام الشهادة.
 *
 * `FEEDBACK_SHOTS=<dir>` يحفظ لقطات للمراجعة البصرية.
 */

const ENROLLMENT = '22222222-2222-4222-8222-222222222222'

function readyRow(feedbackSubmitted: boolean) {
  return {
    enrollmentId: ENROLLMENT,
    courseId: '11111111-1111-4111-8111-111111111111',
    courseTitle: 'معسكر تحليل البيانات',
    status: 'READY',
    reasons: [],
    confirmedName: null,
    feedbackRequired: true,
    feedbackSubmitted,
  }
}

async function shot(page: Page, name: string) {
  const dir = process.env.FEEDBACK_SHOTS
  if (!dir) return
  await page.waitForTimeout(150)
  await page.screenshot({ path: `${dir}/${name}-${test.info().project.name}.png`, fullPage: false })
}

test('الطالب يجيب عن الاستبيان ثم يؤكد اسمه ويستلم الشهادة', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'STUDENT')
  let submitted = false
  let issued = false
  const calls = await mockApi(context, (call) => {
    if (call.path === '/certificates/eligibility') return issued ? [] : [readyRow(submitted)]
    if (call.path === '/certificates/feedback' && call.method === 'POST') {
      submitted = true
      return { submitted: true, submittedAt: '2026-11-05T10:00:00.000Z' }
    }
    if (call.path === '/certificates/claim' && call.method === 'POST') {
      issued = true
      return { id: 'cert-1' }
    }
    return undefined
  })

  await page.goto('/student/certificates')
  await expect(page.getByText('أجب عن استبيان قصير لختام المعسكر')).toBeVisible()
  await page.getByRole('button', { name: 'استلام الشهادة' }).click()

  const dialog = page.getByRole('dialog', { name: 'استبيان ختام المعسكر' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('الخطوة ١ من ٢')).toBeVisible()
  await shot(page, 'feedback-empty')

  // الإرسال الفارغ يُرفض في المتصفح ولا يصل الخادم.
  await dialog.getByRole('button', { name: 'إرسال والمتابعة لاستلام الشهادة' }).click()
  await expect(dialog.getByText('اختر تقييماً من ١ إلى ٥ نجوم')).toBeVisible()
  await expect(dialog.getByText('أجب عن سؤال الصعوبات')).toBeVisible()
  await expect(dialog.getByText('اختر مدى إسهام المعسكر في مهاراتك')).toBeVisible()
  expect(calls.some((call) => call.path === '/certificates/feedback')).toBe(false)
  await shot(page, 'feedback-errors')

  // النجمة الرابعة كما ينقرها الطالب، والراديو المقابل يصير مختاراً.
  await dialog.locator('.bootcamp-feedback__star').nth(3).click()
  await expect(dialog.getByRole('radio', { name: /٤ من ٥/ })).toBeChecked()
  await expect(dialog.locator('.bootcamp-feedback__star.is-on')).toHaveCount(4)

  // «نعم» تُظهر حقل التوضيح وتجعله إلزامياً.
  await dialog.locator('.bootcamp-feedback__choice', { hasText: /^نعم$/ }).click()
  await dialog.locator('.bootcamp-feedback__choice', { hasText: 'إلى حدٍّ ما' }).click()
  await expect(dialog.getByRole('radio', { name: 'إلى حدٍّ ما' })).toBeChecked()
  await dialog.getByRole('button', { name: 'إرسال والمتابعة لاستلام الشهادة' }).click()
  await expect(dialog.getByText('وضّح الصعوبات التي واجهتك باختصار')).toBeVisible()
  await dialog.getByLabel('نرجو توضيحها باختصار').fill('  انقطع البث   في الجلسة الثالثة ')
  await dialog.getByLabel(/أبرز اقتراحاتك لتطوير المعسكر/).fill('جلسات مراجعة أسبوعية')
  await dialog.getByLabel(/هل عندك أي اقتراحات لإترا/).fill('تطبيق جوال')
  await expectNoHorizontalOverflow(page)
  await shot(page, 'feedback-filled')
  await dialog.getByRole('button', { name: 'إرسال والمتابعة لاستلام الشهادة' }).click()

  const feedback = await waitForCall(calls, 'POST', '/certificates/feedback')
  expect(feedback.body).toEqual({
    enrollmentId: ENROLLMENT,
    overallRating: 4,
    hadIssues: true,
    issuesDetails: 'انقطع البث في الجلسة الثالثة',
    improvementSuggestions: 'جلسات مراجعة أسبوعية',
    skillsImpact: 'PARTIALLY',
    etraSuggestions: 'تطبيق جوال',
    publicReview: null,
    publishConsent: false,
  })

  const nameStep = page.getByRole('dialog', { name: 'تأكيد الاسم على الشهادة' })
  await expect(nameStep.getByText('شكراً لمشاركتك رأيك!')).toBeVisible()
  await shot(page, 'feedback-name-step')
  await nameStep.getByLabel('الاسم كما سيظهر على الشهادة').fill('سارة أحمد')
  await nameStep.getByText('أؤكد صحة الاسم').click()
  await nameStep.getByRole('button', { name: 'تأكيد الاسم وإصدار الشهادة' }).click()

  const claim = await waitForCall(calls, 'POST', '/certificates/claim')
  expect(claim.body).toEqual({ enrollmentId: ENROLLMENT, studentName: 'سارة أحمد', confirmed: true })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('من أرسل الاستبيان سابقاً يذهب مباشرة لتأكيد الاسم', async ({ context, page }) => {
  await signIn(context, 'STUDENT')
  await mockApi(context, (call) => (call.path === '/certificates/eligibility' ? [readyRow(true)] : undefined))
  await page.goto('/student/certificates')
  await page.getByRole('button', { name: 'إصدار الشهادة' }).click()
  const dialog = page.getByRole('dialog', { name: 'تأكيد الاسم على الشهادة' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('الخطوة ١ من ٢')).toHaveCount(0)
})

test('الأدمن يرى ملخّص الآراء وكل رد', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'ADMIN')
  await mockApi(context, (call) =>
    call.path === '/certificates/admin/feedback'
      ? {
          summary: { count: 2, averageRating: 4.5, ratingDistribution: [0, 0, 0, 1, 1], issuesCount: 1, skillsImpact: { FULLY: 1, PARTIALLY: 1, NOT_REALLY: 0 } },
          responses: [
            { id: 'f1', overallRating: 5, hadIssues: false, issuesDetails: null, improvementSuggestions: 'مشاريع أكثر', skillsImpact: 'FULLY', etraSuggestions: null, createdAt: '2026-11-05T10:00:00.000Z', course: { id: 'c1', title: 'معسكر تحليل البيانات' }, student: { fullName: 'سارة أحمد', email: 's@example.test' } },
            { id: 'f2', overallRating: 4, hadIssues: true, issuesDetails: 'انقطع البث', improvementSuggestions: null, skillsImpact: 'PARTIALLY', etraSuggestions: 'تطبيق جوال', createdAt: '2026-11-04T10:00:00.000Z', course: { id: 'c1', title: 'معسكر تحليل البيانات' }, student: { fullName: 'محمد علي', email: 'm@example.test' } },
          ],
        }
      : undefined,
  )
  await page.goto('/admin/bootcamp-feedback')
  await expect(page.getByRole('heading', { name: 'آراء المعسكرات' })).toBeVisible()
  await expect(page.getByText('٤٫٥ / ٥')).toBeVisible()
  await expect(page.getByText('انقطع البث')).toBeVisible()
  await expect(page.getByRole('option', { name: 'معسكر تحليل البيانات' })).toBeAttached()
  await page.getByLabel('من أبلغوا عن صعوبات فقط').check()
  await expect(page.getByText('سارة أحمد')).toHaveCount(0)
  await expect(page.getByText('محمد علي')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await shot(page, 'feedback-admin')
  expect(errors).toEqual([])
})

const REVIEW_TEXT = 'معسكر عملي غيّر طريقتي في بناء المشاريع، والمرشد كان يتابع كل أسبوع.'

function reviews(count: number) {
  const names = ['سارة', 'محمد', 'نورة', 'عبد الله', 'ريم', 'فهد']
  return Array.from({ length: count }, (_, index) => ({
    id: `review-${index}`,
    name: names[index % names.length],
    rating: index === 2 ? 4 : 5,
    text: index === 0 ? `${REVIEW_TEXT} ${'تفاصيل إضافية عن المشروع الختامي والجلسات الأسبوعية. '.repeat(6)}` : REVIEW_TEXT,
    writtenAt: '2026-11-08T10:00:00.000Z',
  }))
}

test('صفحة المعسكر تعرض آراء الخرّيجين المعتمدة مع رابط القسم', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  const camp = bootcampFixture({
    rating: { average: 4.8, count: 9, skillsFullyPercent: 89 },
    reviews: reviews(6),
    reviewsTotal: 6,
  })
  await mockApi(context, ({ path }) => (path === '/courses/bootcamps/web-bootcamp' ? camp : undefined))
  await page.goto('/bootcamps/web-bootcamp')

  const section = page.getByRole('region', { name: 'آراء الخرّيجين' })
  await expect(section).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'أقسام المعسكر' }).getByRole('link', { name: 'آراء الخرّيجين' })).toHaveAttribute('href', '#bootcamp-reviews-title')
  await expect(section.getByText('٤٫٨')).toBeVisible()
  await expect(section.locator('.bp-reviews__grid > li')).toHaveCount(4)
  await expect(section.getByText('عبد الله', { exact: true })).toBeVisible()
  await expect(section.getByRole('img', { name: '٤ من ٥ نجوم' })).toBeVisible()
  await expect(section.getByText('قالوا إن المعسكر بنى مهاراتهم العملية تماماً')).toBeVisible()
  await expect(section.getByText('خرّيج المعسكر').first()).toBeVisible()
  await page.locator('#bootcamp-reviews-title').evaluate((node) => node.scrollIntoView({ block: 'start' }))
  await shot(page, 'reviews-overview')
  // لقطة العنصر نفسه: لقطة الشاشة على الجوال قد تُلتقط أثناء التمرير الناعم.
  if (process.env.FEEDBACK_SHOTS)
    await section.locator('.bp-reviews__overview').screenshot({ path: `${process.env.FEEDBACK_SHOTS}/reviews-summary-${test.info().project.name}.png` })

  const more = section.getByRole('button', { name: 'اقرأ المزيد' })
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  await expect(section.getByRole('button', { name: 'عرض أقل' })).toHaveAttribute('aria-expanded', 'true')

  await section.getByRole('button', { name: 'عرض كل الآراء (٦)' }).click()
  await expect(section.locator('.bp-reviews__grid > li')).toHaveCount(6)
  await expectNoHorizontalOverflow(page)
  await section.locator('.bp-reviews__grid').evaluate((node) => node.scrollIntoView({ block: 'start' }))
  await shot(page, 'reviews-public')
  expect(errors).toEqual([])
})

test('لا قسم آراء لمعسكر بلا آراء معتمدة', async ({ context, page }) => {
  await mockApi(context, ({ path }) => (path === '/courses/bootcamps/web-bootcamp' ? bootcampFixture({ reviews: [], reviewsTotal: 0 }) : undefined))
  await page.goto('/bootcamps/web-bootcamp')
  await expect(page.getByRole('heading', { name: 'معسكر تطوير الويب', level: 1 })).toBeVisible()
  await expect(page.getByRole('region', { name: 'آراء الخرّيجين' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'آراء الخرّيجين' })).toHaveCount(0)
})

test('الرأي العام في الاستبيان لا يُرسل بلا موافقة صريحة', async ({ context, page }) => {
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, (call) => {
    if (call.path === '/certificates/eligibility') return [readyRow(false)]
    if (call.path === '/certificates/feedback' && call.method === 'POST') return { submitted: true, submittedAt: '2026-11-05T10:00:00.000Z' }
    return undefined
  })
  await page.goto('/student/certificates')
  await page.getByRole('button', { name: 'استلام الشهادة' }).click()
  const dialog = page.getByRole('dialog', { name: 'استبيان ختام المعسكر' })
  await dialog.locator('.bootcamp-feedback__star').nth(4).click()
  // «لا» جواب لسؤالين (الصعوبات والمهارات): الأول هو سؤال الصعوبات.
  await dialog.locator('.bootcamp-feedback__choice', { hasText: /^لا$/ }).first().click()
  await dialog.locator('.bootcamp-feedback__choice', { hasText: 'نعم، تماماً' }).click()
  const consent = dialog.getByRole('checkbox', { name: /أوافق على نشر هذا الرأي/ })
  await expect(consent).toHaveCount(0)
  await dialog.getByLabel(/شارك تجربتك مع من يفكّر في الانضمام/).fill(REVIEW_TEXT)
  await expect(consent).not.toBeChecked()

  await dialog.getByRole('button', { name: 'إرسال والمتابعة لاستلام الشهادة' }).click()
  await expect(dialog.getByText('وافق على نشر رأيك باسمك الأول، أو اترك الحقل فارغاً')).toBeVisible()
  expect(calls.some((call) => call.path === '/certificates/feedback')).toBe(false)

  await consent.check()
  await expectNoHorizontalOverflow(page)
  await shot(page, 'reviews-survey')
  await dialog.getByRole('button', { name: 'إرسال والمتابعة لاستلام الشهادة' }).click()
  const sent = await waitForCall(calls, 'POST', '/certificates/feedback')
  expect(sent.body).toMatchObject({ publicReview: REVIEW_TEXT, publishConsent: true })
})

test('الخرّيج يكتب رأيه من صفحة الشهادات ويرى حالته', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, (call) => {
    if (call.path === '/certificates/reviews/mine') return [
      { enrollmentId: ENROLLMENT, courseTitle: 'معسكر تحليل البيانات', courseSlug: 'data', overallRating: 5, text: null, status: null },
      { enrollmentId: '33333333-3333-4333-8333-333333333333', courseTitle: 'معسكر الشبكات', courseSlug: 'net', overallRating: 4, text: 'رأي منشور سابقاً عن معسكر الشبكات وتجربته.', status: 'APPROVED' },
    ]
    if (call.path === `/certificates/reviews/${ENROLLMENT}` && call.method === 'PUT') return { text: REVIEW_TEXT, status: 'PENDING' }
    return undefined
  })
  await page.goto('/student/certificates')
  const section = page.getByRole('region', { name: 'رأيك في المعسكرات' })
  await expect(section.getByText('منشور', { exact: true })).toBeVisible()
  await expect(section.getByRole('link', { name: 'شاهده في الصفحة' })).toHaveAttribute('href', '/bootcamps/net#bootcamp-reviews-title')

  await section.getByRole('button', { name: 'اكتب رأيك' }).click()
  const dialog = page.getByRole('dialog', { name: 'اكتب رأيك في المعسكر' })
  await dialog.getByLabel('تجربتك في معسكر تحليل البيانات').fill('قصير')
  await dialog.getByRole('button', { name: 'إرسال للمراجعة' }).click()
  await expect(dialog.getByText(/حرفاً على الأقل/)).toBeVisible()
  await expect(dialog.getByText('وافق على نشر رأيك باسمك الأول')).toBeVisible()

  await dialog.getByLabel('تجربتك في معسكر تحليل البيانات').fill(REVIEW_TEXT)
  await dialog.getByRole('checkbox', { name: /أوافق على نشر هذا الرأي/ }).check()
  await shot(page, 'reviews-student')
  await dialog.getByRole('button', { name: 'إرسال للمراجعة' }).click()
  const saved = await waitForCall(calls, 'PUT', `/certificates/reviews/${ENROLLMENT}`)
  expect(saved.body).toEqual({ text: REVIEW_TEXT, consent: true })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(section.getByText('بانتظار المراجعة')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('الأدمن يعتمد رأياً للنشر بالنص الذي رآه', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await signIn(context, 'ADMIN')
  const pending = { id: 'f9', overallRating: 5, hadIssues: false, issuesDetails: null, improvementSuggestions: 'ملاحظة خاصة للفريق', skillsImpact: 'FULLY', etraSuggestions: null, createdAt: '2026-11-05T10:00:00.000Z', publicReview: REVIEW_TEXT, publicReviewStatus: 'PENDING', course: { id: 'c1', title: 'معسكر تحليل البيانات' }, student: { fullName: 'سارة أحمد', email: 's@example.test' } }
  const calls = await mockApi(context, (call) => {
    if (call.path === '/certificates/admin/feedback') return {
      summary: { count: 1, averageRating: 5, ratingDistribution: [0, 0, 0, 0, 1], issuesCount: 0, skillsImpact: { FULLY: 1, PARTIALLY: 0, NOT_REALLY: 0 } },
      pendingReviews: 1,
      responses: [pending],
    }
    if (call.path === '/certificates/admin/feedback/f9/review' && call.method === 'PATCH') return { id: 'f9', status: 'APPROVED' }
    return undefined
  })
  await page.goto('/admin/bootcamp-feedback')
  await expect(page.getByRole('status').filter({ hasText: 'بانتظار اعتمادك' })).toBeVisible()
  await page.getByRole('button', { name: 'راجعها الآن' }).click()
  await expect.poll(() => calls.some((call) => call.request.url().includes('review=PENDING'))).toBe(true)

  const review = page.getByRole('region', { name: 'رأي النشر من سارة أحمد' })
  await expect(review.getByText(REVIEW_TEXT)).toBeVisible()
  await expect(review.getByText('بانتظار الاعتماد')).toBeVisible()
  await shot(page, 'reviews-admin')
  await review.getByRole('button', { name: 'اعتماد ونشر' }).click()
  const decision = await waitForCall(calls, 'PATCH', '/certificates/admin/feedback/f9/review')
  expect(decision.body).toEqual({ decision: 'APPROVED', reviewedText: REVIEW_TEXT })
  await expect(review.getByText('منشور', { exact: true })).toBeVisible()
  await expect(review.getByRole('button', { name: 'إلغاء النشر' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})
