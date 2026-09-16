import { useState } from 'react'
import { Modal } from '../Modal/Modal'
import { SaudiRiyalAmount } from '../SaudiRiyalAmount/SaudiRiyalAmount'
import {
  TABBY_BADGE_SRC,
  tabbyConfigOf,
  tabbyMonthlyAmount,
  tabbyPopupUrl,
  usePaymentMethods,
  type TabbyPublicConfig,
} from '../../lib/tabby'
import './TabbyPromo.css'

/**
 * شارة تابي الرسمية — مستخرجة من إعلانهم، تُعرض كما هي بجانب الاسم.
 * `alt` فارغ حين يجاورها اسم تابي مكتوباً، فلا يُقرأ مرّتين.
 */
export function TabbyBadge({ decorative = false }: { decorative?: boolean }) {
  return (
    <img
      className="tabby-badge"
      src={TABBY_BADGE_SRC}
      alt={decorative ? '' : 'tabby'}
      width={56}
      height={22}
      loading="lazy"
      decoding="async"
    />
  )
}

/**
 * نص تابي المعتمد: «4 دفعات بقيمة XX.XX شهريًا أو حتى 12 شهرًا. اعرف المزيد».
 * «اعرف المزيد» يفتح جدول الدفعات من صفحة تابي المستضافة.
 */
export function TabbyInstallmentsCopy({
  amount,
  config,
}: {
  amount: number
  config: TabbyPublicConfig
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <span className="tabby-copy">
        4 دفعات بقيمة{' '}
        <SaudiRiyalAmount amount={tabbyMonthlyAmount(amount)} fractionDigits={2} />{' '}
        شهريًا أو حتى 12 شهرًا.{' '}
        <button type="button" className="tabby-copy__more" onClick={() => setOpen(true)}>
          اعرف المزيد
        </button>
      </span>
      <Modal open={open} title="التقسيط مع تابي" onClose={() => setOpen(false)}>
        <iframe
          className="tabby-popup__frame"
          title="جدول الدفعات مع تابي"
          src={tabbyPopupUrl(config, amount)}
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      </Modal>
    </>
  )
}

/**
 * إعلان التقسيط تحت السعر (صفحة المعسكر) وتحت الإجمالي (السلّة).
 *
 * قائمة تابي: يظهر **لكل المبالغ** بلا حدّ، ويتبع المبلغ الحالي. لا يظهر
 * إلا حين يكون تابي مفعّلاً على الخادم.
 */
export function TabbyPromo({
  amount,
  source,
  className = '',
}: {
  amount: number
  source: 'product' | 'cart'
  className?: string
}) {
  const config = tabbyConfigOf(usePaymentMethods())
  if (!config || !(amount > 0)) return null
  return (
    <div
      className={`tabby-promo tabby-promo--${source} ${className}`.trim()}
      data-testid="tabby-promo"
    >
      <TabbyBadge />
      <p className="tabby-promo__text">
        <TabbyInstallmentsCopy amount={amount} config={config} />
      </p>
    </div>
  )
}
