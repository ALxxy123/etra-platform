import { expect, test, type Page } from '@playwright/test'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn, waitForCall } from './fixtures'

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
  const calls = await mockApi(context, (call) =>
    call.path === '/certificates/admin/feedback'
      ? {
          // «معسكر قديم» ردوده أقدم من المعروضة: القائمة من الخادم تشمله.
          courses: [{ id: 'c0', title: 'معسكر قديم' }, { id: 'c1', title: 'معسكر تحليل البيانات' }],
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
  await expect(page.getByRole('option', { name: 'معسكر قديم' })).toBeAttached()
  // الترشيح يرسل المعسكر للخادم، والخيارات لا تختفي أثناءه.
  await page.getByLabel('المعسكر').selectOption('c0')
  await expect.poll(() => calls.some((call) => call.path === '/certificates/admin/feedback' && call.request.url().includes('courseId=c0'))).toBe(true)
  await expect(page.getByRole('option', { name: 'معسكر تحليل البيانات' })).toBeAttached()
  await page.getByLabel('المعسكر').selectOption('')
  await page.getByLabel('من أبلغوا عن صعوبات فقط').check()
  await expect(page.getByText('سارة أحمد')).toHaveCount(0)
  await expect(page.getByText('محمد علي')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await shot(page, 'feedback-admin')
  expect(errors).toEqual([])
})

test('إجابات الاستبيان تعود بعد إغلاق النافذة خطأً', async ({ context, page }) => {
  await signIn(context, 'STUDENT')
  await mockApi(context, (call) => (call.path === '/certificates/eligibility' ? [readyRow(false)] : undefined))
  await page.goto('/student/certificates')
  await page.getByRole('button', { name: 'استلام الشهادة' }).click()
  const dialog = page.getByRole('dialog', { name: 'استبيان ختام المعسكر' })
  await dialog.locator('.bootcamp-feedback__star').nth(4).click()
  const issues = dialog.locator('.bootcamp-feedback__question').nth(1)
  await issues.locator('.bootcamp-feedback__choice', { hasText: /^لا$/ }).click()
  await dialog.getByLabel(/هل عندك أي اقتراحات لإترا/).fill('مسودة لا تضيع')
  // إغلاقٌ غير مقصود (Esc أو نقرة خارج النافذة).
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: 'استلام الشهادة' }).click()
  await expect(dialog.getByText('أعدنا إجاباتك السابقة')).toBeVisible()
  await expect(dialog.getByRole('radio', { name: /٥ من ٥/ })).toBeChecked()
  await expect(issues.getByRole('radio', { name: 'لا' })).toBeChecked()
  await expect(dialog.getByLabel(/هل عندك أي اقتراحات لإترا/)).toHaveValue('مسودة لا تضيع')
})
