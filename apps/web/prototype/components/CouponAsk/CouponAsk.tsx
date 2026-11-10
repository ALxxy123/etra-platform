import { Button } from '../Button/Button'
import { SaudiRiyalAmount } from '../SaudiRiyalAmount/SaudiRiyalAmount'
import { discountLines, type CheckoutQuote } from '../../lib/checkoutQuote'
import type { CouponFlow } from '../../lib/couponFlow'
import './CouponAsk.css'

/**
 * سؤال «هل لديك كوبون خصم؟» — يظهر عند ضغط زرّ الشراء قبل أي تحويل
 * لبوابة الدفع.
 *
 * «لا» تُمرّر المشتري مباشرة، و«نعم» تفتح حقل الرمز. بعد التطبيق الناجح
 * يُعرض الخصم سطراً صريحاً والمبلغ النهائي كما يردّ من الخادم — لا رقم
 * محسوب في المتصفّح — وزرّ المتابعة هو الذي ينشئ الدفعة بالكوبون.
 */
export function CouponAsk({
  flow,
  onProceed,
  onSkip,
  paymentDisabled = false,
  cardFallback = false,
}: {
  flow: CouponFlow
  /** يُنشئ الدفع بالكوبون المطبَّق — المكوّن لا ينشئ دفعات بنفسه. */
  onProceed: (couponCode: string) => void
  /**
   * يُنشئ الدفع **بلا كوبون**. كان «لا، الدفع مباشرة» و«تخطّي» يستدعيان
   * `flow.cancel` وحده فيعود زرّ «سجّل الآن» — وضغطه يعيد السؤال نفسه. فمن
   * لا كوبون معه لم يكن يصل إلى الدفع من صفحة المعسكر إطلاقاً.
   */
  onSkip: () => void
  paymentDisabled?: boolean
  cardFallback?: boolean
}) {
  if (flow.stage === 'ask') {
    return (
      <div className="coupon-ask" role="group" aria-label="الكوبون">
        <p className="coupon-ask__question">هل لديك كوبون خصم؟</p>
        <div className="coupon-ask__choices">
          <Button variant="secondary" block onClick={flow.edit}>
            نعم، عندي كوبون
          </Button>
          <Button variant="ghost" block onClick={onSkip} disabled={paymentDisabled}>
            {cardFallback ? 'لا، الدفع بالبطاقة' : 'لا، الدفع مباشرة'}
          </Button>
        </div>
      </div>
    )
  }

  if (flow.stage === 'entry') {
    return (
      <div className="coupon-ask" role="group" aria-label="إدخال الكوبون">
        <label className="coupon-ask__label" htmlFor="coupon-code">
          أدخل رمز الكوبون
        </label>
        <div className="coupon-ask__row">
          <input
            id="coupon-code"
            className="coupon-ask__input"
            value={flow.code}
            onChange={(event) => flow.setCode(event.target.value)}
            placeholder="ETRA25"
            autoComplete="off"
            dir="ltr"
            disabled={flow.busy}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void flow.apply()
            }}
          />
          <Button
            variant="secondary"
            onClick={() => void flow.apply()}
            disabled={flow.busy || flow.code.trim().length < 3}
          >
            {flow.busy ? 'جارٍ التحقّق…' : 'تطبيق'}
          </Button>
        </div>
        {flow.error ? (
          <p className="coupon-ask__error" role="alert">
            {flow.error}
          </p>
        ) : null}
        <button
          type="button"
          className="coupon-ask__skip"
          onClick={onSkip}
          disabled={flow.busy || paymentDisabled}
        >
          {cardFallback ? 'تخطّي والدفع بالبطاقة' : 'تخطّي والمتابعة بلا كوبون'}
        </button>
      </div>
    )
  }

  if (flow.stage === 'applied' && flow.quote) {
    return (
      <div className="coupon-ask coupon-ask--applied" role="status">
        <p className="coupon-ask__applied-code">
          <span dir="ltr">{flow.code}</span> مطبَّق ✓
        </p>
        <CouponSummary quote={flow.quote} />
        <div className="coupon-ask__choices">
          <Button variant="primary" block onClick={() => onProceed(flow.code)} disabled={paymentDisabled}>
            {cardFallback ? 'متابعة إلى الدفع بالبطاقة' : 'متابعة إلى الدفع'}
          </Button>
          <Button variant="ghost" block onClick={flow.clear}>
            إزالة الكوبون
          </Button>
        </div>
      </div>
    )
  }

  return null
}

/** أسطر الخصم والمبلغ النهائي — كل الأرقام من الخادم لا من المتصفّح. */
function CouponSummary({ quote }: { quote: CheckoutQuote }) {
  return (
    <dl className="coupon-ask__summary">
      {discountLines(quote).map((line) => (
        <div key={line.key}>
          <dt>{line.label}</dt>
          <dd>
            −<SaudiRiyalAmount amount={line.amount} fractionDigits={2} />
          </dd>
        </div>
      ))}
      <div className="coupon-ask__total">
        <dt>يُدفع الآن</dt>
        <dd>
          <SaudiRiyalAmount amount={quote.total} fractionDigits={2} />
        </dd>
      </div>
    </dl>
  )
}
