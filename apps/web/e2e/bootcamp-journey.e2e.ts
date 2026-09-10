import { expect, test, type BrowserContext } from '@playwright/test'
import {
  COURSE_ID,
  bootcampFixture,
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
  waitForCall,
} from './fixtures'

/*
 * رحلة المشترك داخل معسكره: «خطوتك التالية» تجيب عمّا يفعله الآن، ودخول
 * الجلسة يُفتح في وقته، والواجب المتأخّر يُسلَّم من البطاقة نفسها.
 *
 * «الآن» مثبَّت (السبت ١٢ سبتمبر ٢٠٢٦، ١٢:٠٠ بتوقيت الرياض) والمؤقّتات تعمل،
 * فتتبدّل حالات الجلسات أمام الاختبار كما تتبدّل أمام الطالب.
 */

const NOW = Date.parse('2026-09-12T09:00:00.000Z')
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const iso = (offset: number) => new Date(NOW + offset).toISOString()
const SESSION_URL = 'https://discord.gg/session-today'

function enrolledBootcamp(linkOpen: boolean) {
  const base = bootcampFixture({ state: 'RUNNING', enrollmentOpen: false })
  return {
    ...base,
    joinUrl: 'https://discord.gg/fixture',
    course: { ...base.course, startsAt: iso(-5 * DAY), endsAt: iso(20 * DAY) },
    sessions: [
      {
        id: 's-past',
        title: 'أساسيات React',
        startAt: iso(-3 * DAY),
        endAt: iso(-3 * DAY + 2 * 60 * MINUTE),
        status: 'COMPLETED',
        recordingUrl: 'https://video.example/replay-1',
        attended: true,
        meetingUrl: null,
        hasMeetingLink: true,
      },
      {
        id: 's-today',
        title: 'الربط مع الخادم',
        startAt: iso(40 * MINUTE),
        endAt: iso(160 * MINUTE),
        status: 'SCHEDULED',
        recordingUrl: null,
        attended: false,
        // الخادم يحجب الرابط حتى ربع ساعة قبل البدء.
        meetingUrl: linkOpen ? SESSION_URL : null,
        hasMeetingLink: true,
      },
      {
        id: 's-next',
        title: 'النشر على الإنترنت',
        startAt: iso(3 * DAY),
        endAt: iso(3 * DAY + 2 * 60 * MINUTE),
        status: 'SCHEDULED',
        recordingUrl: null,
        attended: false,
        meetingUrl: null,
        hasMeetingLink: true,
      },
    ],
  }
}

type Work = Record<string, unknown>

for (const dueAt of [null, iso(10 * DAY)]) {
  test(`المشروع المطلوب المتبقي يظهر دون استعجال زائف: ${dueAt ?? 'بلا موعد'}`, async ({ page, context }) => {
    const state = { linkOpen: false, mine: [] as Work[] }
    await openEnrolledBootcamp(context, { state, work: [{
      id: 'remaining-project', courseId: COURSE_ID, title: 'المشروع النهائي',
      kind: 'PROJECT', isRequired: true, maxScore: 100, dueAt,
    }] })
    await page.goto(`/student/bootcamps/${COURSE_ID}`)
    const card = page.locator('.bc-next')
    await expect(card).toContainText('تابع المشروع «المشروع النهائي»')
    await expect(card).toContainText('مطلوب للشهادة')
    await expect(card).not.toContainText('سلّمت ما عليك')
    await expect(card).toHaveClass(/bc-next--calm/)
    await card.getByRole('link', { name: 'افتح المهمة' }).click()
    await expect(page).toHaveURL(/#work-remaining-project$/)
    await expect(page.locator('#work-remaining-project')).toBeInViewport()
    await expectNoHorizontalOverflow(page)
  })
}

async function openEnrolledBootcamp(
  context: BrowserContext,
  options: { work: Work[]; state: { linkOpen: boolean; mine: Work[] } },
) {
  await context.clock.setFixedTime(new Date(NOW))
  await signIn(context, 'STUDENT')
  return mockApi(context, ({ method, path, body }) => {
    if (path === `/courses/bootcamps/${COURSE_ID}/enrolled`) {
      return enrolledBootcamp(options.state.linkOpen)
    }
    if (path === `/enrollments/${COURSE_ID}/progress`) {
      return { progressPercent: 100, lessonProgress: [{ lessonId: 'l1', status: 'COMPLETED' }] }
    }
    if (path === `/courses/${COURSE_ID}/structure`) {
      return { modules: [{ title: 'الوحدة الأولى', lessons: [{ id: 'l1', title: 'مقدمة' }] }] }
    }
    if (method === 'GET' && path === '/assignments') return options.work
    if (path === '/assignments/mine') return options.state.mine
    if (method === 'POST' && /^\/assignments\/[^/]+\/submit$/.test(path)) {
      const assignmentId = path.split('/')[2]
      const submission = {
        id: `sub-${assignmentId}`,
        assignmentId,
        status: 'SUBMITTED',
        ...(body as object),
        submittedAt: new Date(NOW).toISOString(),
      }
      options.state.mine = [submission]
      return submission
    }
    if (method === 'POST' && path.endsWith('/attendance')) return { ok: true }
    return undefined
  })
}

test('دخول الجلسة: مقفل قبل النافذة، يُفتح في وقته، ويسجّل الحضور', async ({ page, context }) => {
  const errors = collectPageErrors(page)
  const state = { linkOpen: false, mine: [] as Work[] }
  const calls = await openEnrolledBootcamp(context, { work: [], state })
  await context.route('https://discord.gg/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Discord</title>' }),
  )

  await page.goto(`/student/bootcamps/${COURSE_ID}`)
  const card = page.locator('.bc-next')
  await expect(card).toContainText('خطوتك التالية')
  // قبل النافذة: لا رابط دخول في أي مكان، والبطاقة تعدّ الوقت.
  await expect(card).toContainText('الربط مع الخادم')
  await expect(card).toContainText('باقي ٤٠ دقيقة')
  await expect(page.getByRole('link', { name: /ادخل/ })).toHaveCount(0)
  await expectNoHorizontalOverflow(page)

  // بعد ٢٦ دقيقة تُفتح النافذة بلا تحديث للصفحة، ويُجلب الرابط المحجوب.
  state.linkOpen = true
  await context.clock.setFixedTime(new Date(NOW + 26 * MINUTE))
  const join = card.getByRole('link', { name: 'ادخل الجلسة' })
  await expect(join).toHaveAttribute('href', SESSION_URL, { timeout: 10_000 })
  await expect(card).toHaveClass(/bc-next--soon/)

  const popup = page.waitForEvent('popup')
  await join.click()
  expect((await popup).url()).toBe(SESSION_URL)
  await waitForCall(calls, 'POST', '/sessions/s-today/attendance')

  // وقت البثّ: البطاقة تصير «مباشر الآن».
  await context.clock.setFixedTime(new Date(NOW + 41 * MINUTE))
  await expect(card).toHaveClass(/bc-next--live/, { timeout: 10_000 })
  await expect(card.getByRole('link', { name: 'ادخل البث الآن' })).toBeVisible()
  expect(errors).toEqual([])
})

test('الواجب المتأخّر: البطاقة تقود إليه، والتسليم يُرسَل ويُزيله من المتأخّر', async ({ page, context }) => {
  const errors = collectPageErrors(page)
  const state = { linkOpen: false, mine: [] as Work[] }
  const project = {
    id: 'pj-1',
    courseId: COURSE_ID,
    title: 'مشروع المتجر',
    kind: 'PROJECT',
    isRequired: true,
    maxScore: 200,
    description: 'ابنِ متجراً مصغّراً.',
    requirements: 'سلة\nدفع تجريبي',
    deliverables: 'رابط المستودع',
    rubric: 'التنفيذ ٦٠٪',
    dueAt: iso(-2 * DAY),
  }
  const calls = await openEnrolledBootcamp(context, { work: [project], state })

  await page.goto(`/student/bootcamps/${COURSE_ID}`)
  const card = page.locator('.bc-next')
  await expect(card).toHaveClass(/bc-next--alert/)
  await expect(card).toContainText('متأخّر · مطلوب للشهادة')
  await expect(card).toContainText('سلّم المشروع «مشروع المتجر»')
  await expect(card.locator('.bc-next__fact.is-alert')).toContainText('مهمّة واحدة')

  await card.getByRole('link', { name: 'افتح وسلّم' }).click()
  await expect(page).toHaveURL(/#work-pj-1$/)
  const work = page.locator('#work-pj-1')
  await expect(work).toBeInViewport()

  await work.getByRole('button', { name: 'ابدأ التسليم' }).click()
  await work.getByLabel('نص التسليم').fill('نفّذت السلة والدفع التجريبي.')
  await work.getByLabel('رابط الملف أو المشروع').fill('https://github.com/example/store')
  await work.getByRole('button', { name: 'إرسال التسليم' }).click()

  const submitted = await waitForCall(calls, 'POST', '/assignments/pj-1/submit')
  expect(submitted.body).toMatchObject({
    content: 'نفّذت السلة والدفع التجريبي.',
    fileUrl: 'https://github.com/example/store',
  })
  await expect(work.getByText('قيد المراجعة')).toBeVisible()
  await expect(card).not.toHaveClass(/bc-next--alert/)
  await expect(card).toContainText('لا شيء متأخّر')
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})
