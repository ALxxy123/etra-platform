import { expect, test } from '@playwright/test'
import { bootcampFixture, COURSE_ID, expectNoHorizontalOverflow, mockApi, signIn } from './fixtures'

test('الترشيح يتبع الإجابات الحالية والمنهج يعرض البيانات الفعلية', async ({ page, context }) => {
  const camp = bootcampFixture()
  camp.course.level = 'BEGINNER'
  await mockApi(context, ({ path }) => {
    if (path === '/courses/bootcamps') return [camp]
    if (path === '/courses/bootcamps/web-bootcamp') return { ...camp, curriculum: [{ id: 'module', title: 'أساسيات الويب', lessons: [{ id: 'lesson', title: 'بناء الصفحة الأولى', durationSeconds: 600 }] }] }
    return undefined
  })
  await page.goto('/')
  await page.getByRole('link', { name: 'ساعدني أختار' }).click()
  const finder = page.locator('#programme-finder')
  await finder.getByLabel('١. ما الذي تريد تعلّمه؟').fill('تطوير الويب')
  await finder.getByRole('button', { name: 'اعرض ترشيحي' }).click()
  await expect(finder.getByRole('heading', { name: 'الأنسب لإجاباتك' })).toBeVisible()
  await finder.getByLabel('١. ما الذي تريد تعلّمه؟').fill('موضوع غير موجود')
  await expect(finder.getByRole('heading', { name: 'الأنسب لإجاباتك' })).toHaveCount(0)
  await finder.getByRole('button', { name: 'اعرض ترشيحي' }).click()
  await expect(finder.getByRole('heading', { name: 'لا يوجد تطابق متاح الآن' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.goto('/bootcamps/web-bootcamp')
  // الوحدة الأولى مفتوحة افتراضياً: الزائر يرى دروسها بلا نقرة، والنقر يطويها.
  await expect(page.getByText('أساسيات الويب', { exact: true })).toBeVisible()
  await expect(page.getByText('بناء الصفحة الأولى', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /افتح المعاينة|معاينة مجانية/ })).toHaveCount(0)
  const mobileAction = page.locator('.bootcamp-detail__mobile-bar')
  const support = page.getByRole('button', { name: 'فتح نافذة الدعم' })
  if (await mobileAction.isVisible() && await support.isVisible()) {
    const bar = await mobileAction.boundingBox()
    const chat = await support.boundingBox()
    expect(chat!.y + chat!.height).toBeLessThanOrEqual(bar!.y)
  }
  await expectNoHorizontalOverflow(page)
})

test('الزائر يفتح المعاينة المجانية حتى عندما تكون وحدتها مطوية', async ({ page, context }) => {
  const camp = bootcampFixture()
  const title = 'مقدمة في الذكاء الاصطناعي'
  const body = 'تعرّف على أساسيات وكلاء الذكاء الاصطناعي.'
  await mockApi(context, ({ path }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return {
      ...camp,
      curriculum: [
        { id: 'intro', title: 'الوحدة الأولى', lessons: [{ id: 'private', title: 'البدء', durationSeconds: 300 }] },
        { id: 'agents', title: 'وكلاء الذكاء الاصطناعي', lessons: [{ id: 'sample', title, durationSeconds: 1200, isPreview: true }] },
      ],
    }
    if (path === '/lesson-previews/sample') return {
      lesson: { id: 'sample', title, type: 'TEXT', durationSeconds: 1200, content: body, description: null },
      course: { slug: camp.course.slug, title: camp.course.title },
      video: null,
      videoUrl: null,
    }
    return undefined
  })

  await page.goto('/bootcamps/web-bootcamp')
  const curriculum = page.getByRole('region', { name: 'منهج المعسكر' })
  const featured = curriculum.getByRole('link', { name: `افتح المعاينة: ${title}` })
  const unitPreview = curriculum.getByRole('link', { name: `معاينة مجانية: ${title}` })
  await expect(featured).toBeVisible()
  await expect(curriculum.getByText('جرّب الدرس بدون تسجيل')).toBeVisible()
  await expect(unitPreview).toBeHidden()
  await curriculum.getByText('وكلاء الذكاء الاصطناعي', { exact: true }).click()
  await expect(unitPreview).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await featured.click()
  await expect(page).toHaveURL(/\/bootcamps\/web-bootcamp\/preview\/sample$/)
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
  await expect(page.getByText(body, { exact: true })).toBeVisible()
})

test('الرابط لا يثبت الدفع والخادم يحدد المعسكر المشترى', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  let confirmed = false
  await mockApi(context, ({ path }) => (path === '/payments/mine/aa8752c8-12e0-4b28-9f62-82667ff1cc01' || path === '/payments/mine/aa8752c8-12e0-4b28-9f62-82667ff1cc01/sync') ? { id: 'aa8752c8-12e0-4b28-9f62-82667ff1cc01', status: confirmed ? 'PAID' : 'PENDING', courseId: COURSE_ID } : undefined)
  await page.goto('/payment/callback?paymentId=aa8752c8-12e0-4b28-9f62-82667ff1cc01&status=paid')
  await expect(page.getByRole('heading', { name: 'بانتظار تأكيد الدفع' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'تم تأكيد الدفع' })).toHaveCount(0)
  confirmed = true
  await expect(page.getByRole('link', { name: 'افتح معسكرك' })).toHaveAttribute('href', `/student/bootcamps/${COURSE_ID}`, { timeout: 10000 })
  await expectNoHorizontalOverflow(page)
})

test('تأخر تأكيد الدفع يعطي إعادة تحقق، والاسترداد حالة نهائية', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  let refunded = false
  await mockApi(context, ({ path }) => (path === '/payments/mine/aa8752c8-12e0-4b28-9f62-82667ff1cc01' || path === '/payments/mine/aa8752c8-12e0-4b28-9f62-82667ff1cc01/sync') ? { id: 'aa8752c8-12e0-4b28-9f62-82667ff1cc01', status: refunded ? 'REFUNDED' : 'PENDING' } : undefined)
  await page.clock.install()
  await page.goto('/payment/callback?paymentId=aa8752c8-12e0-4b28-9f62-82667ff1cc01')
  await expect(page.getByRole('heading', { name: 'بانتظار تأكيد الدفع' })).toBeVisible()
  await page.clock.fastForward(95000)
  await expect(page.getByRole('button', { name: 'إعادة التحقق' })).toBeVisible()
  refunded = true
  await page.getByRole('button', { name: 'إعادة التحقق' }).click()
  await expect(page.getByRole('heading', { name: 'تم استرداد العملية' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'سجل مدفوعاتي' })).toHaveAttribute('href', '/student/invoices')
})

test('ملف الإنجاز يعرض المشاريع المقيّمة فقط ويحجب بيانات التسليم الخاصة', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  await mockApi(context, ({ path }) => {
    if (path === '/enrollments/my-courses') return [{ courseId: COURSE_ID, progressPercent: 50, course: { title: 'تطوير الويب', deliveryMode: 'RECORDED' } }]
    if (path === '/assignments') return [{ id: 'project', courseId: COURSE_ID, title: 'مشروعي النهائي', kind: 'PROJECT' }, { id: 'task', courseId: COURSE_ID, title: 'واجب عادي', kind: 'HOMEWORK' }]
    if (path === '/assignments/mine') return [{ id: 'submission', assignmentId: 'project', status: 'GRADED', score: 90, feedback: 'تنفيذ واضح', content: 'بيانات خاصة جداً', fileUrl: 'https://private.test/file' }, { id: 'task-submission', assignmentId: 'task', status: 'GRADED', score: 100 }]
    if (path === '/certificates/mine') return [{ id: 'revoked', status: 'REVOKED', certificateNumber: 'revoked-secret' }]
    return undefined
  })
  await page.goto('/student/portfolio')
  await expect(page.getByRole('heading', { name: 'مشروعي النهائي' })).toBeVisible()
  await expect(page.getByText('تنفيذ واضح', { exact: true })).toBeVisible()
  await expect(page.getByText('واجب عادي', { exact: true })).toHaveCount(0)
  await expect(page.getByText('بيانات خاصة جداً')).toHaveCount(0)
  await expect(page.getByText('revoked-secret')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'طباعة أو حفظ PDF' })).toBeEnabled()
  await expectNoHorizontalOverflow(page)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.dash-sidebar')).toBeHidden()
  await expect(page.getByRole('heading', { name: 'مشروعي النهائي' })).toBeVisible()
})
