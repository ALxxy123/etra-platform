import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string) =>
  readFileSync(resolve(import.meta.dirname, path), 'utf8')

const component = read('./EmbeddedCheckout.tsx')
const loader = read('../../lib/streampayEmbed.ts')
// مصدر الحقيقة لسياسة CSP انتقل من `main.ts` إلى وحدة مستقلّة قابلة للاختبار.
const securityHeaders = read('../../../../api/src/config/security-headers.ts')

describe('الدفع المضمَّن — حدود الثقة', () => {
  /**
   * أهمّ تأكيدة هنا.
   *
   * توثيق StreamPay لا يذكر حدثاً للنجاح، ولو ذكره لما جاز منح وصول مدفوع
   * بناءً على رسالة من إطار في المتصفّح. التأكيد يأتي من الخادم بعد
   * الـwebhook الموقَّع وحده.
   */
  it('يستطلع حالة الدفعة من الخادم ولا يثق بالإطار', () => {
    expect(component).toContain(
      'backendGet<MyPaymentStatus>(\n          `/payments/mine/${paymentId}`,\n        )',
    )
    expect(component).toContain("payment.status === 'PAID'")

    // لا استقبال رسائل من الإطار كمصدر للتأكيد.
    expect(component).not.toContain('addEventListener(\'message\'')
    expect(component).not.toContain('postMessage')
  })

  /**
   * الاستطلاع كان يجلب `/payments/mine` — تاريخ المستخدم كلّه — كل ثلاث
   * ثوانٍ ليقرأ منه صفّاً واحداً. المسار المفرد يجعل كل نبضة قراءةَ صفّ.
   */
  it('لا يجلب قائمة الدفعات كلها في كل نبضة استطلاع', () => {
    expect(component).not.toContain("'/payments/mine'")
    expect(component).not.toContain('MyPayment[]')
    expect(component).not.toContain('.find((payment)')
  })

  /**
   * بيانات البطاقة تبقى داخل إطار البوابة — وهو ما يُبقينا في نطاق PCI
   * الأخفّ. أي حقل بطاقة في شيفرتنا ينقل المنصة إلى SAQ D.
   */
  it('لا يستقبل بيانات بطاقة في شيفرتنا', () => {
    for (const forbidden of ['cardNumber', 'cvv', 'cvc', 'expiryMonth']) {
      expect(component.toLowerCase()).not.toContain(forbidden.toLowerCase())
    }
  })

  /**
   * مانع الإعلانات يحجب سكربتات الدفع كثيراً؛ بلا بديل تبقى النافذة فارغة
   * ويضيع الشراء.
   */
  it('يعرض بديلاً مستضافاً حين يُحجب السكربت', () => {
    expect(component).toContain('sdkFailed')
    expect(component).toContain('href={paymentUrl}')
  })

  /**
   * حجب الإطار — بخلاف فشل السكربت — لا يُرصد برمجياً (`onerror` لا يُطلق
   * على إطار مغاير الأصل)، وخطوة 3-D Secure قد تنقله لنطاق بنكيّ مجهول.
   * فالمخرج يجب أن يكون ظاهراً دائماً لا مشروطاً بحالة فشل نعرفها.
   */
  it('يعرض رابط البوابة دائماً لا عند فشل السكربت وحده', () => {
    const branch = component.slice(component.indexOf(') : ('))
    expect(branch).toContain('href={paymentUrl}')
  })

  it('يفشل التحميل بمهلة بدل التعليق', () => {
    expect(loader).toContain('sdk_timeout')
    expect(loader).toContain('setTimeout')
  })
})

describe('الدفع المضمَّن — سياسة أمن المحتوى', () => {
  /**
   * `script-src` كان `'self'` وحده، فسكربت البوابة يُحجب ويبقى الإطار فارغاً
   * بلا رسالة في الواجهة — لا يظهر السبب إلا في طرفية المتصفّح.
   */
  it('تسمح CSP بنطاق SDK الدفع تحديداً لا بـhttps مفتوحاً', () => {
    /*
     * ⚠️ المرساة السفلى كانت `buildSandboxDirectives` — دالة **حُذفت**، فكان
     * `indexOf` يعيد `-1` وتقتطع `slice` من النهاية بدل أن تحدّ النطاق:
     * الاختبار يمرّ وهو يفحص شريحة غير المقصودة. تُثبَّت على نصّ قائم،
     * ويُتحقَّق منه صراحةً حتى لا يتكرّر الصمت نفسه.
     */
    const start = securityHeaders.indexOf(
      'export function buildHtmlDirectives',
    )
    const end = securityHeaders.indexOf('export function serializeCsp')
    expect(start).toBeGreaterThan(-1)
    expect(end).toBeGreaterThan(start)

    const htmlPolicy = securityHeaders.slice(start, end)
    const scriptSrc = htmlPolicy.slice(
      htmlPolicy.indexOf("'script-src'"),
      htmlPolicy.indexOf("'style-src'"),
    )

    expect(scriptSrc).toContain('https://stream-embed.streampay.sa')
    // فتح `https:` للسكربتات يُبطل الحماية كلها.
    expect(scriptSrc).not.toContain("'https:'")
    // وسكربتات Next تُسمح بالهاش لا بـ`'unsafe-inline'`.
    expect(scriptSrc).not.toContain("'unsafe-inline'")
    expect(scriptSrc).toContain('hashes.scripts')
  })

  /**
   * إطار الدفع يمرّ بثلاث قفزات (رابط مختصر ← خدمة التوجيه ← صفحة الدفع)،
   * وCSP يفحص كل قفزة. نقص أيّ حلقة يحجب الإطار ويترك المشتري أمام مستطيل
   * فارغ — وهو ما أوقف مبيعات المنصّة فعلاً حتى 2026-09-03.
   */
  it('تسمح CSP بكل قفزات سلسلة رابط الدفع', () => {
    for (const host of [
      'https://stream-embed.streampay.sa',
      'https://streampay.sa',
      'https://stream-app-service.streampay.sa',
      'https://billing.streampay.sa',
      'https://iframe.mediadelivery.net',
      'https://www.youtube.com',
    ]) {
      expect(securityHeaders).toContain(`'${host}'`)
    }
  })

  /**
   * `payment=(self)` تمنح الإذن لإترا لا للبوابة، فتُحجب Apple Pay/Google Pay
   * داخل إطار مغاير الأصل مهما وضع الـSDK على الإطار من `allow`.
   */
  it('تفوّض سياسة الأذونات الدفعَ لأصل البوابة', () => {
    expect(securityHeaders).toContain(
      'payment=(self "https://billing.streampay.sa")',
    )
  })
})

describe('Apple Pay — لا إطار على أجهزة Apple', () => {
  /**
   * Apple Pay داخل إطار مغاير الأصل يشترط توثيق نطاق الصفحة العليا
   * (`etra.sa`) لدى تاجر البوابة، وهو غير موثَّق. فكان زرّ Apple Pay يظهر في
   * الإطار ويفشل، وتبقى الدفعة معلّقة (2026-09-28). صفحة البوابة المستضافة
   * نطاقها موثَّق، فيُحوَّل إليها كل متصفّح يملك Apple Pay.
   */
  it('يكشف Apple Pay بوجود ApplePaySession', () => {
    expect(loader).toContain("'ApplePaySession' in window")
  })

  it('مسارا الشراء (المعسكر والسلّة) يحوّلان أجهزة Apple إلى صفحة البوابة', () => {
    for (const page of ['../../pages/bootcampScreens.tsx', '../../pages/publicScreens.tsx']) {
      const source = read(page)
      expect(source).toContain('if (tabby || prefersHostedCheckout()) {')
    }
  })
})
