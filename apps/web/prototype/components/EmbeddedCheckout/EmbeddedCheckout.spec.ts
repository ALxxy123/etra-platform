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
    expect(component).toContain("backendGet<MyPayment[]>('/payments/mine')")
    expect(component).toContain("found?.status === 'PAID'")

    // لا استقبال رسائل من الإطار كمصدر للتأكيد.
    expect(component).not.toContain('addEventListener(\'message\'')
    expect(component).not.toContain('postMessage')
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
    const htmlPolicy = securityHeaders.slice(
      securityHeaders.indexOf('export function buildHtmlDirectives'),
      securityHeaders.indexOf('export function buildSandboxDirectives'),
    )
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
   * إطار الدفع يُحمَّل من نطاق البوابة؛ لو ضاق `frame-src` عنه بقيت النافذة
   * فارغة بلا رسالة — نفس عطل السكربت المحجوب تماماً.
   */
  it('تسمح CSP بتأطير نطاق البوابة', () => {
    expect(securityHeaders).toContain("'https://stream-embed.streampay.sa'")
    expect(securityHeaders).toContain("'https://iframe.mediadelivery.net'")
  })
})
