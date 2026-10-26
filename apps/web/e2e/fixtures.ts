import type { BrowserContext, Page, Request } from '@playwright/test'
import { expect } from '@playwright/test'

/*
 * أدوات اختبارات المتصفّح.
 *
 * الواجهة المُصدَّرة الحقيقية (`apps/web/out`) تعمل في Chromium حقيقي، والـAPI
 * يُعترض بـ`context.route` بردود مطابقة لعقود الخادم. لا حساب حقيقي ولا كتابة
 * ولا شبكة خارجية: كل ما ليس على الخادم المحلي يُحجب (تحليلات، Sentry)، وSDK
 * بوابة الدفع يُستبدل بنسخة تجريبية.
 */

export const COURSE_ID = '11111111-1111-4111-8111-111111111111'

export type Role = 'STUDENT' | 'MENTOR' | 'ADMIN' | 'AMBASSADOR' | 'FINANCE'

/** يدخل بحساب تجريبي — كما يحفظ `saveBackendSession` الجلسة بعد الدخول. */
export async function signIn(context: BrowserContext, role: Role) {
  await context.addInitScript((role) => {
    // إطار معاينة البريد معزول؛ الجلسة تخص صفحة التطبيق وحدها.
    if (window.top !== window) return;
    sessionStorage.setItem('etra-auth', '1')
    sessionStorage.setItem('etra-access-token', 'browser-test-fixture')
    sessionStorage.setItem(
      'etra-user',
      JSON.stringify({
        id: `${role.toLowerCase()}-fixture`,
        fullName: role === 'STUDENT' ? 'طالبة التجربة' : 'حساب التجربة',
        email: `${role.toLowerCase()}@example.test`,
        role,
      }),
    )
    localStorage.setItem('etra-role', role.toLowerCase())
  }, role)
}

export type ApiCall = { method: string; path: string; body: unknown; request: Request }

/**
 * الـAPI: `handler` يعيد `data` للمسار أو `undefined` للردّ الافتراضي (قائمة
 * فارغة — ما تعرضه الشاشات حالةً فارغة). يعيد سجلّ النداءات لفحص الحمولات.
 */
export async function mockApi(
  context: BrowserContext,
  handler: (call: ApiCall) => unknown | Promise<unknown>,
): Promise<ApiCall[]> {
  const calls: ApiCall[] = []
  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost'

    if (local && url.pathname.startsWith('/api/')) {
      let body: unknown = null
      try {
        body = request.postDataJSON()
      } catch {
        body = request.postData()
      }
      const call = { method: request.method(), path: url.pathname.replace(/^\/api/, ''), body, request }
      calls.push(call)
      const data = await handler(call)
      await route.fulfill({ json: { success: true, data: data === undefined ? [] : data } })
      return
    }
    if (local) {
      await route.continue()
      return
    }
    if (url.hostname === 'stream-embed.streampay.sa') {
      // SDK تجريبي: يرسم مكان نموذج البطاقة بدل إطار البوابة.
      await route.fulfill({
        contentType: 'text/javascript',
        body: `window.Stream = { Checkout: function (o) {
          var el = typeof o.container === 'string' ? document.querySelector(o.container) : o.container;
          el.innerHTML = '<p data-testid="sdk-mounted">' + o.paymentLink + '</p>';
        } };`,
      })
      return
    }
    await route.abort()
  })
  return calls
}

export type TabbyWidgetCall = {
  selector: string
  currency: string
  price: string
  lang: string
  publicKey: string
  merchantCode: string
  source?: string
}

/**
 * سكربتا تابي الرسميّان (`tabby-promo.js`/`tabby-card.js`) بنسختين تجريبيتين:
 * تسجّلان كل تهيئة بإعداداتها في `window.__tabbyCalls` وترسمان المبلغ المستلَم
 * في المضيف — كالأصل، الاستدعاء الثاني على المضيف نفسه يستبدل ما رسمه الأول.
 * لا حساب أقساط هنا: ما يُفحص هو ما **تسلّمه** تابي، لا ما تعرضه.
 *
 * يُسجَّل بعد `mockApi` (الأحدث تسجيلاً يُسأل أولاً). ويعيد عدّاد تحميل كل
 * سكربت — السكربت يُحمَّل مرّة واحدة لكل صفحة مهما تنقّل المستخدم.
 */
export async function stubTabbyWidgets(context: BrowserContext) {
  const loads = { promo: 0, card: 0 }
  for (const kind of ['promo', 'card'] as const) {
    const global = kind === 'promo' ? 'TabbyPromo' : 'TabbyCard'
    await context.route(`https://checkout.tabby.ai/tabby-${kind}.js`, (route) => {
      loads[kind] += 1
      return route.fulfill({
        contentType: 'text/javascript',
        body: `window.${global} = function (options) {
          (window.__tabbyCalls = window.__tabbyCalls || []).push(Object.assign({ kind: '${kind}' }, options));
          var host = document.querySelector(options.selector);
          if (host) host.innerHTML = '<p data-testid="tabby-${kind}-rendered">' + options.price + '</p>';
        };`,
      })
    })
  }
  return loads
}

/** تهيئات ودجت تابي بالترتيب كما استلمها سكربتهم. */
export function tabbyWidgetCalls(page: Page, kind: 'promo' | 'card'): Promise<TabbyWidgetCall[]> {
  return page.evaluate(
    (kind) =>
      ((window as unknown as { __tabbyCalls?: Array<{ kind: string }> }).__tabbyCalls ?? [])
        .filter((call) => call.kind === kind)
        .map((call) => {
          const options: Record<string, unknown> = { ...call }
          delete options.kind
          return options as unknown as TabbyWidgetCall
        }),
    kind,
  )
}

/** ينتظر نداءً بعينه ويعيده — الحمولة تُفحص كما أرسلتها الواجهة. */
export async function waitForCall(
  calls: ApiCall[],
  method: string,
  path: string,
  timeout = 10_000,
): Promise<ApiCall> {
  let found: ApiCall | undefined
  await expect
    .poll(() => (found = calls.find((c) => c.method === method && c.path === path)), { timeout })
    .toBeTruthy()
  return found as ApiCall
}

/** لا تمرير أفقي للصفحة — أشيع عطب في الجوال لا يكشفه غير المتصفّح. */
export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  expect(overflow, 'الصفحة تُمرَّر أفقياً').toBeLessThanOrEqual(0)
}

/** أخطاء التشغيل تُجمع وتُفحص في نهاية كل اختبار. */
export function collectPageErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

export function bootcampFixture(overrides: Record<string, unknown> = {}) {
  return {
    state: 'UPCOMING',
    enrollmentOpen: true,
    closedReason: null,
    seatsLeft: 12,
    seatsTaken: 18,
    refundable: true,
    mentor: { id: 'mentor-fixture', fullName: 'مرشد التجربة' },
    course: {
      id: COURSE_ID,
      title: 'معسكر تطوير الويب',
      slug: 'web-bootcamp',
      shortDescription: 'ابنِ تطبيق ويب كاملاً في ستة أسابيع.',
      description: 'جلسات مباشرة، واجبات أسبوعية، ومشروع ختامي.',
      thumbnailUrl: null,
      price: 330,
      compareAtPrice: 650,
      isFree: false,
      level: 'BEGINNER',
      // النشر يشترط ساعاتٍ؛ معسكر منشور بلا ساعات لا يُحفظ من النموذج.
      durationMinutes: 2520,
      startsAt: '2026-10-01T17:00:00.000Z',
      endsAt: '2026-11-12T19:00:00.000Z',
      seats: 30,
      deliveryMode: 'LIVE',
      features: [],
      comingSoon: false,
      hasCertificate: true,
    },
    ...overrides,
  }
}
