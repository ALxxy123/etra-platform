import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * عقد خطّ الكوبون في صفحة المعسكر: الضغط على «سجّل الآن» يفتح سؤال
 * «هل لديك كوبون؟» قبل أي تحويل لبوابة الدفع، والخصم يُحسب من الخادم
 * (`/payments/quote`) لا في المتصفّح، والدفعة تُنشأ بالرمز المطبَّق.
 */

const screen = readFileSync(
  resolve(import.meta.dirname, 'bootcampScreens.tsx'),
  'utf8',
)
const ask = readFileSync(
  resolve(import.meta.dirname, '../components/CouponAsk/CouponAsk.tsx'),
  'utf8',
)
const flow = readFileSync(
  resolve(import.meta.dirname, '../lib/couponFlow.ts'),
  'utf8',
)

describe('خطّ الكوبون قبل الدفع', () => {
  it('«سجّل الآن» يفتح السؤال لا الدفع — والدفع من خطّ الكوبون وحده', () => {
    // جسم buyNow وحده يفتح السؤال ولا يُنشئ دفعة — الدفع في proceedToPayment
    const buyNow = screen.slice(
      screen.indexOf('async function buyNow()'),
      screen.indexOf('async function proceedToPayment'),
    )
    expect(buyNow).toContain('couponFlow.ask()')
    expect(buyNow).not.toContain('"/payments/course"')
  })

  it('الدفعة تُنشأ بكوبون المشتري إن طُبِّق — وبدونه إن لم يُطبَّق', () => {
    expect(screen).toContain(
      '...(couponCode ? { couponCode } : {})',
    )
    expect(screen).toContain('proceedToPayment')
  })

  it('السؤال بالخيارين: نعم عندي كوبون، ولا دفع مباشرة', () => {
    expect(ask).toContain('هل لديك كوبون خصم؟')
    expect(ask).toContain('نعم، عندي كوبون')
    expect(ask).toContain('لا، الدفع مباشرة')
  })

  it('السعر بعد التطبيق من الخادم لا من المتصفّح', () => {
    expect(flow).toContain("'/payments/quote'")
    // خطّ الكوبون لا ينشئ دفعات ولا يحسب مبالغ: الحساب في الخادم وحده
    expect(flow).not.toContain('/payments/course')
  })

  it('اللوحة تختفي بعد المتابعة — «لا» تُمرّر مباشرة لا بسؤال ثانٍ', () => {
    expect(ask).toContain('onProceed(flow.code)')
    expect(screen).toContain('couponFlow.stage !== "idle"')
    /*
     * كان هذا الاختبار ينجح والمسار معطوب: «لا» و«تخطّي» استدعيا
     * `flow.cancel` فعاد السؤال نفسه عند الضغط التالي، ولم يُنشأ دفعٌ بلا
     * كوبون قطّ. السلوك نفسه يُثبته الآن اختبار المتصفّح
     * (`apps/web/e2e/purchase.e2e.ts`)؛ وهنا حارس الربط وحده.
     */
    expect(ask).not.toContain('onClick={flow.cancel}')
    expect(ask.match(/onClick=\{onSkip\}/g)).toHaveLength(2)
    expect(screen).toMatch(/onSkip=\{\(\) => \{[\s\S]*?proceedToPayment\(\)/)
  })
})
