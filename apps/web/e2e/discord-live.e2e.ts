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
 * «دخول البث المباشر» عبر Discord في صفحة المعسكر، ولوح Discord في الملف
 * الشخصي، وإعداد الأدمن. الواجهة لا تحمل أي معرّف Discord: كل رابط يصل من
 * الخادم (مُعترَض هنا) بعد قرار الصلاحية.
 */

const CHANNEL_URL = 'https://discord.com/channels/1430471371871223904/1521161140611186758'
const AUTHORIZE_URL = 'https://discord.com/oauth2/authorize?client_id=1549426315113791619&state=fixture'

type DiscordState = { enabled: boolean; connected: boolean }

async function openBootcamp(context: BrowserContext, discord: DiscordState) {
  await signIn(context, 'STUDENT')
  const base = bootcampFixture({ state: 'RUNNING', enrollmentOpen: false })
  const calls = await mockApi(context, ({ method, path }) => {
    if (path === `/courses/bootcamps/${COURSE_ID}/enrolled`) {
      return { ...base, joinUrl: null, sessions: [] }
    }
    if (path === `/enrollments/${COURSE_ID}/progress`) return { progressPercent: 0, lessonProgress: [] }
    if (path === `/courses/${COURSE_ID}/structure`) return { modules: [] }
    if (path === `/integrations/discord/bootcamps/${COURSE_ID}/status`) {
      return { enabled: discord.enabled, available: true, connected: discord.connected }
    }
    if (method === 'POST' && path === `/integrations/discord/bootcamps/${COURSE_ID}/live-access`) {
      return discord.connected ? { status: 'READY', url: CHANNEL_URL } : { status: 'CONNECT_REQUIRED' }
    }
    if (method === 'POST' && path === '/integrations/discord/connect') return { url: AUTHORIZE_URL }
    return undefined
  })
  // بعد mockApi: المسار الأحدث يُقدَّم — صفحات Discord تُستبدل بصفحة ثابتة.
  await context.route('https://discord.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Discord</title><p>discord fixture</p>' }),
  )
  return calls
}

test('غير مربوط: البطاقة تدعو للربط، والزرّ يبدأ OAuth من الخادم بمعرّف المعسكر وحده', async ({ page, context }) => {
  const errors = collectPageErrors(page)
  const calls = await openBootcamp(context, { enabled: true, connected: false })
  await page.goto(`/student/bootcamps/${COURSE_ID}`)

  const card = page.locator('.discord-live')
  await expect(card).toContainText('اربط حساب Discord للوصول إلى مجتمع المعسكر والبث المباشر.')
  await expectNoHorizontalOverflow(page)

  await card.getByRole('button', { name: 'ربط Discord' }).click()
  const connect = await waitForCall(calls, 'POST', '/integrations/discord/connect')
  expect(connect.body).toEqual({ courseId: COURSE_ID })
  await expect(page).toHaveURL(/^https:\/\/discord\.com\/oauth2\/authorize/)
  expect(errors).toEqual([])
})

test('مربوط: «دخول البث المباشر» يفتح القناة في تبويب جديد بعد تحقّق الخادم', async ({ page, context }) => {
  const calls = await openBootcamp(context, { enabled: true, connected: true })
  await page.goto(`/student/bootcamps/${COURSE_ID}`)

  const card = page.locator('.discord-live')
  await expect(card).toContainText('حسابك في Discord مربوط')
  const [popup] = await Promise.all([
    context.waitForEvent('page'),
    card.getByRole('button', { name: 'دخول البث المباشر' }).click(),
  ])
  await waitForCall(calls, 'POST', `/integrations/discord/bootcamps/${COURSE_ID}/live-access`)
  await expect(popup).toHaveURL(CHANNEL_URL)
  // التبويب المفتوح لا يصل إلى صفحة إترا.
  expect(await popup.evaluate(() => window.opener)).toBeNull()
  await expect(page).toHaveURL(new RegExp(`/student/bootcamps/${COURSE_ID}`))
})

test('العودة من Discord بنجاح: رسالة ثم فتح قناة البث مباشرة، ويُزال المعامل من الرابط', async ({ page, context }) => {
  await openBootcamp(context, { enabled: true, connected: true })
  await page.goto(`/student/bootcamps/${COURSE_ID}?discord=connected`)
  await expect(page).toHaveURL(CHANNEL_URL)
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/student/bootcamps/${COURSE_ID}$`))
})

test('معسكر بلا تكامل Discord: لا بطاقة ولا تغيير على الصفحة', async ({ page, context }) => {
  await openBootcamp(context, { enabled: false, connected: false })
  await page.goto(`/student/bootcamps/${COURSE_ID}`)
  await expect(page.locator('.student-bootcamp__head')).toBeVisible()
  await expect(page.locator('.discord-live')).toHaveCount(0)
})

test('الملف الشخصي: الحساب المربوط باسمه و«متصل»، وإلغاء الربط بتأكيد', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  let connected = true
  const calls = await mockApi(context, ({ method, path }) => {
    if (path === '/users/me') return { id: 'student-fixture', email: 'student@example.test', fullName: 'طالبة التجربة' }
    if (method === 'GET' && path === '/integrations/discord/account') {
      return {
        available: true,
        connected,
        account: connected
          ? { username: 'etra_student', displayName: 'طالبة إترا', avatarUrl: null, connectedAt: '2026-09-15T10:00:00.000Z' }
          : null,
      }
    }
    if (method === 'DELETE' && path === '/integrations/discord/account') {
      connected = false
      return { connected: false }
    }
    return undefined
  })
  await page.goto('/student/profile')

  const panel = page.locator('.discord-account')
  await expect(panel).toContainText('طالبة إترا')
  await expect(panel).toContainText('@etra_student')
  await expect(panel).toContainText('متصل')
  await expectNoHorizontalOverflow(page)

  await panel.getByRole('button', { name: 'إلغاء الربط' }).click()
  await expect(panel).toContainText('ستُزال أدوار معسكراتك')
  await panel.getByRole('button', { name: 'نعم، ألغِ الربط' }).click()
  await waitForCall(calls, 'DELETE', '/integrations/discord/account')
  await expect(panel).toContainText('لم يتم ربط حساب Discord')
  await expect(panel.getByRole('button', { name: 'ربط Discord' })).toBeVisible()
})

test('الملف الشخصي: غادر السيرفر ⇒ المزامنة تُظهر «إعادة الربط» وتبدأ OAuth', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, ({ method, path }) => {
    if (path === '/users/me') return { id: 'student-fixture', email: 'student@example.test', fullName: 'طالبة التجربة' }
    if (method === 'GET' && path === '/integrations/discord/account') {
      return {
        available: true,
        connected: true,
        account: { username: 'etra_student', displayName: 'طالبة إترا', avatarUrl: null, connectedAt: '2026-09-15T10:00:00.000Z' },
      }
    }
    if (method === 'POST' && path === '/integrations/discord/account/resync') return { status: 'RECONNECT_REQUIRED' }
    if (method === 'POST' && path === '/integrations/discord/connect') return { url: AUTHORIZE_URL }
    return undefined
  })
  await context.route('https://discord.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Discord</title>' }),
  )
  await page.goto('/student/profile')

  const panel = page.locator('.discord-account')
  await expect(panel.getByRole('button', { name: 'إعادة الربط' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'إعادة المزامنة' }).click()
  await expect(panel).toContainText('اضغط «إعادة الربط»')
  await panel.getByRole('button', { name: 'إعادة الربط' }).click()

  const connect = await waitForCall(calls, 'POST', '/integrations/discord/connect')
  expect(connect.body).toEqual({})
  await expect(page).toHaveURL(/^https:\/\/discord\.com\/oauth2\/authorize/)
})

test('الملف الشخصي: العودة بنتيجة reconnect تُظهر زرّ إعادة الربط مباشرة', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  await mockApi(context, ({ path }) => {
    if (path === '/users/me') return { id: 'student-fixture', email: 'student@example.test', fullName: 'طالبة التجربة' }
    if (path === '/integrations/discord/account') {
      return {
        available: true,
        connected: true,
        account: { username: 'etra_student', displayName: 'طالبة إترا', avatarUrl: null, connectedAt: '2026-09-15T10:00:00.000Z' },
      }
    }
    return undefined
  })
  await page.goto('/student/profile?discord=reconnect')
  const panel = page.locator('.discord-account')
  await expect(panel.getByRole('button', { name: 'إعادة الربط' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('إعداد الأدمن: المعرّفات تُرسل نصوصاً حرفياً والفحص يعرض بنوده', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const config = {
    configured: false,
    enabled: false,
    guildId: '1430471371871223904',
    roleId: '',
    liveChannelId: '',
    serverReady: true,
    sync: { PENDING: 0, SYNCED: 0, FAILED: 0 },
  }
  const calls = await mockApi(context, ({ method, path, body }) => {
    if (path === '/courses/bootcamps/admin/list') return [bootcampFixture()]
    if (path === '/users') return { items: [], total: 0 }
    if (method === 'GET' && path === `/courses/${COURSE_ID}`) return bootcampFixture().course
    if (method === 'GET' && path === `/integrations/discord/admin/bootcamps/${COURSE_ID}/config`) return config
    if (method === 'PUT' && path === `/integrations/discord/admin/bootcamps/${COURSE_ID}/config`) {
      return { ...config, ...(body as object), configured: true }
    }
    if (method === 'POST' && path === `/integrations/discord/admin/bootcamps/${COURSE_ID}/diagnostics`) {
      return {
        ok: false,
        checks: [
          { key: 'bot', label: 'توكن البوت', ok: true, detail: 'البوت: ETRA Platform' },
          { key: 'hierarchy', label: 'ترتيب الأدوار', ok: false, detail: 'انقل دور البوت فوق «MAIA AI Bootcamp II».' },
        ],
      }
    }
    if (path === '/integrations/discord/admin/sync-failures') return []
    return undefined
  })
  await page.goto('/admin/bootcamps')
  // «تعديل» داخل قائمة «المزيد من الإجراءات» لا ظاهرٌ في الصف.
  await page.getByText('المزيد من الإجراءات', { exact: true }).first().click()
  await page.getByRole('button', { name: 'تعديل', exact: true }).first().click()

  const roleInput = page.getByLabel('Role ID (دور المعسكر)')
  await expect(page.getByLabel('Guild ID (السيرفر)')).toHaveValue('1430471371871223904')
  await roleInput.fill('1549433883014201496')
  await page.getByLabel('Live Channel ID (قناة البث)').fill('1521161140611186758')
  await page.getByLabel('تفعيل Discord لهذا المعسكر').check()
  await page.getByRole('button', { name: 'حفظ إعداد Discord' }).click()

  const saved = await waitForCall(calls, 'PUT', `/integrations/discord/admin/bootcamps/${COURSE_ID}/config`)
  expect(saved.body).toEqual({
    enabled: true,
    guildId: '1430471371871223904',
    roleId: '1549433883014201496',
    liveChannelId: '1521161140611186758',
  })

  await page.getByRole('button', { name: 'فحص الإعداد' }).click()
  await expect(page.getByText('انقل دور البوت فوق «MAIA AI Bootcamp II».')).toBeVisible()
  await expectNoHorizontalOverflow(page)
})
