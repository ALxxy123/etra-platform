import { resolve } from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  REFERRER_POLICY,
  buildHtmlDirectives,
  collectInlineHashes,
  serializeCsp,
} from '../../api/src/config/security-headers'
import { bootcampFixture, collectPageErrors, mockApi, signIn } from './fixtures'

/*
 * فحص تابي (QA round 1): ودجات تابي الرسمية تحت سياسة إترا **الحقيقية**.
 *
 * صفحات الواجهة المُصدَّرة تُقدَّم بترويسة CSP نفسها التي يبنيها الـAPI في
 * الإنتاج (`buildHtmlDirectives` + هاشات الصفحات الفعلية)، وسكربتا تابي
 * يُحمَّلان **من تابي نفسها** لا بنسخة تجريبية — فأي مخالفة (نمط محقون، خطّ،
 * نداء خطط التقسيط، صورة في النافذة) تظهر هنا كما تظهر لمشترٍ حقيقي.
 *
 * المفتاح العام (`E2E_TABBY_PUBLIC_KEY`، مفتاح Sandbox العام) اختياري: بلاه
 * يرسم الودجت هيكله وأنماطه وهو ما تفحصه السياسة. لا مفتاح سرّي هنا أبداً.
 */

const OUT_DIR = resolve(import.meta.dirname, '..', 'out')
const PUBLIC_KEY = process.env.E2E_TABBY_PUBLIC_KEY ?? 'pk_test_fixture'

function productionCsp(baseURL: string): string {
  const directives = buildHtmlDirectives(
    {
      NODE_ENV: 'production',
      WEB_ORIGIN: baseURL,
      // الواجهة المُصدَّرة للاختبار تنادي الـAPI على `localhost:4000` (يُعترض).
      // في الإنتاج هما أصل واحد.
      EXTRA_CORS_ORIGINS: 'http://localhost:4000',
    },
    collectInlineHashes(OUT_DIR),
  )
  // الخادم المحلي HTTP: الترقية تحوّل أصول الصفحة نفسها إلى https فتفشل.
  delete directives['upgrade-insecure-requests']
  return serializeCsp(directives)
}

async function serveWithProductionCsp(context: BrowserContext, baseURL: string) {
  const csp = productionCsp(baseURL)
  await context.route(
    (url) => url.origin === new URL(baseURL).origin && !url.pathname.startsWith('/api/'),
    async (route) => {
      if (route.request().resourceType() !== 'document') {
        await route.fallback()
        return
      }
      const response = await route.fetch()
      await route.fulfill({
        response,
        headers: {
          ...response.headers(),
          'content-security-policy': csp,
          'referrer-policy': REFERRER_POLICY,
        },
      })
    },
  )
}

/** مخالفات CSP من الحدث ومن وحدة التحكّم معاً — وتبقى عبر إعادة التحميل. */
async function recordCspViolations(context: BrowserContext, page: Page) {
  const events: string[] = []
  const console: string[] = []
  await page.exposeFunction('__reportCsp', (entry: string) => void events.push(entry))
  await context.addInitScript(() => {
    document.addEventListener(
      'securitypolicyviolation',
      (event) => {
        const report = (window as unknown as { __reportCsp: (entry: string) => void }).__reportCsp
        report(
          `${event.effectiveDirective} ← ${event.blockedURI || 'inline'} @ ${event.sourceFile}:${event.lineNumber}:${event.columnNumber} [${event.sample}]`,
        )
      },
      true,
    )
  })
  page.on('console', (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text())) console.push(message.text())
  })
  return { events, console }
}

test('ودجات تابي الرسمية تعمل تحت CSP الإنتاج بلا مخالفة واحدة', async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'السياسة واحدة؛ يكفي متصفّح واحد لسكربتات حيّة')
  test.slow()
  const errors = collectPageErrors(page)
  await signIn(context, 'STUDENT')
  await mockApi(context, ({ path }) => {
    if (path === '/courses/bootcamps/web-bootcamp') return bootcampFixture()
    if (path === '/payments/methods') {
      return { tabby: { enabled: true, publicKey: PUBLIC_KEY, merchantCode: 'ETRA', minAmountMinor: 10100 } }
    }
    if (path === '/payments/tabby/eligibility') return { available: true, needsPhone: false }
    return undefined
  })
  // بعد `mockApi` (الذي يحجب كل خارجي): أصول تابي تمرّ إلى تابي نفسها.
  await context.route(/^https:\/\/(checkout|cdn)\.tabby\.ai\//, (route) => route.continue())
  await serveWithProductionCsp(context, baseURL as string)
  const violations = await recordCspViolations(context, page)

  const scripts: string[] = []
  page.on('response', (response) => {
    if (/checkout\.tabby\.ai\/tabby-(promo|card)\.js$/.test(response.url())) {
      scripts.push(`${response.status()} ${response.url()}`)
    }
  })

  await page.goto('/bootcamps/web-bootcamp')
  const promo = page.locator('#etra-tabby-promo')
  // الإعلان مرسوم ومنسَّق: نصّ تابي داخل حدود العمود (غير المنسَّق يتمدّد).
  await expect(promo).toContainText(/tabby|تابي|دفع(?:ات|ة)/i, { timeout: 20_000 })
  const promoBox = await promo.boundingBox()
  expect(promoBox?.height ?? 0).toBeGreaterThan(20)
  expect(promoBox?.height ?? 0).toBeLessThan(300)

  // نافذة «لمعرفة المزيد»: تجلب خطط التقسيط وشعاراتها وخطوطها من تابي.
  const tabbyApi = (response: { url(): string }) =>
    /^https:\/\/checkout\.tabby\.ai\/widgets\//.test(response.url())
  const promoPlans = page.waitForResponse(tabbyApi)
  await promo.getByText('لمعرفة المزيد').click()
  // واجهة الودجات ترفض الطلب بلا Referer (٤٠٠ ⇒ أرقام عامّة): الأصل وحده يُرسل.
  const plansRequest = (await promoPlans).request()
  expect((await plansRequest.allHeaders()).referer).toBe(`${new URL(baseURL as string).origin}/`)
  await expect(page.getByText('ادفع على راحتك')).toBeVisible()
  await page.waitForLoadState('networkidle')

  // النافذة تغطّي الصفحة: تحميل جديد بدل الاعتماد على بنية زرّ إغلاقها.
  await page.reload()
  await page.getByRole('button', { name: 'سجّل الآن' }).first().click()
  await page.getByTestId('tabby-option').first().getByRole('radio').check()
  const card = page.locator('#etra-tabby-card')
  await expect(card).toContainText(/tabby|تابي|دفع(?:ات|ة)/i, { timeout: 20_000 })
  const cardBox = await card.boundingBox()
  const optionBox = await page.getByTestId('tabby-option').first().boundingBox()
  // البطاقة غير المنسَّقة عرضها 1530px — المنسَّقة تبقى داخل خيار تابي.
  expect(cardBox?.width ?? Infinity).toBeLessThanOrEqual((optionBox?.width ?? 0) + 1)
  expect(cardBox?.height ?? 0).toBeLessThan(400)

  // نافذة «عرض الخيارات» من البطاقة.
  const cardPlans = page.waitForResponse(tabbyApi)
  await card.getByText('عرض الخيارات').click()
  await cardPlans
  await page.waitForLoadState('networkidle')

  expect(scripts).toEqual([
    '200 https://checkout.tabby.ai/tabby-promo.js',
    // بعد إعادة التحميل: الإعلان ثم البطاقة.
    '200 https://checkout.tabby.ai/tabby-promo.js',
    '200 https://checkout.tabby.ai/tabby-card.js',
  ])
  // وسم واحد لكل ودجت في الصفحة. (أجزاء `widgets/*.js` يحمّلها سكربت تابي نفسه
  // عند الطلب ويزيل وسومها بعد التحميل — ليست من محمّلنا، وتغطّيها `script-src`.)
  for (const widget of ['tabby-promo.js', 'tabby-card.js']) {
    expect(await page.locator(`script[src="https://checkout.tabby.ai/${widget}"]`).count()).toBe(1)
  }

  expect(violations.events, 'مخالفات CSP').toEqual([])
  expect(violations.console, 'رسائل CSP في وحدة التحكّم').toEqual([])
  expect(errors).toEqual([])
})
