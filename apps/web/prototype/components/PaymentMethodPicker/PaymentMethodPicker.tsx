import { useEffect, useId, type ReactNode } from 'react'
import {
  isSaudiMobile,
  tabbyConfigOf,
  tabbyOptionView,
  TABBY_METHOD_NAME,
  useTabbyEligibility,
  usePaymentMethods,
} from '../../lib/tabby'
import { TabbyBadge, TabbyCard } from '../TabbyPromo/TabbyPromo'
import './PaymentMethodPicker.css'

export type CheckoutMethod = 'card' | 'tabby'

export type PaymentMethodPickerProps = {
  courseId: string
  /** الإجمالي المستحق كما ردّه الخادم */
  amount: number
  couponCode?: string
  value: CheckoutMethod
  onChange: (method: CheckoutMethod) => void
  phone: string
  onPhoneChange: (value: string) => void
  /** هل يصلح إرسال الطلب بتابي الآن؟ (متاح، والجوال صالح إن طُلب) */
  onTabbyReadyChange?: (ready: boolean) => void
  /** رفضٌ وصل عند إنشاء الجلسة (٤٢٢) — يُعطَّل الخيار برسالته */
  declinedMessage?: string | null
  /** وصف البطاقة كما تعرضه الصفحة */
  cardLabel?: ReactNode
  /** يُزاد ليُعاد فحص الأهلية من الخادم (بعد ٤٢٢ لمبلغ تغيّر). */
  recheck?: number
}

/**
 * البطاقة أو تابي.
 *
 * - تابي يظهر فقط حين يُفعَّل على الخادم **ويؤكّد الخادم أهلية المبلغ الحالي**
 *   (قاعدة المنصة: ١٠١ ريال فأكثر افتراضياً). قبل الجواب لا يظهر، ودون الحدّ
 *   يُخفى ويُلغى اختياره — والبطاقة كما هي. القرار كلّه في `tabbyOptionView`.
 * - رفض تابي نفسها (الفحص المسبق) يعطّل الخيار **برسالتها المعتمدة** ولا
 *   يخفيه بصمت (قائمة تابي تقبل الأمرين، والرسالة أوضح للمشتري).
 * - الجوال يُطلب هنا وحده، وحين يختار المشتري تابي ولا جوال صالح في حسابه.
 */
export function PaymentMethodPicker({
  courseId,
  amount,
  couponCode,
  value,
  onChange,
  phone,
  onPhoneChange,
  onTabbyReadyChange,
  declinedMessage = null,
  cardLabel = 'بطاقة بنكية / ائتمانية',
  recheck = 0,
}: PaymentMethodPickerProps) {
  const name = useId()
  const phoneId = useId()
  const config = tabbyConfigOf(usePaymentMethods())
  const eligibility = useTabbyEligibility({
    enabled: Boolean(config) && amount > 0,
    courseId,
    couponCode,
    phone,
    amount,
    recheck,
  })

  const view = tabbyOptionView({
    configured: Boolean(config),
    eligibility,
    declinedMessage,
    selected: value === 'tabby',
    phone,
  })
  const { rejection, needsPhone } = view
  const phoneValid = isSaudiMobile(phone)

  useEffect(() => {
    onTabbyReadyChange?.(view.ready)
  }, [onTabbyReadyChange, view.ready])

  // خيارٌ صار غير متاح (مبلغ دون الحدّ، أو رفض) لا يبقى مختاراً: البطاقة.
  useEffect(() => {
    if (view.deselect) onChange('card')
  }, [view.deselect, onChange])

  const option = (method: CheckoutMethod, disabled = false) =>
    [
      'pay-method__option',
      value === method ? 'pay-method__option--selected' : '',
      disabled ? 'pay-method__option--disabled' : '',
    ]
      .filter(Boolean)
      .join(' ')

  return (
    <div className="pay-method" role="radiogroup" aria-label="طريقة الدفع">
      <label className={option('card')}>
        <input
          type="radio"
          name={name}
          checked={value === 'card'}
          onChange={() => onChange('card')}
        />
        <span className="pay-method__label">{cardLabel}</span>
      </label>

      {/* لا خيار يُعرض قبل أن يؤكّد الخادم أهلية هذا المبلغ — بلا وميض. */}
      {view.pending ? (
        <p className="pay-method__note pay-method__note--pending" role="status" data-testid="tabby-pending">
          جارٍ التحقق من خيارات الدفع المتاحة…
        </p>
      ) : null}

      {config && view.visible ? (
        <div className={option('tabby', Boolean(rejection))} data-testid="tabby-option">
          <label className="pay-method__row">
            <input
              type="radio"
              name={name}
              checked={value === 'tabby'}
              disabled={Boolean(rejection)}
              onChange={() => onChange('tabby')}
            />
            <span className="pay-method__label">{TABBY_METHOD_NAME}</span>
            <TabbyBadge decorative />
          </label>

          {rejection ? (
            <p className="pay-method__note pay-method__note--error" role="alert">
              {rejection}
            </p>
          ) : null}

          {/* بطاقة تابي الرسمية بالمبلغ المستحق — حين يُختار تابي فقط. */}
          {value === 'tabby' && !rejection ? <TabbyCard amount={amount} config={config} /> : null}

          {value === 'tabby' && needsPhone && !rejection ? (
            <div className="pay-method__phone">
              <label htmlFor={phoneId}>رقم الجوال (تصلك عليه رسالة تحقق من تابي)</label>
              <input
                id={phoneId}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                dir="ltr"
                placeholder="05XXXXXXXX"
                value={phone}
                aria-invalid={phone.length > 0 && !phoneValid}
                onChange={(event) => onPhoneChange(event.target.value)}
              />
              {phone.length > 0 && !phoneValid ? (
                <p className="pay-method__note pay-method__note--error">
                  أدخل رقم جوال سعودي صحيحاً يبدأ بـ05.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
