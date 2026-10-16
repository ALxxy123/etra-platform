import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  resolve(import.meta.dirname, './PaymentCallbackClient.tsx'),
  'utf8',
)

/**
 * صفحة نتيجة الدفع تستطلع **دفعتها وحدها**.
 *
 * كانت — مثل `EmbeddedCheckout` — تجلب `/payments/mine` كاملاً كل ثلاث ثوانٍ
 * لتقرأ منه صفّاً واحداً. وهي ثاني مستهلك للقائمة، ولو نُقل الأول وحده لبقي
 * العطل الذي وُجدت هذه الدفعة لإصلاحه قائماً في نصف مسار الشراء.
 */
describe('صفحة نتيجة الدفع — الاستطلاع', () => {
  it('تستطلع مسار الدفعة المفردة لا قائمة الدفعات', () => {
    expect(source).toContain('`/payments/mine/${encodedPaymentId}`')
    expect(source).not.toContain("'/payments/mine'")
    expect(source).not.toContain('MyPayment[]')
    expect(source).not.toContain('payments.find(')
  })

  /** الحالات من `enum PaymentStatus` الفعلي — لا حالات مخترعة. */
  it('تنهي الاستطلاع عند PAID أو FAILED أو REFUNDED', () => {
    expect(source).toContain("found.status === 'PAID' || found.status === 'FAILED' || found.status === 'REFUNDED'")
  })

  /** المهلة هي ما يمنع استطلاعاً أبدياً عند ٤٠٤ أو انقطاع الشبكة. */
  it('تحدّ الاستطلاع بمهلة ولا تتركه أبدياً', () => {
    expect(source).toContain('POLL_TIMEOUT_MS')
    expect(source).toContain('Date.now() - startedAt >= POLL_TIMEOUT_MS')
  })

  /** التفكيك يوقف المؤقّت ويمنع تحديث حالة بعد إزالة المكوّن. */
  it('تنظّف المؤقّت وتلغي التحديث عند التفكيك', () => {
    expect(source).toContain('cancelled = true')
    expect(source).toContain('clearTimeout(timer)')
  })

  /**
   * حدث الشراء يُسجَّل مرّة واحدة: `reported` مرجعٌ يبقى بين العرضات، فإعادة
   * تحميل الصفحة أو تكرار العرض لا تُضاعف الحدث.
   */
  it('لا تكرّر حدث الشراء', () => {
    expect(source).toContain('reported.current')
  })
})
