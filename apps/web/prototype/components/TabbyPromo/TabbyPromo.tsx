import { useEffect, useRef, useState } from 'react'
import {
  TABBY_BADGE_SRC,
  tabbyAdvertisable,
  tabbyConfigOf,
  usePaymentMethods,
  type TabbyPublicConfig,
} from '../../lib/tabby'
import {
  attachTabbyHost,
  loadTabbyWidget,
  renderTabbyWidget,
  type TabbyWidgetKind,
} from '../../lib/tabbyWidgets'
import './TabbyPromo.css'

/**
 * شارة تابي الرسمية — بجانب اسم الطريقة في اختيار الدفع.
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

type Constructor = Awaited<ReturnType<typeof loadTabbyWidget>>

/**
 * حاوية ودجت تابي الرسمي. الحاوية وحدها من React؛ ما بداخلها ملك سكربت تابي
 * (`lib/tabbyWidgets.ts`)، ويُعاد رسمه كلما تغيّر المبلغ أو المفتاح.
 */
function TabbyWidget({
  kind,
  config,
  amount,
  source,
  className,
  testId,
}: {
  kind: TabbyWidgetKind
  config: TabbyPublicConfig
  amount: number
  source?: 'product' | 'cart'
  className: string
  testId: string
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [Widget, setWidget] = useState<Constructor | null>(null)
  const [failed, setFailed] = useState(false)
  const { publicKey, merchantCode } = config

  useEffect(() => {
    let alive = true
    loadTabbyWidget(kind)
      // المُنشئ دالّة: يُغلَّف كي لا يعامله `setState` دالّةَ تحديث.
      .then((loaded) => alive && setWidget(() => loaded))
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [kind])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    return attachTabbyHost(kind, container)
  }, [kind, failed])

  useEffect(() => {
    if (!Widget) return
    renderTabbyWidget(Widget, kind, { publicKey, merchantCode }, amount, source)
  }, [Widget, kind, publicKey, merchantCode, amount, source])

  // سكربت محجوب (مانع إعلانات) ⇒ لا مساحة فارغة. خيار تابي نفسه باقٍ.
  if (failed) return null
  return <div ref={containerRef} className={className} data-testid={testId} />
}

/**
 * إعلان تابي الرسمي تحت السعر (صفحة المعسكر) وتحت الإجمالي (السلّة) — بالمبلغ
 * النهائي الحالي. يظهر حين يكون تابي مفعّلاً لهذه الجلسة على الخادم **وكان
 * المبلغ ضمن حدّ المنصة** — لا إعلان عن تقسيطٍ لن يُتاح عند الدفع.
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
  const methods = usePaymentMethods()
  const config = tabbyConfigOf(methods)
  if (!config || !tabbyAdvertisable(methods, amount)) return null
  return (
    <TabbyWidget
      kind="promo"
      config={config}
      amount={amount}
      source={source}
      className={`tabby-promo tabby-promo--${source} ${className}`.trim()}
      testId="tabby-promo"
    />
  )
}

/** بطاقة تابي الرسمية في الدفع — تُعرض تحت خيار تابي حين يُختار فقط. */
export function TabbyCard({ amount, config }: { amount: number; config: TabbyPublicConfig }) {
  if (!(amount > 0)) return null
  return (
    <TabbyWidget
      kind="card"
      config={config}
      amount={amount}
      className="tabby-card"
      testId="tabby-card"
    />
  )
}
